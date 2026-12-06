import { API, type CreateTableRequest } from "@charbarg/protocol";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/database.ts";
import { migrate } from "../src/db/migrations.ts";
import type { Db } from "../src/db/schema.ts";
import { createTestDatabase } from "./helpers/database.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const DAY = 24 * 60 * 60 * 1000;

describe("the invites of each member", () => {
  let server: TestServer;
  let admin: Client;
  let sara: Client;
  let saraId: string;
  let omid: Client;
  let omidId: string;

  beforeEach(async () => {
    server = await startTestServer();
    admin = await server.admin();
    // The number of the site, for everyone who has none of their own.
    await admin.ok(API.updateAdminSettings, { inviteLimit: 3 });
    ({
      browser: sara,
      user: { id: saraId },
    } = await server.member("Sara"));
    ({
      browser: omid,
      user: { id: omidId },
    } = await server.member("Omid"));
  });
  afterEach(() => server.close());

  let count = 0;
  /** Send one invite to the site. The answer is the status of the call. */
  const invite = async (who: Client) => {
    count += 1;
    const reply = await who.raw(API.createInvite, {
      email: `friend${count}@example.com`,
    });
    await server.idle();
    return reply.statusCode === 200
      ? "sent"
      : (reply.json().error.code as string);
  };
  /** Send invites until one is refused. Returns how many were sent. */
  const inviteAll = async (who: Client) => {
    for (let sent = 0; sent < 20; sent++) {
      if ((await invite(who)) !== "sent") return sent;
    }
    throw new Error("no limit");
  };
  const setLimit = (userId: string, inviteLimit: number | null) =>
    admin.ok(API.updateMember, { inviteLimit }, { userId });
  const mine = async (who: Client) => (await who.ok(API.listInvites)).allowance;
  const inList = async (userId: string) =>
    (await admin.ok(API.listMembers)).members.find((m) => m.id === userId)!;

  it("gives a member the number of the site while they have none of their own", async () => {
    expect(await mine(sara)).toEqual({
      limit: 3,
      own: null,
      used: 0,
      left: 3,
      renewedAt: null,
    });
    expect((await inList(saraId)).allowance).toEqual(await mine(sara));
    expect(await inviteAll(sara)).toBe(3);
    expect(await mine(sara)).toEqual({
      limit: 3,
      own: null,
      used: 3,
      left: 0,
      renewedAt: null,
    });
    // The fields from before say the same.
    expect(await sara.ok(API.listInvites)).toMatchObject({ limit: 3, used: 3 });
    expect(await inList(saraId)).toMatchObject({
      invitesUsed: 3,
      allowance: { limit: 3, own: null, used: 3, left: 0, renewedAt: null },
    });
  });

  it("lets the number of a member beat the number of the site, up and down", async () => {
    // The answer of the call is the member as the list shows them.
    const { member } = await setLimit(saraId, 5);
    expect(member).toEqual(await inList(saraId));
    expect(member.allowance).toEqual({
      limit: 5,
      own: 5,
      used: 0,
      left: 5,
      renewedAt: null,
    });
    await setLimit(omidId, 1);
    // It holds at once, also for a login that was open before.
    expect(await mine(sara)).toEqual({
      limit: 5,
      own: 5,
      used: 0,
      left: 5,
      renewedAt: null,
    });
    expect(await mine(omid)).toEqual({
      limit: 1,
      own: 1,
      used: 0,
      left: 1,
      renewedAt: null,
    });
    expect(await inviteAll(sara)).toBe(5);
    expect(await inviteAll(omid)).toBe(1);
    expect(await invite(omid)).toBe("invite_limit_reached");
    // The number of the site did not change.
    expect((await admin.ok(API.getAdminSettings)).inviteLimit).toBe(3);
  });

  it("uses the number of the site again when the own number is taken away", async () => {
    await setLimit(saraId, 1);
    expect(await inviteAll(sara)).toBe(1);
    const { member } = await setLimit(saraId, null);
    expect(member.allowance).toEqual({
      limit: 3,
      own: null,
      used: 1,
      left: 2,
      renewedAt: null,
    });
    expect(await inviteAll(sara)).toBe(2);
    // Taking away what is not there does no harm.
    expect((await setLimit(omidId, null)).member.allowance.own).toBeNull();
  });

  it("refuses every invite of a member whose number is 0, and only theirs", async () => {
    await setLimit(saraId, 0);
    expect(await mine(sara)).toEqual({
      limit: 0,
      own: 0,
      used: 0,
      left: 0,
      renewedAt: null,
    });
    expect(await invite(sara)).toBe("invite_limit_reached");
    expect(await invite(omid)).toBe("sent");
    // Guest invites to a table have no number: she can still send one.
    const table: CreateTableRequest = {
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
    const tableId = (await sara.ok(API.createTable, table)).table.id;
    await sara.ok(
      API.inviteToTable,
      { email: "guest@example.com" },
      { tableId },
    );
    expect(await sara.ok(API.listInvites)).toMatchObject({
      counts: { site: 0, guest: 1 },
      allowance: { used: 0, left: 0, renewedAt: null },
    });
  });

  it("takes nothing back when the number goes below what the member used", async () => {
    expect(await invite(sara)).toBe("sent");
    const token = linkToken(server.mailer.last(`friend${count}@example.com`));
    expect(await invite(sara)).toBe("sent");
    expect(await invite(sara)).toBe("sent");
    await server.client().ok(API.signUp, {
      token,
      name: "Mina",
      password: "Mina password",
      locale: "en",
    });
    const before = (await sara.ok(API.listInvites)).invites;
    expect(before.map((one) => one.status).sort()).toEqual([
      "joined",
      "waiting",
      "waiting",
    ]);

    const { member } = await setLimit(saraId, 1);
    // Used is more than the number. Nothing is left, and never less.
    expect(member.allowance).toEqual({
      limit: 1,
      own: 1,
      used: 3,
      left: 0,
      renewedAt: null,
    });
    expect(await invite(sara)).toBe("invite_limit_reached");
    // Her invites wait as before, their links work, and Mina is a member.
    expect((await sara.ok(API.listInvites)).invites).toEqual(before);
    const waiting = linkToken(
      server.mailer.last(`friend${count - 1}@example.com`),
    );
    await server.client().ok(API.checkInvite, { token: waiting });
    expect((await inList(saraId)).allowance.used).toBe(3);
    expect(
      (await admin.ok(API.listMembers)).members.map((m) => m.name),
    ).toContain("Mina");
    // With a larger number she can send again.
    await setLimit(saraId, 4);
    expect(await mine(sara)).toEqual({
      limit: 4,
      own: 4,
      used: 3,
      left: 1,
      renewedAt: null,
    });
    expect(await inviteAll(sara)).toBe(1);
  });

  it("moves only the people with no number of their own when the number of the site changes", async () => {
    await setLimit(saraId, 4);
    await admin.ok(API.updateAdminSettings, { inviteLimit: 1 });
    expect(await mine(sara)).toEqual({
      limit: 4,
      own: 4,
      used: 0,
      left: 4,
      renewedAt: null,
    });
    expect(await mine(omid)).toEqual({
      limit: 1,
      own: null,
      used: 0,
      left: 1,
      renewedAt: null,
    });
    expect(await inviteAll(sara)).toBe(4);
    expect(await inviteAll(omid)).toBe(1);
    await admin.ok(API.updateAdminSettings, { inviteLimit: 6 });
    expect((await inList(saraId)).allowance).toMatchObject({
      limit: 4,
      left: 0,
    });
    expect((await inList(omidId)).allowance).toMatchObject({
      limit: 6,
      left: 5,
    });
    // A number that is the same as the one of the site is still her own.
    await setLimit(saraId, 6);
    await admin.ok(API.updateAdminSettings, { inviteLimit: 0 });
    expect((await inList(saraId)).allowance).toMatchObject({
      limit: 6,
      own: 6,
    });
    expect((await inList(omidId)).allowance).toMatchObject({
      limit: 0,
      left: 0,
    });
  });

  it("keeps the admin without a limit, and gives the admin no number", async () => {
    await admin.ok(API.updateAdminSettings, { inviteLimit: 0 });
    for (let n = 0; n < 4; n++) expect(await invite(admin)).toBe("sent");
    // Sara and Omid joined from invites of the admin, and four wait.
    const none = {
      limit: null,
      own: null,
      used: 6,
      left: null,
      renewedAt: null,
    };
    expect(await mine(admin)).toEqual(none);
    const { members } = await admin.ok(API.listMembers);
    expect(members[0]).toMatchObject({ role: "admin", allowance: none });
    expect(
      await admin.fail(
        API.updateMember,
        { inviteLimit: 3 },
        { userId: members[0]!.id },
      ),
    ).toEqual({ status: 400, code: "bad_request" });
    expect(await mine(admin)).toEqual(none);
  });

  it("lets only the admin set a number, for a member only, from 0 to 1000", async () => {
    const body = { inviteLimit: 9 };
    // Not a member for another member or for themselves, not a guest,
    // not a person who is not logged in.
    for (const userId of [omidId, saraId]) {
      expect(await sara.fail(API.updateMember, body, { userId })).toEqual({
        status: 403,
        code: "forbidden",
      });
    }
    expect(
      await server.client().fail(API.updateMember, body, { userId: saraId }),
    ).toEqual({ status: 401, code: "unauthorized" });
    const tableId = (
      await admin.ok(API.createTable, {
        game: "hokm",
        variant: null,
        name: "Friday night",
        visibility: "private",
        botsAllowed: true,
        voice: false,
        turnSeconds: null,
        stake: 0,
        options: {},
      })
    ).table.id;
    await admin.ok(
      API.inviteToTable,
      { email: "guest@example.com" },
      { tableId },
    );
    await server.idle();
    const guest = server.client();
    const { user } = await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("guest@example.com")),
      name: "Dara",
      locale: "en",
    });
    expect(
      (await guest.fail(API.updateMember, body, { userId: saraId })).code,
    ).toBe("forbidden");
    // A guest and an id that nobody has are no members. The row of
    // the guest is not touched.
    for (const userId of [user.id, "no-such-person"]) {
      expect(await admin.fail(API.updateMember, body, { userId })).toEqual({
        status: 404,
        code: "not_found",
      });
    }
    expect(
      await server.db
        .selectFrom("users")
        .select("invite_limit")
        .where("id", "=", user.id)
        .executeTakeFirstOrThrow(),
    ).toEqual({ invite_limit: null });
    for (const inviteLimit of [-1, 1001, 1.5, "3", undefined, true]) {
      expect(
        await admin.fail(API.updateMember, { inviteLimit }, { userId: saraId }),
        String(inviteLimit),
      ).toEqual({ status: 400, code: "bad_request" });
    }
    // Nothing of all this changed a number.
    expect(await mine(sara)).toEqual({
      limit: 3,
      own: null,
      used: 0,
      left: 3,
      renewedAt: null,
    });
    expect((await setLimit(saraId, 1000)).member.allowance.limit).toBe(1000);
    expect((await setLimit(saraId, 0)).member.allowance.limit).toBe(0);
  });

  it("writes to the log who changed which number, with no name and no address", async () => {
    const said: string[] = [];
    server.ctx.log.info = (message) => said.push(message);
    await setLimit(saraId, 7);
    await setLimit(saraId, null);
    const adminId = (await admin.ok(API.getSession)).user!.id;
    expect(said).toEqual([
      `Admin ${adminId} set the number of invites of member ${saraId} to 7 (it was null).`,
      `Admin ${adminId} took the own number of invites of member ${saraId} away (it was 7). The number of the site holds.`,
    ]);
    expect(said.join()).not.toMatch(/Sara|example\.com/);
  });

  it("does not count an invite that ran out or was taken back, as before", async () => {
    await setLimit(saraId, 2);
    expect(await inviteAll(sara)).toBe(2);
    const [newest] = (await sara.ok(API.listInvites)).invites;
    await sara.ok(API.revokeInvite, undefined, { inviteId: newest!.id });
    expect(await mine(sara)).toEqual({
      limit: 2,
      own: 2,
      used: 1,
      left: 1,
      renewedAt: null,
    });
    server.advance(8 * DAY);
    const later = server.client();
    await later.ok(API.login, {
      email: "sara@example.com",
      password: "Sara password",
    });
    expect(await mine(later)).toEqual({
      limit: 2,
      own: 2,
      used: 0,
      left: 2,
      renewedAt: null,
    });
  });
});

