import {
  INVITE_KEPT_DAYS,
  INVITES_LIST_LENGTH,
  type InvitesResponse,
  type SentInvite,
} from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { Db, InviteRow, UserRow } from "../db/schema.ts";
import { getSettings } from "./settings.ts";

const DAY = 24 * 60 * 60 * 1000;

/** An invite that ended is kept this long, in the list and in the database. */
export const INVITE_KEPT_MS = INVITE_KEPT_DAYS * DAY;

/**
 * How many invites of a person count against their limit: the invites
 * that wait, and the members who joined from one. An invite that ran
 * out or was taken back is free again.
 *
 * The members are counted from `users.invited_by`, not from the invites
 * they used: the row of a used invite is deleted after a while.
 */
export async function invitesUsed(
  db: Db,
  userId: string,
  now: number,
): Promise<number> {
  const waiting = await db
    .selectFrom("invites")
    .select((eb) => eb.fn.countAll<number>().as("count"))
    .where("invited_by", "=", userId)
    .where("accepted_at", "is", null)
    .where("revoked_at", "is", null)
    .where("expires_at", ">", now)
    .executeTakeFirstOrThrow();
  const joined = await db
    .selectFrom("users")
    .select((eb) => eb.fn.countAll<number>().as("count"))
    .where("invited_by", "=", userId)
    .where("role", "!=", "guest")
    .executeTakeFirstOrThrow();
  // PostgreSQL gives a count as text.
  return Number(waiting.count) + Number(joined.count);
}

/** A site invite as its sender sees it. */
export function sentSiteInvite(
  invite: InviteRow,
  now: number,
  played = false,
): SentInvite {
  return {
    id: invite.id,
    kind: "site",
    email: invite.email,
    table: null,
    status:
      invite.accepted_at !== null
        ? played
          ? "played"
          : "joined"
        : invite.revoked_at !== null
          ? "revoked"
          : invite.expires_at > now
            ? "waiting"
            : "expired",
    sentAt: invite.created_at,
    expiresAt: invite.expires_at,
  };
}

/**
 * The invites one person sent: to the site, and to a table as a guest.
 * Newest first, and only the first few: the list is meant to be short.
 *
 * An invite that ended leaves the list 30 days after it ended: when the
 * person joined, when it was taken back, when its link ran out, or when
 * its table closed. So the list does not grow for ever.
 *
 * An invite of a member to a table is not in the list. It is a note to
 * a person who is on the site already, not a way in.
 */
