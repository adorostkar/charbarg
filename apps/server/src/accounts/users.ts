import type { Locale, Me, Member, PreferenceChanges } from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { Db, UserRow } from "../db/schema.ts";
import { checkThenWrite } from "../db/transaction.ts";
import { ApiFailure } from "../errors.ts";
import { newId } from "../util/secrets.ts";
import { allowanceOf } from "./invite-allowance.ts";
import { nameKey, refuseTakenName } from "./names.ts";
import { hashPassword, verifyDecoy, verifyPassword } from "./passwords.ts";
import { preferencesOf, withPreferences } from "./preferences.ts";
import { getSettings } from "./settings.ts";

/** A user as they see themselves. It holds no password. */
export function toMe(user: UserRow): Me {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    locale: user.locale,
    preferences: preferencesOf(user),
    guestTableId: user.guest_table_id,
  };
}

export function findUserByEmail(
  db: Db,
  email: string,
): Promise<UserRow | undefined> {
  return db
    .selectFrom("users")
    .selectAll()
    .where("email", "=", email)
    .executeTakeFirst();
}

/** The user with this email and password. Throws if there is none. */
export async function checkLogin(
  ctx: Context,
  email: string,
  password: string,
): Promise<UserRow> {
  const user = await findUserByEmail(ctx.db, email);
  if (!user?.password_hash) {
    await verifyDecoy(password);
    throw new ApiFailure("invalid_credentials");
  }
  if (!(await verifyPassword(user.password_hash, password))) {
    throw new ApiFailure("invalid_credentials");
  }
  return user;
}

/**
 * Make the admin account. The site has one admin: the first account.
 * Throws a plain `Error` with a clear text, for the command line.
 */
export async function createAdmin(
  ctx: Context,
  input: { email: string; name: string; password: string; locale: Locale },
): Promise<UserRow> {
  const passwordHash = await hashPassword(input.password);
  return checkThenWrite(ctx.db, async (trx) => {
    const admin = await trx
      .selectFrom("users")
      .select("email")
      .where("role", "=", "admin")
      .executeTakeFirst();
    if (admin) {
      throw new Error(`There is already an admin account: ${admin.email}`);
    }
    if (await findUserByEmail(trx, input.email)) {
      throw new Error(`There is already an account with ${input.email}`);
    }
    const user: UserRow = {
      id: newId(),
      email: input.email,
      name: input.name,
      password_hash: passwordHash,
      role: "admin",
      locale: input.locale,
      preferences: null,
      guest_table_id: null,
      guest_email: null,
      invited_by: null,
      invite_limit: null,
      invite_round: 0,
      invites_renewed_at: null,
      invited_in_round: 0,
      created_at: ctx.now(),
    };
    await trx.insertInto("users").values(user).execute();
    return user;
  });
}

/**
 * Change my name, my language or my settings. A new name must be one
 * that no other person has: see `refuseTakenName`. A name that only
 * changes its capitals or its spaces is still my own name, and is not
 * checked. So a person whose name was the same as another's before that
 * rule keeps it until they choose another one.
 *
 * The settings are read again inside the change. So two changes at the
 * same moment, each of another setting, both hold.
 */
export async function updateUser(
  db: Db,
  user: UserRow,
  changes: {
    name?: string | undefined;
    locale?: Locale | undefined;
    preferences?: PreferenceChanges | undefined;
  },
): Promise<UserRow> {
  const next: UserRow = {
    ...user,
    name: changes.name ?? user.name,
    locale: changes.locale ?? user.locale,
  };
  const save = (trx: Db) =>
    trx
      .updateTable("users")
      .set({ name: next.name, locale: next.locale })
      .where("id", "=", user.id)
      .execute();
  const newName = nameKey(next.name) !== nameKey(user.name);
  const switches = changes.preferences;
  if (!newName && !switches) {
    await save(db);
    return next;
  }
  return checkThenWrite(db, async (trx) => {
    if (newName) await refuseTakenName(trx, next.name, user.id);
    await save(trx);
    if (!switches) return next;
    const now = await trx
      .selectFrom("users")
      .select("preferences")
      .where("id", "=", user.id)
      .executeTakeFirstOrThrow();
    const preferences = withPreferences(now.preferences, switches);
    await trx
      .updateTable("users")
      .set({ preferences })
      .where("id", "=", user.id)
      .execute();
    return { ...next, preferences };
  });
}

/** Everyone with an account, in the order they joined. For the admin. */
export async function listMembers(ctx: Context): Promise<Member[]> {
  const now = ctx.now();
  const users = await ctx.db
    .selectFrom("users")
    .selectAll()
    .where("role", "!=", "guest")
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  // What counts against the number of a person: the invites that wait,
  // and the members who joined from one, of the round of invites the
  // person is in. See `invitesUsed`.
  const roundOf = new Map(users.map((user) => [user.id, user.invite_round]));
  const usedBy = new Map<string, number>();
  const count = (inviter: string, round: number) => {
    if (roundOf.get(inviter) !== round) return;
    usedBy.set(inviter, (usedBy.get(inviter) ?? 0) + 1);
  };
  const waiting = await ctx.db
    .selectFrom("invites")
    .select(["invited_by", "invite_round"])
    .where("accepted_at", "is", null)
    .where("revoked_at", "is", null)
    .where("expires_at", ">", now)
    .execute();
  for (const invite of waiting) count(invite.invited_by, invite.invite_round);
  for (const user of users) {
    if (user.invited_by !== null) count(user.invited_by, user.invited_in_round);
  }
  const names = new Map(users.map((user) => [user.id, user.name]));
  const { inviteLimit } = await getSettings(ctx.db);
  return users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email ?? "",
    role: user.role === "admin" ? "admin" : "member",
    joinedAt: user.created_at,
    invitedBy:
      user.invited_by === null
        ? null
        : { id: user.invited_by, name: names.get(user.invited_by) ?? "" },
    allowance: allowanceOf(user, inviteLimit, usedBy.get(user.id) ?? 0),
    invitesUsed: usedBy.get(user.id) ?? 0,
  }));
}

/** One member as the admin sees them. Throws if there is none. */
export async function memberOf(ctx: Context, userId: string): Promise<Member> {
  const member = (await listMembers(ctx)).find((one) => one.id === userId);
  if (!member) throw new ApiFailure("not_found", "No such member");
  return member;
}