describe("the admin renews the invites of a member", () => {
  let server: TestServer;
  let admin: Client;
  let sara: Client;
  let saraId: string;

  beforeEach(async () => {
    server = await startTestServer();
    admin = await server.admin();
    await admin.ok(API.updateAdminSettings, { inviteLimit: 3 });
    ({
      browser: sara,
      user: { id: saraId },
    } = await server.member("Sara"));
  });
  afterEach(() => server.close());

  /** Send one invite to the site from Sara. Returns the link in the mail. */
  const invite = async (email: string) => {
    await sara.ok(API.createInvite, { email });
    await server.idle();
    // The list is by time: no two invites in the same millisecond.
    server.advance(1000);
    return linkToken(server.mailer.last(email));
  };
  const signUp = (token: string, name: string) =>
    server.client().ok(API.signUp, {
      token,
      name,
      password: `${name} password`,
      locale: "en",
    });
  const renew = (userId = saraId) =>
    admin.ok(API.renewMemberInvites, undefined, { userId });
  const mine = async (who: Client = sara) =>
    (await who.ok(API.listInvites)).allowance;
  const sent = async () =>
    (await sara.ok(API.listInvites)).invites.map(
      (one) => `${one.email} ${one.status}`,
    );
  const memberNames = async () =>
    (await admin.ok(API.listMembers)).members.map((member) => member.name);

  it("starts the count again from zero, and takes nothing else away", async () => {
    // Sara uses her three invites. One person joins, two wait.
    await signUp(await invite("mina@example.com"), "Mina");
    const waits = await invite("dara@example.com");
    await invite("roya@example.com");
    const before = await sent();
    expect(before).toEqual([
      "roya@example.com waiting",
      "dara@example.com waiting",
      "mina@example.com joined",
    ]);
    expect(await mine()).toEqual({
      limit: 3,
      own: null,
      used: 3,
      left: 0,
      renewedAt: null,
    });
    expect(
      (await sara.fail(API.createInvite, { email: "x@example.com" })).code,
    ).toBe("invite_limit_reached");

    // The admin renews. The answer is the member as the list has them.
    const at = server.ctx.now();
    const { member } = await renew();
    expect(member.allowance).toEqual({
      limit: 3,
      own: null,
      used: 0,
      left: 3,
      renewedAt: expect.any(Number),
    });
    expect(member.allowance.renewedAt).toBeGreaterThanOrEqual(at);
    expect(member.allowance.renewedAt).toBeLessThanOrEqual(server.ctx.now());
    expect(member.invitesUsed).toBe(0);
    expect(
      (await admin.ok(API.listMembers)).members.find((m) => m.id === saraId),
    ).toEqual(member);
    // Sara reads the same, and the fields from before agree.
    expect(await sara.ok(API.listInvites)).toMatchObject({
      allowance: member.allowance,
      limit: 3,
      used: 0,
    });

    // The people she invited before stay members, and her old invites
    // stay in her list as they were.
    expect(await memberNames()).toEqual(["Ali", "Sara", "Mina"]);
    expect(await sent()).toEqual(before);
    // An old invite that waits still works. The person who joins from
    // it does not count: it was sent before the renew.
    await signUp(waits, "Dara");
    expect(await memberNames()).toEqual(["Ali", "Sara", "Mina", "Dara"]);
    expect((await mine()).used).toBe(0);

    // She has three again, and the three count.
    await signUp(await invite("new1@example.com"), "New One");
    await invite("new2@example.com");
    await invite("new3@example.com");
    expect(await mine()).toMatchObject({ limit: 3, used: 3, left: 0 });
    expect(
      (await sara.fail(API.createInvite, { email: "x@example.com" })).code,
    ).toBe("invite_limit_reached");
    expect(await sent()).toEqual([
      "new3@example.com waiting",
      "new2@example.com waiting",
      "new1@example.com joined",
      "roya@example.com waiting",
      "dara@example.com joined",
      "mina@example.com joined",
    ]);
    // The admin, who invited Sara, is not touched by her renew.
    expect(await mine(admin)).toEqual({
      limit: null,
      own: null,
      used: 1,
      left: null,
      renewedAt: null,
    });
  });

  it("leaves the number of the member as it is, and can be done again", async () => {
    await admin.ok(API.updateMember, { inviteLimit: 1 }, { userId: saraId });
    await invite("one@example.com");
    const first = (await renew()).member.allowance;
    expect(first).toMatchObject({ limit: 1, own: 1, used: 0, left: 1 });
    await invite("two@example.com");
    expect(await mine()).toMatchObject({ used: 1, left: 0 });
    server.advance(5000);
    const second = (await renew()).member.allowance;
    expect(second).toMatchObject({ limit: 1, own: 1, used: 0, left: 1 });
    expect(second.renewedAt).toBeGreaterThan(first.renewedAt!);
    // A renew with nothing used is no harm.
    expect((await renew()).member.allowance).toMatchObject({
      used: 0,
      left: 1,
    });
    // A member with the number 0 has none after a renew either.
    await admin.ok(API.updateMember, { inviteLimit: 0 }, { userId: saraId });
    expect((await renew()).member.allowance).toMatchObject({
      limit: 0,
      left: 0,
    });
  });

  it("still counts right when the old invites are deleted", async () => {
    await signUp(await invite("mina@example.com"), "Mina");
    await renew();
    await signUp(await invite("dara@example.com"), "Dara");
    // Forty days later the rows of both invites are gone. Mina joined
    // before the renew and Dara after it: that is kept with the member.
    server.advance(40 * DAY);
    const later = server.client();
    await later.ok(API.login, {
      email: "sara@example.com",
      password: "Sara password",
    });
    expect(await later.ok(API.listInvites)).toMatchObject({
      invites: [],
      allowance: { limit: 3, used: 1, left: 2 },
    });
    expect(
      await server.db
        .selectFrom("invites")
        .select("email")
        .where("invited_by", "=", saraId)
        .execute(),
    ).toEqual([]);
    const list = (await (await server.admin()).ok(API.listMembers)).members;
    expect(list.find((m) => m.id === saraId)!.allowance.used).toBe(1);
  });

  it("is for the admin only, and for a member only", async () => {
    const at = { userId: saraId };
    expect(await sara.fail(API.renewMemberInvites, undefined, at)).toEqual({
      status: 403,
      code: "forbidden",
    });
    expect(
      await server.client().fail(API.renewMemberInvites, undefined, at),
    ).toEqual({ status: 401, code: "unauthorized" });
    expect(
      await admin.fail(API.renewMemberInvites, undefined, {
        userId: "no-such-person",
      }),
    ).toEqual({ status: 404, code: "not_found" });
    // The admin has no limit, so there is nothing to renew.
    const adminId = (await admin.ok(API.getSession)).user!.id;
    expect(
      await admin.fail(API.renewMemberInvites, undefined, { userId: adminId }),
    ).toEqual({ status: 400, code: "bad_request" });
    expect(await mine()).toMatchObject({ renewedAt: null });
    expect(await mine(admin)).toMatchObject({ renewedAt: null });
  });

  it("writes to the log who renewed whose invites", async () => {
    await invite("one@example.com");
    await invite("two@example.com");
    const said: string[] = [];
    server.ctx.log.info = (message) => said.push(message);
    await renew();
    const adminId = (await admin.ok(API.getSession)).user!.id;
    expect(said).toEqual([
      `Admin ${adminId} renewed the invites of member ${saraId}: 2 used invites count no more.`,
    ]);
  });
});

