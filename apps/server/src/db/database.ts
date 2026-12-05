import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Kysely, PostgresDialect, SqliteDialect } from "kysely";
import pg from "pg";
import type { Db, Schema } from "./schema.ts";
import { openSqlite } from "./sqlite.ts";

export type DatabaseKind = "sqlite" | "postgres";

/** Which database an address is for. Throws if it is neither. */
export function databaseKind(url: string): DatabaseKind {
  if (url.startsWith("sqlite:")) return "sqlite";
  if (/^postgres(ql)?:\/\//.test(url)) return "postgres";
  throw new Error(
    'DATABASE_URL must start with "sqlite:" or "postgres://". ' +
      "Example: sqlite:data/charbarg.db",
  );
}

/** PostgreSQL gives big whole numbers as text. We keep times in them. */
const INT8 = 20;

export function postgresPool(url: string): pg.Pool {
  const getTypeParser = ((oid: number, format?: "text") =>
    oid === INT8
      ? Number
      : pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser;
  return new pg.Pool({
    connectionString: url,
    max: 10,
    types: { getTypeParser },
  });
}

/** Open the database. This does not create or change any table. */
export function openDatabase(url: string): Db {
  if (databaseKind(url) === "postgres") {
    return new Kysely<Schema>({
      dialect: new PostgresDialect({ pool: postgresPool(url) }),
    });
  }
  const file = url.slice("sqlite:".length);
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  return new Kysely<Schema>({
    dialect: new SqliteDialect({ database: openSqlite(file) }),
  });
}
