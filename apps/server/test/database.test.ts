import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseKind, openDatabase } from "../src/db/database.ts";
import { migrate } from "../src/db/migrations.ts";
import type { Db, UserRow } from "../src/db/schema.ts";
import { createTestDatabase, type TestDatabase } from "./helpers/database.ts";

const user: UserRow = {
  id: "u1",
  email: "ali@example.com",
  name: "Ali",
  password_hash: "x",
  role: "admin",
  locale: "fa",
  guest_table_id: null,
  invited_by: null,
  // Larger than 32 bits, as every real time is.
  created_at: 1_800_000_000_123,
};

describe("database", () => {
  let database: TestDatabase;
  let db: Db;

  beforeEach(async () => {
    database = await createTestDatabase();
    db = openDatabase(database.url);
    await migrate(db);
  });
  afterEach(async () => {
    await db.destroy();
    await database.drop();
  });

  it("builds the tables, and building them again changes nothing", async () => {
    await db.insertInto("users").values(user).execute();
    await migrate(db);
    const rows = await db.selectFrom("users").selectAll().execute();
    expect(rows).toEqual([user]);
  });

  it("gives times and counts back as numbers", async () => {
    await db.insertInto("users").values(user).execute();
    const row = await db
      .selectFrom("users")
      .select((eb) => ["created_at", eb.fn.countAll<number>().as("n")])
      .groupBy("created_at")
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ created_at: user.created_at, n: 1 });
  });

  it("allows one account per email, and many guests with no email", async () => {
    await db.insertInto("users").values(user).execute();
    await expect(
      db
        .insertInto("users")
        .values({ ...user, id: "u2" })
        .execute(),
    ).rejects.toThrow();
    const guest = { ...user, email: null, role: "guest" as const };
    await db
      .insertInto("users")
      .values([
        { ...guest, id: "g1" },
        { ...guest, id: "g2" },
      ])
      .execute();
  });

  it("refuses a second admin", async () => {
    await db.insertInto("users").values(user).execute();
    await expect(
      db
        .insertInto("users")
        .values({ ...user, id: "u2", email: "second@example.com" })
        .execute(),
    ).rejects.toThrow();
    await db
      .insertInto("users")
      .values([
        { ...user, id: "m1", email: "m1@example.com", role: "member" },
        { ...user, id: "m2", email: "m2@example.com", role: "member" },
      ])
      .execute();
  });

  it("removes the logins of a user that is removed", async () => {
    await db.insertInto("users").values(user).execute();
    await db
      .insertInto("sessions")
      .values({ token_hash: "h", user_id: "u1", created_at: 1, expires_at: 2 })
      .execute();
    await expect(
      db
        .insertInto("sessions")
        .values({
          token_hash: "h2",
          user_id: "nobody",
          created_at: 1,
          expires_at: 2,
        })
        .execute(),
    ).rejects.toThrow();
    await db.deleteFrom("users").where("id", "=", "u1").execute();
    expect(await db.selectFrom("sessions").selectAll().execute()).toEqual([]);
  });

  it("refuses an address that is not SQLite or PostgreSQL", () => {
    expect(databaseKind("sqlite:data/x.db")).toBe("sqlite");
    expect(databaseKind("postgresql://localhost/x")).toBe("postgres");
    expect(() => databaseKind("mysql://localhost/x")).toThrow();
  });
});
