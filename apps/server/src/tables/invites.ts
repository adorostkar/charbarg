import { fillPath, type Locale, WEB_PATHS } from "@charbarg/protocol";
import { refuseTakenName } from "../accounts/names.ts";
import { findUserByEmail } from "../accounts/users.ts";
import type { Context } from "../context.ts";
import type { TableInviteRow, UserRow } from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { renderMail } from "../mail/templates.ts";
import { hashToken, newId, newToken } from "../util/secrets.ts";
import type { Lobby } from "./lobby.ts";
import { deleteTableInvite, insertTableInvite } from "./store.ts";
import type { Table } from "./table.ts";

const HOUR = 60 * 60 * 1000;

/**
 * Invite someone to a table by email.
 *
 * A member gets a link to the table. If the table is private, the invite
 * is also what lets them see it. A person with no account gets a link
 * that lets them in as a guest, for this table only.
 */
export async function inviteToTable(
  ctx: Context,
  table: Table,
  inviter: UserRow,
  email: string,
  locale: Locale | undefined,
): Promise<void> {
  if (!table.canInvite(inviter)) {
    throw new ApiFailure(
      "forbidden",
      "Only the host and the people at the table may invite",
    );
  }
  const now = ctx.now();
  const member = await findUserByEmail(ctx.db, email);
  const token = member ? null : newToken();
  const invite: TableInviteRow = {
    id: newId(),
    table_id: table.id,
    email,
    token_hash: token === null ? null : hashToken(token),
    invited_by: inviter.id,
    created_at: now,
    expires_at:
      token === null ? null : now + ctx.config.tableInviteHours * HOUR,
    used_at: null,
    guest_user_id: null,
  };
  await insertTableInvite(ctx.db, invite);
  // A guest link opens nothing for a member, so only a member's email is
  // remembered at the table.
  const forget = member
    ? table.invite({ id: member.id, email }, inviter, now)
    : () => {};

  const mail = member
    ? renderMail(member.locale, email, {
        kind: "tableInvite",
        name: member.name,
        inviter: inviter.name,
        table: table.row.name,
        game: table.row.game,
        link:
          ctx.config.publicUrl +
          fillPath(WEB_PATHS.table, { tableId: table.id }),
      })
    : renderMail(locale ?? inviter.locale, email, {
        kind: "guestInvite",
        inviter: inviter.name,
        table: table.row.name,
        game: table.row.game,
        link:
          ctx.config.publicUrl + fillPath(WEB_PATHS.guest, { token: token! }),
        hours: ctx.config.tableInviteHours,
      });
  try {
    await ctx.mailer.send(mail);
  } catch (error) {
    // An invite nobody got must open nothing.
    forget();
    await deleteTableInvite(ctx.db, invite.id);
    ctx.log.error(`Could not send a table invite: ${String(error)}`);
    throw new ApiFailure("mail_failed", "The email could not be sent");
  }
  if (member) tellInvited(ctx, table, member, inviter, now);
}

/**
 * A member was invited to a table. The table may now show in their
 * lobby, as "you are invited". If they are on the site, their open
 * pages get a note at once.
 */
export function tellInvited(
  ctx: Context,
  table: Table,
  member: UserRow,
  inviter: UserRow,
  at: number,
): void {
  table.announce();
  ctx.sockets.tell(member.id, {
    type: "invited",
    table: table.info(member),
    by: { id: inviter.id, name: inviter.name },
    at,
  });
}

const BAD_LINK = "This link is wrong, too old, or was used before";

/** The invite and the table of a guest link, if the link still works. */
async function findGuestInvite(ctx: Context, lobby: Lobby, token: string) {
  const invite = await ctx.db
    .selectFrom("table_invites")
    .selectAll()
    .where("token_hash", "=", hashToken(token))
    .where("used_at", "is", null)
    .where("expires_at", ">", ctx.now())
    .executeTakeFirst();
  const table = invite ? lobby.get(invite.table_id) : undefined;
  // A link to a table that was closed is of no use.
  if (!invite || !table) throw new ApiFailure("invalid_token", BAD_LINK);
  return { invite, table };
}

/** What the guest page shows. This does not use the link up. */
export async function checkGuestInvite(
  ctx: Context,
  lobby: Lobby,
  token: string,
) {
  const { invite, table } = await findGuestInvite(ctx, lobby, token);
  const inviter = await ctx.db
    .selectFrom("users")
    .select("name")
    .where("id", "=", invite.invited_by)
    .executeTakeFirstOrThrow();
  return {
    email: invite.email,
    table: table.publicInfo(),
    invitedBy: inviter.name,
  };
}

/**
 * Come in as a guest from a guest link. The link works once. The guest is
 * a user with no login email and no password, who may use this one table
 * only.
 *
 * A guest stays tied to the address of the invite. If the same address
 * was a guest before, that guest row is used again, with the new name and
 * the new table. So one person is one guest, however often they are
 * invited, and what was recorded for them stays together.
 */
export async function joinAsGuest(
  ctx: Context,
  lobby: Lobby,
  input: { token: string; name: string; locale: Locale },
): Promise<UserRow> {
  const { invite, table } = await findGuestInvite(ctx, lobby, input.token);
  const now = ctx.now();
  let cameBack = false;
  const guest = await checkThenWrite(ctx.db, async (trx) => {
    const before = await trx
      .selectFrom("users")
      .selectAll()
      .where("role", "=", "guest")
      .where("guest_email", "=", invite.email)
      .executeTakeFirst();
    const guest: UserRow = {
      id: before?.id ?? newId(),
      email: null,
      name: input.name,
      password_hash: null,
      role: "guest",
      locale: input.locale,
      // A guest who was here before keeps their switches.
      preferences: before?.preferences ?? null,
      guest_table_id: table.id,
      guest_email: invite.email,
      invited_by: invite.invited_by,
      invite_limit: null,
      invite_round: 0,
      invites_renewed_at: null,
      invited_in_round: 0,
      created_at: before?.created_at ?? now,
    };
    // Take the link first. If two requests use one link at the same
    // time, only one of them changes the row.
    const taken = await trx
      .updateTable("table_invites")
      .set({ used_at: now, guest_user_id: guest.id })
      .where("id", "=", invite.id)
      .where("used_at", "is", null)
      .executeTakeFirst();
    if (taken.numUpdatedRows === 0n) {
      throw new ApiFailure("invalid_token", BAD_LINK);
    }
    // The name must be free. A guest who was here before may keep
    // their own. A refusal leaves the link as it was: unused.
    await refuseTakenName(trx, guest.name, before?.id ?? null);
    if (before) {
      const { id, ...changes } = guest;
      await trx
        .updateTable("users")
        .set(changes)
        .where("id", "=", id)
        .execute();
      // The logins from the earlier visit end.
      await trx.deleteFrom("sessions").where("user_id", "=", id).execute();
      cameBack = true;
    } else {
      await trx.insertInto("users").values(guest).execute();
    }
    return guest;
  });
  // The open sockets of the earlier visit end with its logins.
  if (cameBack) ctx.sockets.endUser(guest.id);
  // A seat from the earlier visit, at another table, is given up.
  if (lobby.seatedAt(guest.id) !== table.id) await lobby.giveUpSeat(guest.id);
  return guest;
}
