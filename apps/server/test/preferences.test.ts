import {
  API,
  type CreateTableRequest,
  DEFAULT_PREFERENCES,
  HAND_LAYOUTS,
} from "@charbarg/protocol";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/accounts/passwords.ts";
import { preferencesOf } from "../src/accounts/preferences.ts";
import { openDatabase } from "../src/db/database.ts";
import { migrate } from "../src/db/migrations.ts";
import type { Db } from "../src/db/schema.ts";
import { createTestDatabase } from "./helpers/database.ts";
import {
  ADMIN,
  type Client,
  linkToken,
  startTestServer,
} from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const START = { sounds: true, autoPlay: false, handLayout: "rows" };

const hokmTable: CreateTableRequest = {
  game: "hokm",
  variant: null,
  name: "Friday night",
  visibility: "private",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};

describe("the switches of a person", () => {
  let server: TestServer;
  let admin: Client;
  let sara: Client;
  let saraId: string;

  beforeEach(async () => {
    server = await startTestServer();
    admin = await server.admin();
    ({
      browser: sara,
      user: { id: saraId },
    } = await server.member("Sara"));
  });
  afterEach(() => server.close());

  const mine = async (who: Client) =>
    (await who.ok(API.getSession)).user!.preferences;
  const stored = async (userId: string) =>
    (
      await server.db
        .selectFrom("users")
        .select("preferences")
        .where("id", "=", userId)
        .executeTakeFirstOrThrow()
    ).preferences;

  it("start with sounds on, auto-play off and a hand in two rows, for a new person", async () => {
    expect(DEFAULT_PREFERENCES).toEqual(START);
    // The admin, from the command line.
    expect(await mine(admin)).toEqual(START);
    // A member, in the reply to the sign-up and to a login.
    await admin.ok(API.createInvite, { email: "omid@example.com" });
    const omid = server.client();
    const signedUp = await omid.ok(API.signUp, {
      token: linkToken(server.mailer.last("omid@example.com")),
      name: "Omid",
      password: "Omid password",
      locale: "fa",
    });
    expect(signedUp.user.preferences).toEqual(START);
    const loggedIn = await server.client().ok(API.login, {
      email: "omid@example.com",
      password: "Omid password",
    });
    expect(loggedIn.user.preferences).toEqual(START);
    // Nothing is stored until the person chooses.
    expect(await stored(signedUp.user.id)).toBeNull();
  });

  it("keep a change after a new login, on another device", async () => {
    const changed = await sara.ok(API.updateMe, {
      preferences: { autoPlay: true },
    });
    expect(changed.user.preferences).toEqual({
      ...START,
      sounds: true,
      autoPlay: true,
    });
    expect(await mine(sara)).toEqual({
      ...START,
      sounds: true,
      autoPlay: true,
    });

    await sara.ok(API.logout);
    const other = server.client("10.0.0.7");
    const { user } = await other.ok(API.login, {
      email: "sara@example.com",
      password: "Sara password",
    });
    expect(user.preferences).toEqual({
      ...START,
      sounds: true,
      autoPlay: true,
    });

    // One switch alone: the other one stays.
    const quiet = await other.ok(API.updateMe, {
      preferences: { sounds: false },
    });
    expect(quiet.user.preferences).toEqual({
      ...START,
      sounds: false,
      autoPlay: true,
    });
    // Back to the starting value is a choice too, and it is kept.
    await other.ok(API.updateMe, { preferences: { autoPlay: false } });
    expect(await mine(other)).toEqual({
      ...START,
      sounds: false,
      autoPlay: false,
    });
    expect(JSON.parse((await stored(saraId))!)).toEqual({
      sounds: false,
      autoPlay: false,
    });
  });

  it("keep the layout of the hand for the next game, and on another device", async () => {
    expect(HAND_LAYOUTS).toEqual(["big", "fan", "rows"]);
    expect(await mine(sara)).toMatchObject({ handLayout: "rows" });
    const fan = await sara.ok(API.updateMe, {
      preferences: { handLayout: "fan" },
    });
    // The switches stay as they are.
    expect(fan.user.preferences).toEqual({ ...START, handLayout: "fan" });
    expect(JSON.parse((await stored(saraId))!)).toEqual({ handLayout: "fan" });

    await sara.ok(API.logout);
    const other = server.client("10.0.0.7");
    const { user } = await other.ok(API.login, {
      email: "sara@example.com",
      password: "Sara password",
    });
    expect(user.preferences).toEqual({ ...START, handLayout: "fan" });

    // Each of the three can be chosen, with a switch in the same call.
    for (const handLayout of HAND_LAYOUTS) {
      const { user } = await other.ok(API.updateMe, {
        preferences: { handLayout, sounds: false },
      });
      expect(user.preferences).toEqual({
        ...START,
        sounds: false,
        handLayout,
      });
      expect(await mine(other)).toEqual(user.preferences);
    }
    // A switch alone leaves the layout.
    await other.ok(API.updateMe, { preferences: { handLayout: "big" } });
    await other.ok(API.updateMe, { preferences: { autoPlay: true } });
    expect(await mine(other)).toEqual({
      sounds: false,
      autoPlay: true,
      handLayout: "big",
    });
  });

  it("store only what the person chose", async () => {
    await sara.ok(API.updateMe, { preferences: { autoPlay: true } });
    expect(JSON.parse((await stored(saraId))!)).toEqual({ autoPlay: true });
    // No switch named: nothing changes.
    await sara.ok(API.updateMe, { preferences: {} });
    expect(await mine(sara)).toEqual({
      ...START,
      sounds: true,
      autoPlay: true,
    });
  });

  it("stay as they are when the name or the language changes", async () => {
    await sara.ok(API.updateMe, { preferences: { sounds: false } });
    const { user } = await sara.ok(API.updateMe, {
      name: "Sara K",
      locale: "fa",
    });
    expect(user).toMatchObject({
      name: "Sara K",
      locale: "fa",
      preferences: { sounds: false, autoPlay: false },
    });
    // All three in one call.
    const all = await sara.ok(API.updateMe, {
      name: "Sara",
      locale: "en",
      preferences: { autoPlay: true },
    });
    expect(all.user).toMatchObject({
      name: "Sara",
      locale: "en",
      preferences: { sounds: false, autoPlay: true },
    });
    expect((await sara.ok(API.getSession)).user).toEqual(all.user);
  });

  it("refuse a value that does not fit, and a setting that does not exist", async () => {
    await sara.ok(API.updateMe, { preferences: { autoPlay: true } });
    const bad: unknown[] = [
      { sounds: "yes" },
      { sounds: 1 },
      { sounds: null },
      { autoPlay: "false" },
      // The layout of the hand is one of three words.
      { handLayout: "row" },
      { handLayout: "grid" },
      { handLayout: "FAN" },
      { handLayout: "" },
      { handLayout: true },
      { handLayout: 1 },
      { handLayout: null },
      { handLayout: ["fan"] },
      { handLayout: "fan", sounds: "yes" },
      { volume: 3 },
      // One good switch does not carry a bad one in.
      { sounds: false, volume: 3 },
      { sounds: false, autoPlay: "no" },
      true,
      "sounds",
      [],
      null,
    ];
    for (const preferences of bad) {
      expect(
        await sara.fail(API.updateMe, { preferences }),
        JSON.stringify(preferences),
      ).toEqual({ status: 400, code: "bad_request" });
    }
    // A bad switch stops the whole call: the name does not change.
    expect(
      (await sara.fail(API.updateMe, { name: "Other", preferences: { x: 1 } }))
        .code,
    ).toBe("bad_request");
    expect((await sara.ok(API.getSession)).user).toMatchObject({
      name: "Sara",
      preferences: { sounds: true, autoPlay: true },
    });
  });

  it("belong to one person: nobody changes those of another", async () => {
    const { browser: omid, user: omidUser } = await server.member("Omid");
    await sara.ok(API.updateMe, {
      preferences: { sounds: false, autoPlay: true },
    });
    expect(await mine(omid)).toEqual(START);
    expect(await mine(admin)).toEqual(START);
    expect(await stored(omidUser.id)).toBeNull();

    // The call changes the person of the login, whatever else it holds.
    const tried = await omid.ok(API.updateMe, {
      id: saraId,
      userId: saraId,
      preferences: { sounds: true },
    } as never);
    expect(tried.user.id).toBe(omidUser.id);
    expect(await mine(sara)).toEqual({
      ...START,
      sounds: false,
      autoPlay: true,
    });

    // The admin has no call for the switches of a member.
    const { members } = await admin.ok(API.listMembers);
    expect(JSON.stringify(members)).not.toContain("preferences");
    expect(JSON.stringify(members)).not.toContain("autoPlay");

    // With no login nothing changes.
    expect(
      await server
        .client()
        .fail(API.updateMe, { preferences: { sounds: true } }),
    ).toEqual({ status: 401, code: "unauthorized" });
  });

  it("keep every change when several come at the same moment", async () => {
    await Promise.all([
      sara.ok(API.updateMe, { preferences: { sounds: false } }),
      sara.ok(API.updateMe, { preferences: { autoPlay: true } }),
      sara.ok(API.updateMe, { preferences: { handLayout: "fan" } }),
    ]);
    expect(await mine(sara)).toEqual({
      sounds: false,
      autoPlay: true,
      handLayout: "fan",
    });
  });

  it("are not shown to the other people at a table", async () => {
    await sara.ok(API.updateMe, {
      preferences: { sounds: false, autoPlay: true },
    });
    const { table } = await admin.ok(API.createTable, {
      ...hokmTable,
      visibility: "open",
    });
    await sara.ok(API.sitDown, {}, { tableId: table.id });
    const seen = await admin.ok(API.getTable, undefined, {
      tableId: table.id,
    });
    expect(JSON.stringify(seen)).toContain("Sara");
    expect(JSON.stringify(seen)).not.toContain("preferences");
    expect(JSON.stringify(seen)).not.toContain("autoPlay");
  });

  describe("of a guest", () => {
    let tableId: string;
    beforeEach(async () => {
      tableId = (await admin.ok(API.createTable, hokmTable)).table.id;
    });

    const guest = async (name: string, host = admin, table = tableId) => {
      await host.ok(
        API.inviteToTable,
        { email: "mina@example.com" },
        { tableId: table },
      );
      const browser = server.client();
      const { user } = await browser.ok(API.joinAsGuest, {
        token: linkToken(server.mailer.last("mina@example.com")),
        name,
        locale: "en",
      });
      return { browser, user };
    };

    it("start the same, and a change is kept", async () => {
      const { browser, user } = await guest("Mina");
      expect(user.preferences).toEqual(START);
      const changed = await browser.ok(API.updateMe, {
        preferences: { autoPlay: true },
      });
      expect(changed.user).toMatchObject({
        role: "guest",
        preferences: { sounds: true, autoPlay: true },
      });
      expect(await mine(browser)).toEqual({
        ...START,
        sounds: true,
        autoPlay: true,
      });
    });

    it("stay with the guest who is invited again", async () => {
      const first = await guest("Mina");
      await first.browser.ok(API.updateMe, { preferences: { sounds: false } });
      // Another evening: Sara opens a table and invites the same address.
      const second = (
        await sara.ok(API.createTable, { ...hokmTable, name: "Saturday" })
      ).table.id;
      const again = await guest("Mina K", sara, second);
      expect(again.user).toMatchObject({
        id: first.user.id,
        guestTableId: second,
        preferences: { sounds: false, autoPlay: false },
      });
    });

    it("stay with the guest who becomes a member", async () => {
      const asGuest = await guest("Mina");
      await asGuest.browser.ok(API.updateMe, {
        preferences: { autoPlay: true, handLayout: "fan" },
      });
      await admin.ok(API.createInvite, { email: "mina@example.com" });
      const { user } = await server.client().ok(API.signUp, {
        token: linkToken(server.mailer.last("mina@example.com")),
        name: "Mina Karimi",
        password: "mina password",
        locale: "en",
      });
      expect(user).toMatchObject({
        id: asGuest.user.id,
        role: "member",
        preferences: { sounds: true, autoPlay: true, handLayout: "fan" },
      });
    });
  });
});

