import type { InviteAllowance } from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { Db, UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { getSettings } from "./settings.ts";

/**
 * How many invites of a person count against their number: the invites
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

/** What a person needs for their invites to be counted. */
export type Inviter = Pick<UserRow, "id" | "role" | "invite_limit">;

/**
 * The invites to the site of one person, from what was counted: the
 * number that holds for them, how many they used and how many are left.
 *
 * The admin has no limit. A member has the number the admin gave them
 * alone, or else the number of the site. A person who used more than
 * their number (the admin made it smaller) has none left. Nothing is
 * taken back from them.
 */
export function allowanceOf(
  person: Inviter,
  siteLimit: number,
  used: number,
): InviteAllowance {
  if (person.role === "admin") {
    return { limit: null, own: null, used, left: null };
  }
  const limit = person.invite_limit ?? siteLimit;
  return {
    limit,
    own: person.invite_limit,
    used,
    left: Math.max(0, limit - used),
  };
}

/**
 * The invites to the site of one person, counted now. The person is the
 * row that was read for this request, so a number that the admin just
 * changed holds from the next call of the person on.
 */
export async function inviteAllowance(
  db: Db,
  person: Inviter,
  now: number,
): Promise<InviteAllowance> {
  const { inviteLimit } = await getSettings(db);
  return allowanceOf(
    person,
    inviteLimit,
    await invitesUsed(db, person.id, now),
  );
}

/** A member by id, for a call of the admin about that member. */
async function memberForAdmin(db: Db, userId: string): Promise<UserRow> {
  const member = await db
    .selectFrom("users")
    .selectAll()
    .where("id", "=", userId)
    .where("role", "!=", "guest")
    .executeTakeFirst();
  // A guest is not in the list of members.
  if (!member) throw new ApiFailure("not_found", "No such member");
  if (member.role === "admin") {
    throw new ApiFailure("bad_request", "The admin has no limit of invites");
  }
  return member;
}

/**
 * The admin gives a member a number of invites of their own, or takes
 * it away again (`null`): then the number of the site holds for them.
 * 0 means that the member cannot invite to the site.
 *
 * A number below what the member used takes nothing back: the invites
 * they sent stay, and the people who joined stay. They only cannot send
 * more.
 */
export async function setInviteLimit(
  ctx: Context,
  admin: UserRow,
  userId: string,
  inviteLimit: number | null,
): Promise<void> {
  const member = await memberForAdmin(ctx.db, userId);
  await ctx.db
    .updateTable("users")
    .set({ invite_limit: inviteLimit })
    .where("id", "=", member.id)
    .execute();
  ctx.log.info(
    inviteLimit === null
      ? `Admin ${admin.id} took the own number of invites of member ${member.id} away (it was ${String(member.invite_limit)}). The number of the site holds.`
      : `Admin ${admin.id} set the number of invites of member ${member.id} to ${inviteLimit} (it was ${String(member.invite_limit)}).`,
  );
}
