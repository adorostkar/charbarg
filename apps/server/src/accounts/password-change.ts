import type { Context } from "../context.ts";
import type { UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { loginKey } from "../util/rate-limit.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import { endOtherSessions } from "./sessions.ts";

/**
 * Change my password while I am logged in. I must give the password I
 * have now: a login alone is not enough, since someone else may sit at
 * my open browser.
 *
 * After it, this login stays. Every other login of the account ends and
 * its sockets close, in case someone else was in. Reset links that were
 * sent before stop working.
 *
 * A wrong current password counts like a wrong login: after 10 tries in
 * 15 minutes the call is refused for the account, also with the right
 * password. So it cannot be used to guess the password.
 */
export async function changePassword(
  ctx: Context,
  user: UserRow,
  sessionToken: string,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  if (user.password_hash === null || user.email === null) {
    throw new ApiFailure("forbidden", "A guest has no password");
  }
  if (!ctx.limits.passwordCheck.allow(user.id)) {
    throw new ApiFailure("rate_limited", "Too many tries. Try again later.");
  }
  if (!(await verifyPassword(user.password_hash, input.currentPassword))) {
    throw new ApiFailure("wrong_password", "The current password is wrong");
  }
  const passwordHash = await hashPassword(input.newPassword);
  await ctx.db.transaction().execute(async (trx) => {
    // Only if the password is still the one that was checked: it may
    // have been changed or reset in the meantime.
    const changed = await trx
      .updateTable("users")
      .set({ password_hash: passwordHash })
      .where("id", "=", user.id)
      .where("password_hash", "=", user.password_hash)
      .executeTakeFirst();
    if (changed.numUpdatedRows === 0n) {
      throw new ApiFailure("wrong_password", "The current password is wrong");
    }
    await endOtherSessions(trx, user.id, sessionToken);
    await trx
      .deleteFrom("password_resets")
      .where("user_id", "=", user.id)
      .execute();
  });
  // Someone else may be in with an open socket. It ends here.
  ctx.sockets.endOthers(user.id, sessionToken);
  // The owner proved who they are. Lift the locks from wrong tries.
  ctx.limits.passwordCheck.forget(user.id);
  ctx.limits.loginEmailIp.forgetAll(loginKey(user.email, ""));
  ctx.limits.loginEmail.forget(user.email);
}