export async function listSentInvites(
  ctx: Context,
  user: UserRow,
): Promise<InvitesResponse> {
  const now = ctx.now();
  const cutoff = now - INVITE_KEPT_MS;
  const site = await ctx.db
    .selectFrom("invites")
    .selectAll()
    .where("invited_by", "=", user.id)
    .where((eb) =>
      eb.or([
        eb("accepted_at", ">", cutoff),
        eb.and([eb("accepted_at", "is", null), eb("revoked_at", ">", cutoff)]),
        eb.and([
          eb("accepted_at", "is", null),
          eb("revoked_at", "is", null),
          // Waiting, or ran out not long ago.
          eb("expires_at", ">", cutoff),
        ]),
      ]),
    )
    .execute();
  const guest = await ctx.db
    .selectFrom("table_invites")
    .innerJoin("tables", "tables.id", "table_invites.table_id")
    .select([
      "table_invites.id",
      "table_invites.email",
      "table_invites.table_id",
      "table_invites.created_at",
      "table_invites.expires_at",
      "table_invites.used_at",
      "table_invites.guest_user_id",
      "tables.name as table_name",
      "tables.closed_at",
    ])
    .where("table_invites.invited_by", "=", user.id)
    // A guest link. An invite of a member has none.
    .where("table_invites.token_hash", "is not", null)
    .where((eb) =>
      eb.or([
        eb("table_invites.used_at", ">", cutoff),
        eb.and([
          eb("table_invites.used_at", "is", null),
          eb("table_invites.expires_at", ">", cutoff),
          eb.or([
            eb("tables.closed_at", "is", null),
            eb("tables.closed_at", ">", cutoff),
          ]),
        ]),
      ]),
    )
    .execute();

  // Newest first. The id settles the order of two with the same time.
  const all = [
    ...site.map((row) => ({ kind: "site" as const, row, at: row.created_at })),
    ...guest.map((row) => ({
      kind: "guest" as const,
      row,
      at: row.created_at,
    })),
  ].sort((a, b) => b.at - a.at || (a.row.id < b.row.id ? 1 : -1));
  const page = all.slice(0, INVITES_LIST_LENGTH);

  // "Played": the person had a seat in a game. For a site invite, in
  // any game. For a guest invite, in a game at the table of the invite.
  const people = page.flatMap((entry) => {
    const id =
      entry.kind === "site" ? entry.row.accepted_by : entry.row.guest_user_id;
    return id === null ? [] : [id];
  });
  const seats =
    people.length === 0
      ? []
      : await ctx.db
          .selectFrom("game_seats")
          .innerJoin("games", "games.id", "game_seats.game_id")
          .select(["game_seats.user_id", "games.table_id"])
          .distinct()
          .where("game_seats.user_id", "in", people)
          .execute();
  const playedAnywhere = new Set(seats.map((seat) => seat.user_id));
  const playedAt = new Set(
    seats.map((seat) => `${seat.user_id} ${seat.table_id}`),
  );

  const invites: SentInvite[] = page.map((entry) => {
    if (entry.kind === "site") {
      const { row } = entry;
      return sentSiteInvite(
        row,
        now,
        row.accepted_by !== null && playedAnywhere.has(row.accepted_by),
      );
    }
    const { row } = entry;
    // A guest link has an end. Its table may close before that.
    const expiresAt = row.expires_at ?? row.created_at;
    return {
      id: row.id,
      kind: "guest",
      email: row.email,
      table: row.table_name,
      status:
        row.used_at !== null
          ? playedAt.has(`${row.guest_user_id} ${row.table_id}`)
            ? "played"
            : "joined"
          : expiresAt > now && row.closed_at === null
            ? "waiting"
            : "expired",
      sentAt: row.created_at,
      expiresAt,
    };
  });
  const { inviteLimit } = await getSettings(ctx.db);
  return {
    invites,
    total: all.length,
    counts: { site: site.length, guest: guest.length },
    // The admin has no limit.
    limit: user.role === "admin" ? null : inviteLimit,
    used: await invitesUsed(ctx.db, user.id, now),
  };
}

/**
 * Delete the invites that ended more than 30 days ago. Nothing needs
 * them any more:
 *
 * - Who invited a member is kept with the member (`users.invited_by`),
 *   and the limit of invites counts from there.
 * - A guest is tied to their address by their own row.
 * - An invite of a member to a private table is what lets them see the
 *   table. It is needed while the table is open, and goes 30 days after
 *   the table closed, with the other invites to that table.
 */
export async function deleteOldInvites(db: Db, now: number): Promise<void> {
  const cutoff = now - INVITE_KEPT_MS;
  await db
    .deleteFrom("invites")
    .where((eb) =>
      eb.or([
        eb("accepted_at", "<=", cutoff),
        eb.and([eb("accepted_at", "is", null), eb("revoked_at", "<=", cutoff)]),
        eb.and([
          eb("accepted_at", "is", null),
          eb("revoked_at", "is", null),
          eb("expires_at", "<=", cutoff),
        ]),
      ]),
    )
    .execute();
  await db
    .deleteFrom("table_invites")
    .where((eb) =>
      eb.or([
        eb(
          "table_id",
          "in",
          eb.selectFrom("tables").select("id").where("closed_at", "<=", cutoff),
        ),
        eb.and([
          eb("token_hash", "is not", null),
          eb.or([
            eb("used_at", "<=", cutoff),
            eb.and([eb("used_at", "is", null), eb("expires_at", "<=", cutoff)]),
          ]),
        ]),
      ]),
    )
    .execute();
}

/** When the old invites of a server were last deleted. */
const lastSweep = new WeakMap<Db, number>();

/**
 * Delete the old invites, at most once a day. The server calls it when
 * it starts, once a day by a timer, and whenever someone sends an invite
 * or reads their list. So it needs no job outside the server. A failure
 * is written to the log and breaks nothing: the list hides old invites
 * by itself.
 */
export async function sweepInvites(ctx: Context): Promise<void> {
  const now = ctx.now();
  const last = lastSweep.get(ctx.db);
  if (last !== undefined && now - last < DAY) return;
  lastSweep.set(ctx.db, now);
  try {
    await deleteOldInvites(ctx.db, now);
  } catch (error) {
    lastSweep.delete(ctx.db);
    ctx.log.error(`Could not delete old invites: ${String(error)}`);
  }
}