describe("a database from before the members had numbers of their own", () => {
  it("gives every member the number of the site, and no number of their own", async () => {
    const database = await createTestDatabase();
    const old = openDatabase(database.url);
    // The site as it was: the steps up to the one before this one.
    await migrate(old as unknown as Db, "012_invite_asks");
    await sql`
      insert into users (id, email, name, password_hash, role, locale, created_at)
      values ('old-first', 'first@example.com', 'First', null, 'member', 'en', 1)
    `.execute(old);
    await sql`
      insert into users (id, email, name, password_hash, role, locale, invited_by, created_at)
      values ('old-second', 'second@example.com', 'Second', null, 'member', 'fa', 'old-first', 2)
    `.execute(old);

    // An invite that waits, from before.
    await sql`
      insert into invites (id, token_hash, email, invited_by, created_at, expires_at)
      values ('old-invite', 'hash', 'waits@example.com', 'old-first', ${Date.now()}, ${Date.now() + 7 * DAY})
    `.execute(old);
    await old.destroy();

    // The new server starts on it.
    const asBefore = {
      invite_limit: null,
      invite_round: 0,
      invites_renewed_at: null,
      invited_in_round: 0,
    };
    const server = await startTestServer({ database });
    try {
      const rows = await server.db
        .selectFrom("users")
        .select([
          "id",
          "invite_limit",
          "invite_round",
          "invites_renewed_at",
          "invited_in_round",
        ])
        .orderBy("created_at")
        .execute();
      expect(rows).toEqual([
        { id: "old-first", ...asBefore },
        { id: "old-second", ...asBefore },
      ]);
      const admin = await server.admin();
      await admin.ok(API.updateAdminSettings, { inviteLimit: 4 });
      const { members } = await admin.ok(API.listMembers);
      // The first one invited the second, and one of their invites
      // waits: two of four are used. No renew ever.
      expect(members.find((m) => m.id === "old-first")!.allowance).toEqual({
        limit: 4,
        own: null,
        used: 2,
        left: 2,
        renewedAt: null,
      });
      expect(members.find((m) => m.id === "old-second")).toMatchObject({
        name: "Second",
        invitedBy: { id: "old-first" },
        allowance: { limit: 4, own: null, used: 0, left: 4, renewedAt: null },
      });
      // The admin can give such a member a number, and renew, like for
      // any other.
      const at = { userId: "old-first" };
      expect(
        (await admin.ok(API.updateMember, { inviteLimit: 1 }, at)).member
          .allowance,
      ).toEqual({ limit: 1, own: 1, used: 2, left: 0, renewedAt: null });
      expect(
        (await admin.ok(API.renewMemberInvites, undefined, at)).member
          .allowance,
      ).toMatchObject({ limit: 1, own: 1, used: 0, left: 1 });
    } finally {
      await server.close();
    }
  });
});
