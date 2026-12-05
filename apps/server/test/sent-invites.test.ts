import {
  API,
  type CreateTableRequest,
  INVITE_KEPT_DAYS,
  INVITES_LIST_LENGTH,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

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

describe("the invites I sent", () => {
  let server: TestServer;
  let ali: Client;

  beforeEach(async () => {
    server = await startTestServer({ env: { BOT_DELAY_MS: "60000" } });
    ali = await server.admin();
  });
  afterEach(() => server.close());

  const list = (who: Client = ali) => who.ok(API.listInvites);
  /** What the list says, short: "mina@example.com site waiting". */
  const lines = async (who: Client = ali) =>
    (await list(who)).invites.map(
      (invite) => `${invite.email} ${invite.kind} ${invite.status}`,
    );
  const siteInvite = async (email: string, from: Client = ali) => {
    await from.ok(API.createInvite, { email });
    await server.idle();
    // Not in the same millisecond as the next one: the order is by time.
    server.advance(1000);
    return linkToken(server.mailer.last(email));
  };
  const openTable = async (from: Client = ali) =>
    (await from.ok(API.createTable, hokmTable)).table.id;
  const tableInvite = async (tableId: string, email: string) => {
    await ali.ok(API.inviteToTable, { email }, { tableId });
    await server.idle();
    server.advance(1000);
    return linkToken(server.mailer.last(email));
  };
  const signUp = async (token: string, name: string) => {
    const browser = server.client();
    await browser.ok(API.signUp, {
      token,
      name,
      password: `${name} password`,
      locale: "en",
    });
    return browser;
  };
  const joinAsGuest = async (token: string, name: string) => {
    const browser = server.client();
    await browser.ok(API.joinAsGuest, { token, name, locale: "en" });
    return browser;
  };
  /** A login that is new: after many days the old one has run out. */
  const logIn = async (email: string, password: string) => {
    const browser = server.client();
    await browser.ok(API.login, { email, password });
    return browser;
  };
  const rows = async () => ({
    site: (await server.db.selectFrom("invites").select("email").execute())
      .map((row) => row.email)
      .sort(),
    table: (
      await server.db.selectFrom("table_invites").select("email").execute()
    )
      .map((row) => row.email)
      .sort(),
  });

  it("gives my invites to the site and my guest invites in one list, newest first", async () => {
    const sara = (await server.member("Sara")).browser;
    await siteInvite("one@example.com");
    const tableId = await openTable();
    await tableInvite(tableId, "guest@example.com");
    // A member who is invited to a table is on the site already: that
    // invite is a note, and is not in the list.
    await tableInvite(tableId, "sara@example.com");
    await siteInvite("two@example.com");

    const mine = await list();
    expect(mine.invites).toEqual([
      {
        id: expect.any(String),
        kind: "site",
        email: "two@example.com",
        table: null,
        status: "waiting",
        sentAt: expect.any(Number),
        expiresAt: expect.any(Number),
      },
      {
        id: expect.any(String),
        kind: "guest",
        email: "guest@example.com",
        table: "Friday night",
        status: "waiting",
        sentAt: expect.any(Number),
        expiresAt: expect.any(Number),
      },
      expect.objectContaining({ kind: "site", email: "one@example.com" }),
      // Sara joined from an invite of the admin, before this test.
      expect.objectContaining({ email: "sara@example.com", status: "joined" }),
    ]);
    // A site link works 7 days, a guest link 24 hours.
    const [two, guest] = mine.invites;
    expect(two!.expiresAt - two!.sentAt).toBe(7 * DAY);
    expect(guest!.expiresAt - guest!.sentAt).toBe(24 * HOUR);
    // The numbers for the one quiet line, and what counts for the limit:
    // two that wait, and one member who joined.
    expect(mine).toMatchObject({
      total: 4,
      counts: { site: 3, guest: 1 },
      limit: null,
      used: 3,
    });
    // Each person has their own list.
    expect(await list(sara)).toMatchObject({
      invites: [],
      total: 0,
      counts: { site: 0, guest: 0 },
      used: 0,
    });
  });

  it("says what became of an invite: waiting, joined, played, expired, revoked", async () => {
    // A guest link whose table closes before it is used is dead.
    const first = await openTable();
    await tableInvite(first, "never@example.com");
    expect(await lines()).toEqual(["never@example.com guest waiting"]);
    await ali.ok(API.leaveTable, undefined, { tableId: first });
    expect(await lines()).toEqual(["never@example.com guest expired"]);

    const token = await siteInvite("mina@example.com");
    const tableId = await openTable();
    const guestToken = await tableInvite(tableId, "dara@example.com");
    expect((await lines()).slice(0, 2)).toEqual([
      "dara@example.com guest waiting",
      "mina@example.com site waiting",
    ]);

    // Both come in.
    const mina = await signUp(token, "Mina");
    const dara = await joinAsGuest(guestToken, "Dara");
    expect((await lines()).slice(0, 2)).toEqual([
      "dara@example.com guest joined",
      "mina@example.com site joined",
    ]);

    // "Played" is known from the record of the games: the person had a
    // seat in a game. The guest sits down, and a match starts.
    await dara.ok(API.sitDown, {}, { tableId });
    expect(await lines()).toContain("dara@example.com guest joined");
    await ali.ok(API.startGame, undefined, { tableId });
    expect((await lines()).slice(0, 2)).toEqual([
      "dara@example.com guest played",
      "mina@example.com site joined",
    ]);
    // The member plays at a table of her own, with bots.
    const hers = (
      await mina.ok(API.createTable, { ...hokmTable, name: "Mina's" })
    ).table.id;
    await mina.ok(API.startGame, undefined, { tableId: hers });
    expect(await lines()).toContain("mina@example.com site played");

    // One that is taken back, and one that runs out.
    await siteInvite("back@example.com");
    const [back] = (await list()).invites;
    await ali.ok(API.revokeInvite, undefined, { inviteId: back!.id });
    await siteInvite("late@example.com");
    expect((await lines()).slice(0, 2)).toEqual([
      "late@example.com site waiting",
      "back@example.com site revoked",
    ]);
    server.advance(8 * DAY);
    expect(await lines()).toEqual([
      "late@example.com site expired",
      "back@example.com site revoked",
      "dara@example.com guest played",
      "mina@example.com site played",
      "never@example.com guest expired",
    ]);
  });

  it("says played for a guest only when they played at the table of that invite", async () => {
    // Dara plays at a first table.
    const first = await openTable();
    const dara = await joinAsGuest(
      await tableInvite(first, "dara@example.com"),
      "Dara",
    );
    await dara.ok(API.sitDown, {}, { tableId: first });
    await ali.ok(API.startGame, undefined, { tableId: first });
    await dara.ok(API.leaveTable, undefined, { tableId: first });
    // The host goes to a new table and invites the same person again.
    // She comes in and does not play there.
    await ali.ok(API.leaveTable, undefined, { tableId: first });
    const second = (
      await ali.ok(API.createTable, { ...hokmTable, name: "Saturday" })
    ).table.id;
    await joinAsGuest(await tableInvite(second, "dara@example.com"), "Dara");
    expect(
      (await list()).invites.map((invite) => [invite.table, invite.status]),
    ).toEqual([
      ["Saturday", "joined"],
      ["Friday night", "played"],
    ]);
  });

  it("hides an invite when its 30 days are over, also before its row is deleted", async () => {
    const tableId = await openTable();
    await joinAsGuest(await tableInvite(tableId, "dara@example.com"), "Dara");
    await signUp(await siteInvite("mina@example.com"), "Mina");
    // Old invites are deleted once a day at the most. Here that is done
    // a few hours before the two are 30 days old.
    server.advance(30 * DAY - 2 * HOUR);
    ali = await server.admin();
    expect(await lines()).toEqual([
      "mina@example.com site joined",
      "dara@example.com guest joined",
    ]);
    server.advance(3 * HOUR);
    // The list does not show them any more. Their rows are still there
    // until the next day.
    expect(await list()).toMatchObject({
      invites: [],
      total: 0,
      counts: { site: 0, guest: 0 },
      used: 1,
    });
    expect(await rows()).toEqual({
      site: ["mina@example.com"],
      table: ["dara@example.com"],
    });
    server.advance(DAY);
    await list(await server.admin());
    expect(await rows()).toEqual({ site: [], table: [] });
  });

  it("stays short: the newest twenty, with the number of all", async () => {
    const tableId = await openTable();
    for (let n = 0; n < INVITES_LIST_LENGTH + 4; n++) {
      await tableInvite(tableId, `guest${n}@example.com`);
    }
    await siteInvite("one@example.com");
    const mine = await list();
    expect(mine.invites).toHaveLength(INVITES_LIST_LENGTH);
    expect(mine.invites.slice(0, 3).map((invite) => invite.email)).toEqual([
      "one@example.com",
      "guest23@example.com",
      "guest22@example.com",
    ]);
    expect(mine).toMatchObject({
      total: INVITES_LIST_LENGTH + 5,
      counts: { site: 1, guest: INVITES_LIST_LENGTH + 4 },
    });
  });

  it("lets an invite go 30 days after it ended, from the list and from the database", async () => {
    expect(INVITE_KEPT_DAYS).toBe(30);
    await ali.ok(API.updateAdminSettings, { inviteLimit: 2 });
    const sara = (await server.member("Sara")).browser;
    // Day 0: Sara invites two people. One joins the same day.
    const token = await siteInvite("mina@example.com", sara);
    await siteInvite("slow@example.com", sara);
    await signUp(token, "Mina");
    expect(await lines(sara)).toEqual([
      "slow@example.com site waiting",
      "mina@example.com site joined",
    ]);
    expect(
      (await sara.fail(API.createInvite, { email: "x@example.com" })).code,
    ).toBe("invite_limit_reached");

    // Day 29: both are still there. The second one ran out on day 7.
    server.advance(29 * DAY);
    const saraLater = () => logIn("sara@example.com", "Sara password");
    expect(await lines(await saraLater())).toEqual([
      "slow@example.com site expired",
      "mina@example.com site joined",
    ]);
    expect((await rows()).site).toEqual([
      "mina@example.com",
      "sara@example.com",
      "slow@example.com",
    ]);

    // Day 31: the one that was used is gone, 30 days after Mina joined.
    // The one that ran out stays until 30 days after that.
    server.advance(2 * DAY);
    expect(await lines(await saraLater())).toEqual([
      "slow@example.com site expired",
    ]);
    expect((await rows()).site).toEqual(["slow@example.com"]);
    // Day 38: that one is gone too. A waiting invite goes by the same
    // rule, when it has run out.
    server.advance(7 * DAY);
    expect(await list(await saraLater())).toMatchObject({
      invites: [],
      total: 0,
      counts: { site: 0, guest: 0 },
      // Mina still counts against the limit of Sara.
      limit: 2,
      used: 1,
    });
    expect((await rows()).site).toEqual([]);

    // Who invited whom stays known to the admin: it is kept with the
    // member, not with the invite.
    const { members } = await (await server.admin()).ok(API.listMembers);
    expect(
      members.map((member) => [
        member.name,
        member.invitedBy?.name ?? null,
        member.invitesUsed,
      ]),
    ).toEqual([
      ["Ali", null, 1],
      ["Sara", "Ali", 1],
      ["Mina", "Sara", 0],
    ]);
    // The limit still holds: one place is left, not two.
    const again = await saraLater();
    await siteInvite("a@example.com", again);
    expect(
      (await again.fail(API.createInvite, { email: "b@example.com" })).code,
    ).toBe("invite_limit_reached");
  });

  it("lets a guest invite go 30 days after the guest came in, or after its link was dead", async () => {
    const tableId = await openTable();
    const token = await tableInvite(tableId, "dara@example.com");
    await tableInvite(tableId, "never@example.com");
    await joinAsGuest(token, "Dara");
    server.advance(29 * DAY);
    ali = await server.admin();
    expect(await lines()).toEqual([
      "never@example.com guest expired",
      "dara@example.com guest joined",
    ]);
    // Day 30 and a bit: the used one goes. The other one ran out on day
    // 1, so it goes a day later.
    server.advance(DAY + HOUR);
    ali = await server.admin();
    expect(await lines()).toEqual(["never@example.com guest expired"]);
    expect((await rows()).table).toEqual(["never@example.com"]);
    server.advance(DAY);
    ali = await server.admin();
    expect(await lines()).toEqual([]);
    expect((await rows()).table).toEqual([]);
    // The guest is still the same guest: the row of the person stays.
    expect(
      await server.db
        .selectFrom("users")
        .select(["name", "guest_email"])
        .where("role", "=", "guest")
        .execute(),
    ).toEqual([{ name: "Dara", guest_email: "dara@example.com" }]);
  });

  it("keeps the invite of a member to a private table while the table is open", async () => {
    const sara = (await server.member("Sara")).browser;
    const tableId = await openTable();
    await tableInvite(tableId, "sara@example.com");
    expect((await sara.ok(API.listTables)).tables).toHaveLength(1);

    // Many days later the table is still open, and so is her way in,
    // also after a restart of the server.
    server.advance(45 * DAY);
    await server.stop();
    server = await startTestServer({
      database: server.database,
      env: { BOT_DELAY_MS: "60000" },
    });
    server.advance(45 * DAY);
    ali = await server.admin();
    await list();
    expect((await rows()).table).toEqual(["sara@example.com"]);
    const saraLater = await logIn("sara@example.com", "Sara password");
    expect((await saraLater.ok(API.listTables)).tables).toHaveLength(1);

    // The table closes. 30 days later the row is gone.
    await ali.ok(API.leaveTable, undefined, { tableId });
    server.advance(29 * DAY);
    await list(await server.admin());
    expect((await rows()).table).toEqual(["sara@example.com"]);
    server.advance(2 * DAY);
    await list(await server.admin());
    expect((await rows()).table).toEqual([]);
  });

  it("deletes old invites by itself: at the start, and when someone sends an invite", async () => {
    const sara = (await server.member("Sara")).browser;
    await siteInvite("old@example.com", sara);
    expect((await rows()).site).toEqual([
      "old@example.com",
      "sara@example.com",
    ]);
    server.advance(40 * DAY);
    // Nobody reads a list. A member sends an invite: the old ones go.
    ali = await server.admin();
    await siteInvite("new@example.com");
    expect((await rows()).site).toEqual(["new@example.com"]);

    // A server that starts deletes them too, before anyone calls. (The
    // clock of a new test server starts at today, so the invite is
    // made old here.)
    const longAgo = Date.now() - 60 * DAY;
    await server.db
      .updateTable("invites")
      .set({ created_at: longAgo, expires_at: longAgo + 7 * DAY })
      .execute();
    expect((await rows()).site).toEqual(["new@example.com"]);
    await server.stop();
    server = await startTestServer({ database: server.database });
    expect((await rows()).site).toEqual([]);
  });
});
