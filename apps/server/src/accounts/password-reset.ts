import { fillPath, WEB_PATHS } from "@charbarg/protocol";
import type { Context } from "../context.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { renderMail } from "../mail/templates.ts";
import { hashToken, newToken } from "../util/secrets.ts";
import { hashPassword } from "./passwords.ts";
import { endAllSessions } from "./sessions.ts";
import { findUserByEmail } from "./users.ts";

const MINUTE = 60_000;

/**
 * Send a reset link to an account, if there is one with this email. Only
 * the newest link of an account works.
 *
 * This takes longer for a known email than for an unknown one. So the
 * route must not wait for it: see `ctx.later`.
 */
export async function requestPasswordReset(
  ctx: Context,
  email: string,
): Promise<void> {
  const user = await findUserByEmail(ctx.db, email);
  if (!user) return;
  const now = ctx.now();
  const token = newToken();
  await checkThenWrite(ctx.db, async (trx) => {
    await trx
      .deleteFrom("password_resets")
      .where("user_id", "=", user.id)
      .execute();
    await trx
      .insertInto("password_resets")
      .values({
        token_hash: hashToken(token),
        user_id: user.id,
        created_at: now,
        expires_at: now + ctx.config.resetMinutes * MINUTE,
        used_at: null,
      })
      .execute();
  });
  await ctx.mailer.send(
    renderMail(user.locale, email, {
      kind: "passwordReset",
      name: user.name,
      link: ctx.config.publicUrl + fillPath(WEB_PATHS.resetPassword, { token }),
      minutes: ctx.config.resetMinutes,
    }),
  );
}

const BAD_LINK = "This link is wrong, too old, or was used before";

/**
 * What the page of a reset link shows: whose account it is for and when
 * the link stops working. This does not use the link up.
 *
 * A link can be bad in three ways: unknown, used, or too old. All three
 * are one and the same query that finds nothing, so they take the same
 * time and get the same answer.
 */
export async function checkPasswordReset(
  ctx: Context,
  token: string,
): Promise<{ email: string; expiresAt: number }> {
  const row = await ctx.db
    .selectFrom("password_resets")
    .innerJoin("users", "users.id", "password_resets.user_id")
    .select(["users.email", "password_resets.expires_at"])
    .where("password_resets.token_hash", "=", hashToken(token))
    .where("password_resets.used_at", "is", null)
    .where("password_resets.expires_at", ">", ctx.now())
    .executeTakeFirst();
  if (!row || row.email === null) {
    throw new ApiFailure("invalid_token", BAD_LINK);
  }
  return { email: row.email, expiresAt: row.expires_at };
}

/**
 * Set a new password from a reset link. The link works once. Every
 * device of the account is logged out, in case someone else was in.
 * Returns the email of the account.
 */
export async function resetPassword(
  ctx: Context,
  token: string,
  password: string,
): Promise<{ email: string | null }> {
  const passwordHash = await hashPassword(password);
  const now = ctx.now();
  let userId: string | undefined;
  const account = await checkThenWrite(ctx.db, async (trx) => {
    const tokenHash = hashToken(token);
    const reset = await trx
      .selectFrom("password_resets")
      .select("user_id")
      .where("token_hash", "=", tokenHash)
      .where("used_at", "is", null)
      .where("expires_at", ">", now)
      .executeTakeFirst();
    // Mark it used with a condition, so that two requests with one link
    // cannot both get through.
    const taken = reset
      ? await trx
          .updateTable("password_resets")
          .set({ used_at: now })
          .where("token_hash", "=", tokenHash)
          .where("used_at", "is", null)
          .executeTakeFirst()
      : undefined;
    if (!reset || taken?.numUpdatedRows === 0n) {
      throw new ApiFailure("invalid_token", BAD_LINK);
    }
    await trx
      .updateTable("users")
      .set({ password_hash: passwordHash })
      .where("id", "=", reset.user_id)
      .execute();
    await endAllSessions(trx, reset.user_id);
    userId = reset.user_id;
    return trx
      .selectFrom("users")
      .select("email")
      .where("id", "=", reset.user_id)
      .executeTakeFirstOrThrow();
  });
  // Someone else may be in with an open socket. It ends here.
  if (userId) ctx.sockets.endUser(userId);
  return account;
}
