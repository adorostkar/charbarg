import {
  fillPath,
  type Locale,
  type SentInvite,
  WEB_PATHS,
} from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { InviteRow, UserRow } from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { renderMail } from "../mail/templates.ts";
import { hashToken, newId, newToken } from "../util/secrets.ts";
import { refuseTakenName } from "./names.ts";
import { hashPassword } from "./passwords.ts";
import { inviteAllowance } from "./invite-allowance.ts";
import { sentSiteInvite } from "./sent-invites.ts";
import { findUserByEmail } from "./users.ts";

const DAY = 24 * 60 * 60 * 1000;

/** Invite a new person to the site and send them the link. */
export async function createInvite(
  ctx: Context,
  inviter: UserRow,
  email: string,
  locale: Locale,
): Promise<SentInvite> {
  const now = ctx.now();
  const token = newToken();
  const invite: InviteRow = {
    id: newId(),
    token_hash: hashToken(token),
    email,
    invited_by: inviter.id,
    // It counts in the round of invites the sender is in now.
    invite_round: inviter.invite_round,
    created_at: now,
    expires_at: now + ctx.config.inviteDays * DAY,
    accepted_at: null,
    accepted_by: null,
    revoked_at: null,
  };

  await checkThenWrite(ctx.db, async (trx) => {
    if (await findUserByEmail(trx, email)) {
      throw new ApiFailure("already_member", "This email has an account");
    }
    const open = await trx
      .selectFrom("invites")
      .select("id")
      .where("email", "=", email)
      .where("accepted_at", "is", null)
      .where("revoked_at", "is", null)
      .where("expires_at", ">", now)
      .executeTakeFirst();
    if (open) {
      throw new ApiFailure("already_invited", "This email has an open invite");
    }
    if (inviter.role !== "admin") {
      const { left } = await inviteAllowance(trx, inviter, now);
      if (left === 0) {
        throw new ApiFailure("invite_limit_reached", "No invites left");
      }
    }
    await trx.insertInto("invites").values(invite).execute();
  });

  try {
    await ctx.mailer.send(
      renderMail(locale, email, {
        kind: "siteInvite",
        inviter: inviter.name,
        link: ctx.config.publicUrl + fillPath(WEB_PATHS.signUp, { token }),
        days: ctx.config.inviteDays,
      }),
    );
  } catch (error) {
    // An invite nobody got must not use up a place.
    await ctx.db.deleteFrom("invites").where("id", "=", invite.id).execute();
    ctx.log.error(`Could not send an invite mail: ${String(error)}`);
    throw new ApiFailure("mail_failed", "The email could not be sent");
  }
  return sentSiteInvite(invite, now);
}

/** Take back an invite of mine that was not used. */
export async function revokeInvite(
  ctx: Context,
  user: UserRow,
  inviteId: string,
): Promise<void> {
  const result = await ctx.db
    .updateTable("invites")
    .set({ revoked_at: ctx.now() })
    .where("id", "=", inviteId)
    .where("invited_by", "=", user.id)
    .where("accepted_at", "is", null)
    .where("revoked_at", "is", null)
    .executeTakeFirst();
  if (result.numUpdatedRows === 0n) {
    throw new ApiFailure("not_found", "No open invite with this id");
  }
}

/** The invite of a link, if the link still works. */
async function findOpenInvite(ctx: Context, token: string): Promise<InviteRow> {
  const invite = await ctx.db
    .selectFrom("invites")
    .selectAll()
    .where("token_hash", "=", hashToken(token))
    .where("accepted_at", "is", null)
    .where("revoked_at", "is", null)
    .where("expires_at", ">", ctx.now())
    .executeTakeFirst();
  if (!invite) {
    throw new ApiFailure(
      "invalid_token",
      "This link is wrong, too old, or was used before",
    );
  }
  return invite;
}

/** What the sign-up page shows. This does not use the link up. */
export async function checkInvite(ctx: Context, token: string) {
  const invite = await findOpenInvite(ctx, token);
  const inviter = await ctx.db
    .selectFrom("users")
    .select("name")
    .where("id", "=", invite.invited_by)
    .executeTakeFirstOrThrow();
  return { email: invite.email, invitedBy: inviter.name };
}

/**
 * Make an account from a sign-up link. The account gets the email the
 * invite was sent to, so the link proves that the email is theirs. The
 * link works once.
 *
 * If a guest was invited to a table with the same address before, that
 * guest becomes the member: see below.
 */
export async function signUp(
  ctx: Context,
  input: { token: string; name: string; password: string; locale: Locale },
): Promise<UserRow> {
  const invite = await findOpenInvite(ctx, input.token);
  const passwordHash = await hashPassword(input.password);
  const now = ctx.now();
  const user: UserRow = {
    id: newId(),
    email: invite.email,
    name: input.name,
    password_hash: passwordHash,
    role: "member",
    locale: input.locale,
    preferences: null,
    guest_table_id: null,
    guest_email: null,
    invited_by: invite.invited_by,
    invite_limit: null,
    invite_round: 0,
    invites_renewed_at: null,
    // The round of the inviter in which this invite was sent.
    invited_in_round: invite.invite_round,
    created_at: now,
  };
  let wasGuest: string | undefined;
  const made = await checkThenWrite(ctx.db, async (trx) => {
    // Take the invite first. If two requests use one link at the same
    // time, only one of them changes the row.
    const taken = await trx
      .updateTable("invites")
      .set({ accepted_at: now, accepted_by: user.id })
      .where("id", "=", invite.id)
      .where("accepted_at", "is", null)
      .where("revoked_at", "is", null)
      .executeTakeFirst();
    if (taken.numUpdatedRows === 0n) {
      throw new ApiFailure("invalid_token", "This link was used before");
    }
    if (await findUserByEmail(trx, invite.email)) {
      throw new ApiFailure("already_member", "This email has an account");
    }
    // Was this person here before as a guest, with the same address? Then
    // the guest row becomes the member. It keeps its id, so everything
    // that was recorded for the guest now belongs to the member.
    const guest = await trx
      .selectFrom("users")
      .select(["id", "preferences"])
      .where("role", "=", "guest")
      .where("guest_email", "=", invite.email)
      .executeTakeFirst();
    // The name must be free. The guest who becomes the member may keep
    // their own.
    await refuseTakenName(trx, user.name, guest?.id ?? null);
    if (!guest) {
      await trx.insertInto("users").values(user).execute();
      return user;
    }
    // The switches the guest chose stay with the person.
    const member: UserRow = {
      ...user,
      id: guest.id,
      preferences: guest.preferences,
    };
    const { id, ...changes } = member;
    await trx.updateTable("users").set(changes).where("id", "=", id).execute();
    await trx
      .updateTable("invites")
      .set({ accepted_by: id })
      .where("id", "=", invite.id)
      .execute();
    // The logins of the guest end. The member logs in anew.
    await trx.deleteFrom("sessions").where("user_id", "=", id).execute();
    wasGuest = id;
    return member;
  });
  // The open sockets of the guest end with the logins.
  if (wasGuest) ctx.sockets.endUser(wasGuest);
  return made;
}
