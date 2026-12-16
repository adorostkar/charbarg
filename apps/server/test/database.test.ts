import type { Kysely } from "kysely";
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
  preferences: null,
  guest_table_id: null,
  guest_email: null,
  invited_by: null,
  invite_limit: null,
  invite_round: 0,
  invites_renewed_at: null,
  invited_in_round: 0,
  // Larger than 32 bits, as every real time is.
  created_at: 1_800_000_000_123,
};

/** A user as it was before the address of a guest was kept. */
type OldUser = Omit<
  UserRow,
  | "guest_email"
  | "invite_limit"
  | "invite_round"
  | "invites_renewed_at"
  | "invited_in_round"
  | "preferences"
>;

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

  it("fills in the address of guests that were made before it was kept", async () => {
    // A database as it was before the step that added the column.
    const before = await createTestDatabase();
    const old = openDatabase(before.url) as unknown as Kysely<{
      users: OldUser;
      tables: Record<string, unknown>;
      table_invites: Record<string, unknown>;
    }>;
    try {
      await migrate(old as unknown as Db, "004_table_invites");
      await fillOldGuests(old);
      await migrate(old as unknown as Db);

      const rows = await (old as unknown as Db)
        .selectFrom("users")
        .select(["id", "guest_email"])
        .orderBy("id")
        .execute();
      expect(rows).toEqual([
        { id: "g1", guest_email: "mina@example.com" },
        // Two rows cannot share one address. Both are left without one.
        { id: "g2", guest_email: null },
        { id: "g3", guest_email: null },
        { id: "g4", guest_email: null },
        { id: "u1", guest_email: null },
      ]);
    } finally {
      await old.destroy();
      await before.drop();
    }
  });

  /** Guests and their invites, in the shape of before the address was kept. */
  async function fillOldGuests(
    old: Kysely<{
      users: OldUser;
      tables: Record<string, unknown>;
      table_invites: Record<string, unknown>;
    }>,
  ): Promise<void> {
    // The columns that came later are not there yet.
    const {
      guest_email: _1,
      invite_limit: _2,
      invite_round: _3,
      invites_renewed_at: _4,
      invited_in_round: _5,
      preferences: _6,
      ...admin
    } = user;
    void [_1, _2, _3, _4, _5, _6];
    const guest = (id: string) => ({
      ...admin,
      id,
      email: null,
      password_hash: null,
      role: "guest" as const,
      guest_table_id: "t1",
    });
    await old
      .insertInto("users")
      .values([admin, guest("g1"), guest("g2"), guest("g3"), guest("g4")])
      .execute();
    await old
      .insertInto("tables")
      .values({
        id: "t1",
        game: "hokm",
        variant: null,
        name: "Old table",
        host_id: "u1",
        visibility: "private",
        bots_allowed: 1,
        voice: 0,
        turn_seconds: null,
        stake: 0,
        options: "{}",
        carry: null,
        seat_count: 4,
        status: "waiting",
        created_at: 1,
        closed_at: null,
      })
      .execute();
    const invite = (id: string, email: string, guestId: string | null) => ({
      id,
      table_id: "t1",
      email,
      token_hash: `hash-${id}`,
      invited_by: "u1",
      created_at: 1,
      expires_at: 2,
      used_at: guestId === null ? null : 1,
      guest_user_id: guestId,
    });
    await old
      .insertInto("table_invites")
      .values([
        // g1: one guest, one address.
        invite("i1", "mina@example.com", "g1"),
        // g2 and g3: the same person, invited twice, became two guests.
        invite("i2", "reza@example.com", "g2"),
        invite("i3", "reza@example.com", "g3"),
        // An invite that nobody used.
        invite("i4", "unused@example.com", null),
        // g4 has no invite row.
      ])
      .execute();
  }

  it("refuses an address that is not SQLite or PostgreSQL", () => {
    expect(databaseKind("sqlite:data/x.db")).toBe("sqlite");
    expect(databaseKind("postgresql://localhost/x")).toBe("postgres");
    expect(() => databaseKind("mysql://localhost/x")).toThrow();
  });
});
