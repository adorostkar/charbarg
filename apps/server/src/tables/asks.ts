import { inviteFormPath } from "@charbarg/protocol";
import type { FastifyRequest } from "fastify";
import { inviteAllowance } from "../accounts/invite-allowance.ts";
import { SESSION_COOKIE } from "../accounts/sessions.ts";
import type { Context } from "../context.ts";
import type { Db, UserRow } from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { renderMail } from "../mail/templates.ts";
import { hashToken } from "../util/secrets.ts";

const HOUR = 60 * 60 * 1000;

/** A guest may ask the same host once in this time. */
export const ASK_AGAIN_MS = 24 * HOUR;

/** Is this cookie value the ended login of a guest who may still ask? */
export async function findGoodbye(
  ctx: Context,
  token: string,
): Promise<{ user_id: string; table_id: string } | undefined> {
  return ctx.db
    .selectFrom("guest_goodbyes")
    .select(["user_id", "table_id"])
    .where("token_hash", "=", hashToken(token))
    .where("expires_at", ">", ctx.now())
    .executeTakeFirst();
}

/**
 * The guest who makes this call, and the table they were a guest at.
 * A guest is known by the login cookie. While the table is open that is
 * a live login. After the table closed the login is gone, and the note
 * of it says who it was: see `noteGoodbyes`.
 */
export async function guestWhoAsks(
  ctx: Context,
  request: FastifyRequest,
): Promise<{ guest: UserRow; tableId: string }> {
  const user = request.user;
  if (user) {
    if (user.role !== "guest" || user.guest_table_id === null) {
      throw new ApiFailure("forbidden", "Only a guest asks for an invite");
    }
    return { guest: user, tableId: user.guest_table_id };
  }
  const token = request.cookies[SESSION_COOKIE];
  const goodbye = token ? await findGoodbye(ctx, token) : undefined;
  const guest = goodbye
    ? await ctx.db
        .selectFrom("users")
        .selectAll()
        .where("id", "=", goodbye.user_id)
        .where("role", "=", "guest")
        .executeTakeFirst()
    : undefined;
  if (!goodbye || !guest) {
    throw new ApiFailure("unauthorized", "Not a guest of a table");
  }
  return { guest, tableId: goodbye.table_id };
}

/**
 * A guest asks the host of their table for an invite. The host gets one
 * mail, in their language, with the name and the address of the guest
 * and a link that opens the invite form with that address. Nobody else
 * is told anything.
 *
 * A host who has no invites to the site left gets the mail too: they
 * can still invite the guest to a table. The mail then says so.
 *
 * A guest can ask the same host once in 24 hours. `sent` is `false` if
 * they asked before in that time: no second mail goes out.
 */
export async function askHostForInvite(
  ctx: Context,
  { guest, tableId }: { guest: UserRow; tableId: string },
): Promise<{ sent: boolean }> {
  const table = await ctx.db
    .selectFrom("tables")
    .innerJoin("users", "users.id", "tables.host_id")
    .select([
      "tables.name",
      "tables.game",
      "users.id as host_id",
      "users.name as host_name",
      "users.email as host_email",
      "users.locale as host_locale",
      "users.role as host_role",
      "users.invite_limit as host_invite_limit",
      "users.invite_round as host_invite_round",
      "users.invites_renewed_at as host_invites_renewed_at",
    ])
    .where("tables.id", "=", tableId)
    .executeTakeFirst();
  if (!table?.host_email || guest.guest_email === null) {
    throw new ApiFailure("not_found", "No host to ask");
  }
  const now = ctx.now();
  const askedBefore = (db: Db) =>
    db
      .selectFrom("invite_asks")
      .select("asked_at")
      .where("guest_user_id", "=", guest.id)
      .where("host_id", "=", table.host_id)
      .where("asked_at", ">", now - ASK_AGAIN_MS)
      .executeTakeFirst();
  if (await askedBefore(ctx.db)) return { sent: false };
  // One host gets only so many of these mails in an hour.
  if (!ctx.limits.askHost.allow(table.host_id)) {
    throw new ApiFailure("rate_limited", "Too many asks. Try again later.");
  }
  const asked = await checkThenWrite(ctx.db, async (trx) => {
    // Two calls at the same moment send one mail.
    if (await askedBefore(trx)) return false;
    // Asks that are too old to count are of no use any more.
    await trx
      .deleteFrom("invite_asks")
      .where("asked_at", "<=", now - ASK_AGAIN_MS)
      .execute();
    await trx
      .insertInto("invite_asks")
      .values({
        guest_user_id: guest.id,
        host_id: table.host_id,
        table_id: tableId,
        asked_at: now,
      })
      .execute();
    return true;
  });
  if (!asked) return { sent: false };

  // Did the guest play, or only watch?
  const played = await ctx.db
    .selectFrom("game_seats")
    .innerJoin("games", "games.id", "game_seats.game_id")
    .select("game_seats.game_id")
    .where("games.table_id", "=", tableId)
    .where("game_seats.user_id", "=", guest.id)
    .executeTakeFirst();
  // Can the host invite to the site now? A host with no invites left,
  // or with the number 0, can still invite the guest to a table. The
  // mail goes out either way, and says which it is. The guest is told
  // nothing about it.
  const { left } = await inviteAllowance(
    ctx.db,
    {
      id: table.host_id,
      role: table.host_role,
      invite_limit: table.host_invite_limit,
      invite_round: table.host_invite_round,
      invites_renewed_at: table.host_invites_renewed_at,
    },
    now,
  );
  const mail = renderMail(table.host_locale, table.host_email, {
    kind: "inviteAsk",
    name: table.host_name,
    guest: guest.name,
    guestEmail: guest.guest_email,
    table: table.name,
    game: table.game,
    played: played !== undefined,
    canInviteToSite: left !== 0,
    link: ctx.config.publicUrl + inviteFormPath(guest.guest_email),
  });
  try {
    await ctx.mailer.send(mail);
  } catch (error) {
    // An ask that reached nobody does not count: the guest may try again.
    await ctx.db
      .deleteFrom("invite_asks")
      .where("guest_user_id", "=", guest.id)
      .where("host_id", "=", table.host_id)
      .execute();
    ctx.log.error(`Could not send an ask for an invite: ${String(error)}`);
    throw new ApiFailure("mail_failed", "The email could not be sent");
  }
  return { sent: true };
}
