import type { Transaction } from "kysely";
import type { Db, Schema } from "./schema.ts";

/** Did the database say "someone else got in the way, try again"? */
function shouldRetry(error: unknown): boolean {
  const { code, errcode } = error as { code?: unknown; errcode?: unknown };
  // PostgreSQL: serialization failure and deadlock.
  if (code === "40001" || code === "40P01") return true;
  // SQLite: busy. This can happen when the command line tool writes
  // while the server runs.
  return typeof errcode === "number" && (errcode & 0xff) === 5;
}

/**
 * Run work that first checks something and then writes, such as "count
 * the invites, then add one".
 *
 * Two such runs at the same moment must not both pass the check. SQLite
 * runs one transaction at a time, so it is safe as it is. PostgreSQL is
 * asked for the `serializable` level: it then stops one of the two runs,
 * and that run is tried again here. It then sees what the other one wrote.
 */
export async function checkThenWrite<T>(
  db: Db,
  work: (trx: Transaction<Schema>) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db
        .transaction()
        .setIsolationLevel("serializable")
        .execute(work);
    } catch (error) {
      if (attempt >= 12 || !shouldRetry(error)) throw error;
      // Wait a little, and not the same time for everyone.
      await new Promise((resolve) =>
        setTimeout(resolve, Math.random() * 10 * attempt),
      );
    }
  }
}
