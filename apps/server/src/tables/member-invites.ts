import {
  fillPath,
  MEMBER_INVITE_AGAIN_SECONDS,
  type InviteMembersResponse,
  type MemberInviteOutcome,
  type TablePerson,
  WEB_PATHS,
} from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { TableInviteRow, UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { renderMail } from "../mail/templates.ts";
import { newId } from "../util/secrets.ts";
import { tellInvited } from "./invites.ts";
import type { Lobby } from "./lobby.ts";
import { insertTableInvites } from "./store.ts";
import type { Table } from "./table.ts";

const AGAIN_MS = MEMBER_INVITE_AGAIN_SECONDS * 1000;

/** A member with an account: the admin too, never a guest. */
type Member = UserRow & { email: string };

function mayInvite(table: Table, user: UserRow): void {
  if (!table.canInvite(user)) {
    throw new ApiFailure(
      "forbidden",
      "Only the host and the people at the table may invite",
    );
  }
}

/** One member, as the invite sheet of this table shows them. */
function person(
  ctx: Context,
  lobby: Lobby,
  table: Table,
  member: Pick<UserRow, "id" | "name" | "email">,
  now: number,
): TablePerson {
  const seated = table.seatOf(member.id) >= 0;
  const invitedAt = table.invitedAt(member);
  return {
    user: { id: member.id, name: member.name },
    online: ctx.sockets.online(member.id),
    seated,
    busy: !seated && lobby.seatedAt(member.id) !== undefined,
    invitedAt,
    canInvite: !seated && (invitedAt === null || now - invitedAt >= AGAIN_MS),
  };
}

/**
 * The members a person can invite to a table: every member of the site
 * and the admin, without the person who asks and without guests. Names
 * only: an email address never leaves the server here.
 */
export async function listTablePeople(
  ctx: Context,
  lobby: Lobby,
  table: Table,
  user: UserRow,
): Promise<TablePerson[]> {
  mayInvite(table, user);
  const members = await ctx.db
    .selectFrom("users")
    .select(["id", "name", "email"])
    .where("role", "!=", "guest")
    .where("id", "!=", user.id)
    .execute();
  const now = ctx.now();
  return members
    .map((member) => person(ctx, lobby, table, member, now))
    .sort(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        a.user.name.localeCompare(b.user.name) ||
        (a.user.id < b.user.id ? -1 : 1),
    );
}

/**
 * Invite members to a table by their ids.
 *
 * A member who is on the site gets a note on their open pages, and no
 * email. A member who is not gets the email of a table invite. For both
 * the table shows as "you are invited", and a private table opens for
 * them, until the table closes.
 *
 * Nothing is sent if one of the ids is not a member, or if the person
 * who invites has too few invites left in this hour.
 */
export async function inviteMembers(
  ctx: Context,
  lobby: Lobby,
  table: Table,
  inviter: UserRow,
  userIds: string[],
): Promise<InviteMembersResponse> {
  mayInvite(table, inviter);
  const ids = [...new Set(userIds)];
  const rows = await ctx.db
    .selectFrom("users")
    .selectAll()
    .where("id", "in", ids)
    .where("role", "!=", "guest")
    .execute();
  const members = ids.map((id) =>
    id === inviter.id ? undefined : rows.find((row) => row.id === id),
  );
  if (!members.every((member): member is Member => !!member?.email)) {
    throw new ApiFailure("not_found", "No such member");
  }
  mayInvite(table, inviter);

  // From here to the marks at the table nothing waits, so two calls at
  // the same moment cannot both invite the same person.
  const now = ctx.now();
  const plan = members.map((member) => ({
    member,
    outcome: (table.seatOf(member.id) >= 0
      ? "seated"
      : now - (table.invitedAt(member) ?? -Infinity) < AGAIN_MS
        ? "recent"
        : null) as MemberInviteOutcome | null,
    undo: () => {},
    row: null as TableInviteRow | null,
  }));
  const fresh = plan.filter((entry) => entry.outcome === null);
  if (!ctx.limits.inviteUser.allowAll(inviter.id, fresh.length)) {
    throw new ApiFailure("rate_limited", "Too many invites. Try again later.");
  }
  for (const entry of fresh) {
    entry.undo = table.invite(entry.member, inviter, now);
    entry.row = {
      id: newId(),
      table_id: table.id,
      email: entry.member.email,
      token_hash: null,
      invited_by: inviter.id,
      created_at: now,
      expires_at: null,
      used_at: null,
      guest_user_id: null,
    };
  }
  try {
    await insertTableInvites(
      ctx.db,
      fresh.map((entry) => entry.row!),
    );
  } catch (error) {
    for (const entry of fresh) entry.undo();
    throw error;
  }

  if (fresh.length > 0) table.announce();
  await Promise.all(
    fresh.map(async (entry) => {
      const { member } = entry;
      if (ctx.sockets.online(member.id)) {
        tellInvited(ctx, table, member, inviter, now);
        entry.outcome = "told";
        return;
      }
      try {
        await ctx.mailer.send(
          renderMail(member.locale, member.email, {
            kind: "tableInvite",
            name: member.name,
            inviter: inviter.name,
            table: table.row.name,
            game: table.row.game,
            link:
              ctx.config.publicUrl +
              fillPath(WEB_PATHS.table, { tableId: table.id }),
          }),
        );
        entry.outcome = "mailed";
      } catch (error) {
        // The invite stands: the member sees it when they open the site.
        ctx.log.error(`Could not send a table invite: ${String(error)}`);
        entry.outcome = "mail_failed";
      }
    }),
  );
  ctx.log.info(
    `${inviter.id} invited ${fresh.length} member(s) to table ${table.id}`,
  );
  const people = await listTablePeople(ctx, lobby, table, inviter);
  return {
    results: plan.map(({ member, outcome }) => ({
      user: { id: member.id, name: member.name },
      outcome: outcome!,
    })),
    people,
  };
}
