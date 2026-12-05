import type { Context } from "../context.ts";
import type { Db, UserRow } from "../db/schema.ts";
import { hashToken, newToken } from "../util/secrets.ts";

export const SESSION_COOKIE = "charbarg_session";

const DAY = 24 * 60 * 60 * 1000;

/** Log a user in. Returns the secret that goes into the cookie. */
export async function createSession(
  ctx: Context,
  userId: string,
): Promise<string> {
  const now = ctx.now();
  // Old logins are of no use. Clear them out while we are here.
  await ctx.db.deleteFrom("sessions").where("expires_at", "<=", now).execute();
  const token = newToken();
  await ctx.db
    .insertInto("sessions")
    .values({
      token_hash: hashToken(token),
      user_id: userId,
      created_at: now,
      expires_at: now + ctx.config.sessionDays * DAY,
    })
    .execute();
  return token;
}

/**
 * The user of a cookie value, or `null` if the login is unknown or too
 * old. A login that is used stays alive: once a day its end moves on.
 * `renewed` then tells the caller to send the cookie again.
 */
export async function findSession(
  ctx: Context,
  token: string,
): Promise<{ user: UserRow; renewed: boolean } | null> {
  const now = ctx.now();
  const tokenHash = hashToken(token);
  const row = await ctx.db
    .selectFrom("sessions")
    .innerJoin("users", "users.id", "sessions.user_id")
    .selectAll("users")
    .select("sessions.expires_at")
    .where("sessions.token_hash", "=", tokenHash)
    .where("sessions.expires_at", ">", now)
    .executeTakeFirst();
  if (!row) return null;
  const { expires_at: expiresAt, ...user } = row;
  const lifetime = ctx.config.sessionDays * DAY;
  const renewed = expiresAt - now < lifetime - DAY;
  if (renewed) {
    await ctx.db
      .updateTable("sessions")
      .set({ expires_at: now + lifetime })
      .where("token_hash", "=", tokenHash)
      .execute();
  }
  return { user, renewed };
}

/** Is this login still good? */
export async function sessionLives(
  ctx: Context,
  token: string,
): Promise<boolean> {
  const row = await ctx.db
    .selectFrom("sessions")
    .select("user_id")
    .where("token_hash", "=", hashToken(token))
    .where("expires_at", ">", ctx.now())
    .executeTakeFirst();
  return row !== undefined;
}

/** Log one device out. Its open sockets are closed. */
export async function endSession(ctx: Context, token: string): Promise<void> {
  await ctx.db
    .deleteFrom("sessions")
    .where("token_hash", "=", hashToken(token))
    .execute();
  ctx.sockets.endSession(token);
}

/** How many live logins a user has besides the one of this cookie value. */
export async function countOtherSessions(
  ctx: Context,
  userId: string,
  token: string,
): Promise<number> {
  const { count } = await ctx.db
    .selectFrom("sessions")
    .select((eb) => eb.fn.countAll<number>().as("count"))
    .where("user_id", "=", userId)
    .where("token_hash", "!=", hashToken(token))
    .where("expires_at", ">", ctx.now())
    .executeTakeFirstOrThrow();
  // PostgreSQL gives a count as text.
  return Number(count);
}

/**
 * Log a user out everywhere but at the login of this cookie value. This
 * is the part for the database. When it is saved, the caller must close
 * the open sockets too: `ctx.sockets.endOthers`.
 */
export async function endOtherSessions(
  db: Db,
  userId: string,
  keepToken: string,
): Promise<void> {
  await db
    .deleteFrom("sessions")
    .where("user_id", "=", userId)
    .where("token_hash", "!=", hashToken(keepToken))
    .execute();
}

/**
 * Log a user out everywhere. This is the part for the database, so that
 * it can be saved together with other changes. When they are saved, the
 * caller must close the open sockets too: `ctx.sockets.endUser`.
 */
export async function endAllSessions(db: Db, userId: string): Promise<void> {
  await db.deleteFrom("sessions").where("user_id", "=", userId).execute();
}