describe("a database from before the switches", () => {
  it("gives every person the starting values, and changes nothing they chose", async () => {
    const database = await createTestDatabase();
    const old = openDatabase(database.url);
    // The site as it was: the steps up to the one before this one.
    await migrate(old as unknown as Db, "014_invite_rounds");
    const hash = await hashPassword(ADMIN.password);
    await sql`
      insert into users (id, email, name, password_hash, role, locale, created_at)
      values ('old-admin', ${ADMIN.email}, 'Ali', ${hash}, 'admin', 'fa', 1)
    `.execute(old);
    await sql`
      insert into users (id, email, name, password_hash, role, locale, invited_by, invite_limit, created_at)
      values ('old-member', 'sara@example.com', 'Sara', ${hash}, 'member', 'en', 'old-admin', 5, 2)
    `.execute(old);
    await sql`
      insert into users (id, name, role, locale, guest_email, created_at)
      values ('old-guest', 'Mina', 'guest', 'fa', 'mina@example.com', 3)
    `.execute(old);
    const before = await sql<Record<string, unknown>>`
      select * from users order by created_at
    `.execute(old);
    await old.destroy();

    // The new server starts on it.
    const server = await startTestServer({ database });
    try {
      const rows = await server.db
        .selectFrom("users")
        .selectAll()
        .orderBy("created_at")
        .execute();
      // Every value from before is as it was. Only the new column came.
      expect(rows).toEqual(
        before.rows.map((row) => ({ ...row, preferences: null })),
      );

      const admin = await server.admin();
      expect((await admin.ok(API.getSession)).user).toMatchObject({
        id: "old-admin",
        locale: "fa",
        preferences: START,
      });
      const sara = server.client();
      const { user } = await sara.ok(API.login, {
        email: "sara@example.com",
        password: ADMIN.password,
      });
      expect(user).toMatchObject({ id: "old-member", preferences: START });
      // And a person from before can change them.
      const changed = await sara.ok(API.updateMe, {
        preferences: { autoPlay: true },
      });
      expect(changed.user.preferences).toEqual({ ...START, autoPlay: true });
      const laidOut = await sara.ok(API.updateMe, {
        preferences: { handLayout: "big" },
      });
      expect(laidOut.user.preferences).toEqual({
        ...START,
        autoPlay: true,
        handLayout: "big",
      });
    } finally {
      await server.close();
    }
  });
});

describe("stored switches that do not fit", () => {
  it("fall back to the starting value, each switch on its own", () => {
    const of = (preferences: string | null) => preferencesOf({ preferences });
    expect(of(null)).toEqual(START);
    for (const broken of ["{", "", "[]", "null", "3", '"sounds"']) {
      expect(of(broken), broken).toEqual(START);
    }
    // A switch that is gone, and a value of the wrong kind, are left out.
    expect(of('{"sounds":"x","gone":1,"autoPlay":true}')).toEqual({
      ...START,
      autoPlay: true,
    });
    // A layout that is not one of the three is not kept either.
    expect(of('{"handLayout":"grid","sounds":false}')).toEqual({
      ...START,
      sounds: false,
    });
    expect(of('{"handLayout":"fan"}')).toEqual({ ...START, handLayout: "fan" });
  });
});
