import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

export interface TestDatabase {
  /** The address to open it with. */
  url: string;
  /** Remove it. Close every connection first. */
  drop(): Promise<void>;
}

/**
 * A fresh, empty database for one test.
 *
 * The default is a SQLite file in its own temporary folder. To run the
 * same tests against PostgreSQL, set TEST_DATABASE_URL to a database the
 * tests may connect to, for example
 * `postgres://localhost:5432/postgres`. Each test then gets its own new
 * database on that server and drops it at the end.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const admin = process.env.TEST_DATABASE_URL;
  if (admin) {
    const name = `charbarg_test_${randomBytes(6).toString("hex")}`;
    const run = async (sql: string) => {
      const client = new pg.Client({ connectionString: admin });
      await client.connect();
      try {
        await client.query(sql);
      } finally {
        await client.end();
      }
    };
    await run(`CREATE DATABASE ${name}`);
    const url = new URL(admin);
    url.pathname = `/${name}`;
    return {
      url: url.toString(),
      drop: async () => {
        const client = new pg.Client({ connectionString: admin });
        await client.connect();
        try {
          // A connection that the test closed takes a moment to be gone
          // on the server. Wait for that. A drop by force would cut it
          // off, and its client would report an error after the test.
          for (let tries = 0; tries < 150; tries++) {
            const { rows } = await client.query<{ open: number }>(
              "SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = $1",
              [name],
            );
            if (rows[0]!.open === 0) break;
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
        } finally {
          await client.end();
        }
      },
    };
  }
  return createSqliteTestDatabase();
}

/** A fresh, empty SQLite database in its own temporary folder. */
export async function createSqliteTestDatabase(): Promise<TestDatabase> {
  const dir = await mkdtemp(join(tmpdir(), "charbarg-server-test-"));
  return {
    url: `sqlite:${join(dir, "test.db")}`,
    drop: () => rm(dir, { recursive: true, force: true }),
  };
}
