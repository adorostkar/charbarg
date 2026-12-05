import type { Kysely } from "kysely";
import { openDatabase } from "./database.ts";
import { migrate } from "./migrations.ts";
import { TABLES_IN_COPY_ORDER } from "./schema.ts";

type AnyDb = Kysely<Record<string, Record<string, unknown>>>;

/**
 * Copy all data from one database to another, for a move from SQLite to
 * PostgreSQL (or back). The target must be empty. Stop the server first.
 * Returns how many rows went into each table.
 */
export async function copyDatabase(
  fromUrl: string,
  toUrl: string,
): Promise<Record<string, number>> {
  const from = openDatabase(fromUrl);
  const to = openDatabase(toUrl);
  try {
    // Both sides must have the same tables.
    await migrate(from);
    await migrate(to);
    const source = from as unknown as AnyDb;
    const counts: Record<string, number> = {};
    await (to as unknown as AnyDb).transaction().execute(async (target) => {
      for (const table of TABLES_IN_COPY_ORDER) {
        const existing = await target
          .selectFrom(table)
          .selectAll()
          .limit(1)
          .execute();
        if (existing.length > 0) {
          throw new Error(
            `The target database is not empty: "${table}" has rows.`,
          );
        }
      }
      for (const table of TABLES_IN_COPY_ORDER) {
        const rows = await source.selectFrom(table).selectAll().execute();
        for (let i = 0; i < rows.length; i += 200) {
          await target
            .insertInto(table)
            .values(rows.slice(i, i + 200))
            .execute();
        }
        counts[table] = rows.length;
      }
    });
    return counts;
  } finally {
    await from.destroy();
    await to.destroy();
  }
}
