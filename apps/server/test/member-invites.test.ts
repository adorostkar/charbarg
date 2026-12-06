import {
  API,
  type CreateTableRequest,
  type InvitedMessage,
  MEMBER_INVITE_AGAIN_SECONDS,
  MEMBER_INVITES_PER_CALL,
  type TablePerson,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { LobbySocket, TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const table = (
  changes: Partial<CreateTableRequest> = {},
): CreateTableRequest => ({
  game: "hokm",
  variant: null,
  name: "Friday night",
  visibility: "private",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
  ...changes,
});
const env = { BOT_DELAY_MS: "0", SEAT_GRACE_SECONDS: "600" };
const AGAIN_MS = MEMBER_INVITE_AGAIN_SECONDS * 1000;

/**
 * In the invite sheet of a table a member chooses other members from a
 * list. A chosen member who is on the site is told at once. One who is
 * not gets an email.
 */
describe("members are invited to a table from a list", () => {
  let server: TestServer;
  let sockets: (LobbySocket | TableSocket)[];
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let mina: Client;
  /** The id of each person. */
  let id: Record<"Ali" | "Sara" | "Omid" | "Mina", string>;

  const start = async (database?: TestServer["database"]) => {
    server = await startTestServer({
      env,
      listen: true,
      ...(database ? { database } : {}),
    });
    sockets = [];
  };
  beforeEach(async () => {
    await start();
    ali = await server.admin();
    const made = {
      Sara: await server.member("Sara"),
      Omid: await server.member("Omid"),
      Mina: await server.member("Mina"),
    };
    sara = made.Sara.browser;
    omid = made.Omid.browser;
    mina = made.Mina.browser;
    id = {
      Ali: (await ali.ok(API.getSession)).user!.id,
      Sara: made.Sara.user.id,
      Omid: made.Omid.user.id,
      Mina: made.Mina.user.id,
    };
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  /** Open the lobby of a person, and wait until the server knows it. */
  const openLobby = async (browser: Client) => {
    const lobby = new LobbySocket(server.address!, browser);
    sockets.push(lobby);
    await lobby.waitFor(() => true);
    return lobby;
  };
  /** The same for a table. */
  const openTable = async (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    await socket.waitFor((m) => m.type === "table");
    return socket;
  };
  const isNote = (m: { type: string }): m is InvitedMessage =>
    m.type === "invited";
  const open = async (host: Client, changes?: Partial<CreateTableRequest>) =>
    (await host.ok(API.createTable, table(changes))).table.id;
  const people = async (browser: Client, tableId: string) =>
    (await browser.ok(API.listTablePeople, undefined, { tableId })).people;
  const invite = (browser: Client, tableId: string, userIds: string[]) =>
    browser.ok(API.inviteMembers, { userIds }, { tableId });
  /** A plain line of the list: a person nobody invited, who is nowhere. */
  const line = (
    name: keyof typeof id,
    changes: Partial<TablePerson> = {},
  ): TablePerson => ({
    user: { id: id[name], name },
    online: false,
    seated: false,
    busy: false,
    invitedAt: null,
    canInvite: true,
    ...changes,
  });
  /** A guest of a table, who came in from a link. */
  const guestOf = async (host: Client, tableId: string) => {
    await host.ok(
      API.inviteToTable,
      { email: "reza@example.com" },
      { tableId },
    );
    const guest = server.client();
    const { user } = await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("reza@example.com")),
      name: "Reza",
      locale: "en",
    });
    return { guest, guestId: user.id };
  };
  const mailsTo = (email: string) =>
    server.mailer.outbox.filter((mail) => mail.to === email);

  it("lists every member and the admin by name, with who is on the site now, and never an address", async () => {
    const tableId = await open(ali, { visibility: "open" });
    await guestOf(ali, tableId);
    const saraLobby = await openLobby(sara);

    // The host reads the list: Sara first, she has the site open. Then
    // the others by name. Not the host himself, and not the guest.
    const list = await people(ali, tableId);
    expect(list).toEqual([
      line("Sara", { online: true }),
      line("Mina"),
      line("Omid"),
    ]);
    // Names and ids, and nothing else of a person.
    expect(JSON.stringify(list)).not.toContain("@");

    // Sara sits down at the table: she may read the list too. It has
    // the admin, and not herself.
    await sara.ok(API.sitDown, {}, { tableId });
    expect(await people(sara, tableId)).toEqual([
      line("Ali", { seated: true, canInvite: false }),
      line("Mina"),
      line("Omid"),
    ]);
    // Omid opens a table of his own, and sits at it.
    const other = await open(omid, { name: "Other table" });
    await openTable(other, omid);
    expect(await people(ali, tableId)).toEqual([
      line("Omid", { online: true, busy: true }),
      // A person at the table cannot be invited to it.
      line("Sara", { online: true, seated: true, canInvite: false }),
      line("Mina"),
    ]);

    // Sara closes the site: she is not on it any more.
    await saraLobby.close();
    await expect
      .poll(async () => (await people(ali, tableId)).map((one) => one.online), {
        timeout: 20_000,
      })
      .toEqual([true, false, false]);
  });

  it("gives the list only to people who may invite at the table", async () => {
    const tableId = await open(ali, { visibility: "open" });
    const { guest, guestId } = await guestOf(ali, tableId);
    await guest.ok(API.sitDown, {}, { tableId });
    const refused = { status: 403, code: "forbidden" };

    // A guest, also one who sits at the table.
    expect(
      await guest.fail(API.listTablePeople, undefined, { tableId }),
    ).toEqual(refused);
    expect(
      await guest.fail(API.inviteMembers, { userIds: [id.Mina] }, { tableId }),
    ).toEqual(refused);
    // A member who does not sit at the table.
    expect(
      await omid.fail(API.listTablePeople, undefined, { tableId }),
    ).toEqual(refused);
    expect(
      await omid.fail(API.inviteMembers, { userIds: [id.Mina] }, { tableId }),
    ).toEqual(refused);
    // Nobody who is not logged in.
    expect(
      (await server.client().fail(API.listTablePeople, undefined, { tableId }))
        .code,
    ).toBe("unauthorized");
    // A table for invited people only does not exist for the others.
    const hidden = await open(sara);
    const none = { status: 404, code: "not_found" };
    expect(
      await omid.fail(API.listTablePeople, undefined, { tableId: hidden }),
    ).toEqual(none);
    expect(
      await omid.fail(
        API.inviteMembers,
        { userIds: [id.Mina] },
        { tableId: hidden },
      ),
    ).toEqual(none);

    // A member who sits at the table may. A guest cannot be chosen.
    await omid.ok(API.sitDown, {}, { tableId });
    expect((await people(omid, tableId)).map((one) => one.user.name)).toEqual([
      "Ali",
      "Mina",
      "Sara",
    ]);
    expect(
      await omid.fail(API.inviteMembers, { userIds: [guestId] }, { tableId }),
    ).toEqual(none);
    expect(mailsTo("mina@example.com")).toHaveLength(1);
  });

  it("tells a member who is on the site at once, in the lobby and at another table, with no mail", async () => {
    const tableId = await open(ali);
    // Sara has the lobby open. Omid sits at a table of his own.
    const saraLobby = await openLobby(sara);
    const other = await open(omid, { name: "Other table" });
    const omidTable = await openTable(other, omid);
    const mails = server.mailer.outbox.length;

    const answer = await invite(ali, tableId, [id.Sara, id.Omid]);
    expect(answer.results).toEqual([
      { user: { id: id.Sara, name: "Sara" }, outcome: "told" },
      { user: { id: id.Omid, name: "Omid" }, outcome: "told" },
    ]);
    // The list comes back as it is now: both are invited.
    const at = answer.people[0]!.invitedAt!;
    expect(answer.people).toEqual([
      line("Omid", {
        online: true,
        busy: true,
        invitedAt: at,
        canInvite: false,
      }),
      line("Sara", { online: true, invitedAt: at, canInvite: false }),
      line("Mina"),
    ]);

    // Sara gets the note in her lobby: the table, and who invites.
    const by = { id: id.Ali, name: "Ali" };
    await saraLobby.waitFor(() => saraLobby.notes.length > 0);
    expect(saraLobby.notes).toHaveLength(1);
    const [note] = saraLobby.notes;
    expect(note).toMatchObject({ type: "invited", by, at });
    expect(note!.table).toMatchObject({
      id: tableId,
      name: "Friday night",
      visibility: "private",
      you: { seat: null, canSit: true, invited: { by, at } },
    });
    // And the table stands in her list from now on, as "you are invited".
    const listed = await saraLobby.waitFor((m) => m.tables.length === 1);
    expect(listed.tables[0]).toMatchObject({
      id: tableId,
      you: { invited: { by, at } },
    });

    // Omid gets the same note at the table he sits at. He must leave
    // that table before he can sit down at the other.
    const told = await omidTable.waitFor(isNote);
    expect(told).toMatchObject({ by, at, table: { id: tableId } });
    expect(told.table.you).toMatchObject({
      canSit: false,
      invited: { by, at },
    });

    // Nobody got a mail, and no note holds an address.
    await server.idle();
    expect(server.mailer.outbox).toHaveLength(mails);
    expect(saraLobby.raw.join("") + omidTable.raw.join("")).not.toContain("@");

    // The person who invited has a new name: the invite shows it.
    await ali.ok(API.updateMe, { name: "Alireza" });
    const renamed = await saraLobby.waitFor(
      (m) => m.tables[0]?.you.invited?.by.name === "Alireza",
    );
    expect(renamed.tables[0]!.you.invited).toEqual({
      by: { ...by, name: "Alireza" },
      at,
    });
    // A note is sent once. It does not come again with a change.
    expect(saraLobby.notes).toHaveLength(1);
  });

  it("sends a member who is not on the site the mail of a table invite, in their language", async () => {
    await mina.ok(API.updateMe, { locale: "fa" });
    const tableId = await open(ali);
    const before = mailsTo("mina@example.com").length;

    const { results } = await invite(ali, tableId, [id.Mina]);
    expect(results).toEqual([
      { user: { id: id.Mina, name: "Mina" }, outcome: "mailed" },
    ]);
    const mails = mailsTo("mina@example.com").slice(before);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe("Ali شما را به میز حکم دعوت کرده است");
    expect(mails[0]!.text).toContain("«Friday night»");
    expect(mails[0]!.text).toContain(
      `https://cards.example.com/tables/${tableId}`,
    );
    // When she opens the site, the table is in her list, as an invite.
    const listed = (await mina.ok(API.listTables)).tables;
    expect(listed.map((one) => one.id)).toEqual([tableId]);
    expect(listed[0]!.you.invited!.by).toEqual({ id: id.Ali, name: "Ali" });

    // A mail that cannot be sent: the answer says so, and the invite
    // stands. Omid sees it when he opens the site.
    const send = server.mailer.send.bind(server.mailer);
    server.mailer.send = async () => {
      throw new Error("mail server is down");
    };
    const failed = await invite(ali, tableId, [id.Omid]);
    server.mailer.send = send;
    expect(failed.results[0]!.outcome).toBe("mail_failed");
    expect(
      (await omid.ok(API.getTable, undefined, { tableId })).table.you.invited,
    ).not.toBeNull();
  });

  it("lets an invited member sit down at a table for invited people only, and the invite ends there", async () => {
    const tableId = await open(ali);
    const none = { status: 404, code: "not_found" };
    expect(await sara.fail(API.getTable, undefined, { tableId })).toEqual(none);
    expect(await sara.fail(API.sitDown, {}, { tableId })).toEqual(none);

    const { people: list } = await invite(ali, tableId, [id.Sara, id.Mina]);
    const at = list.find((one) => one.user.id === id.Sara)!.invitedAt!;
    const invited = { by: { id: id.Ali, name: "Ali" }, at };
    const seen = (browser: Client) =>
      browser.ok(API.getTable, undefined, { tableId });
    expect((await seen(sara)).table.you).toMatchObject({
      canSit: true,
      invited,
    });

    // She sits down: that is her answer. The invite is over.
    expect(
      (await sara.ok(API.sitDown, {}, { tableId })).table.you,
    ).toMatchObject({
      seat: 1,
      invited: null,
    });
    // She gets up again. She still sees the table, as after an invite
    // by email, and it is not an invite any more.
    await sara.ok(API.leaveTable, undefined, { tableId });
    expect((await seen(sara)).table.you).toMatchObject({
      seat: null,
      invited: null,
    });
    // So she can be invited again at once.
    expect(await people(ali, tableId)).toEqual([
      line("Mina", { invitedAt: at, canInvite: false }),
      line("Omid"),
      line("Sara"),
    ]);
    // Omid was not invited: the table is still not there for him.
    expect(await omid.fail(API.getTable, undefined, { tableId })).toEqual(none);

    // The server starts again. Mina is still invited, by the same
    // person at the same time. Sara is not invited again.
    await server.stop();
    await start(server.database);
    const again = (browser: Client) => {
      const next = server.client();
      next.cookie = browser.cookie;
      return next;
    };
    expect((await seen(again(mina))).table.you.invited).toEqual(invited);
    expect((await seen(again(sara))).table.you).toMatchObject({
      seat: null,
      invited: null,
    });
    expect(
      await again(omid).fail(API.getTable, undefined, { tableId }),
    ).toEqual(none);
    expect(await people(again(ali), tableId)).toEqual([
      line("Mina", { invitedAt: at, canInvite: false }),
      line("Omid"),
      line("Sara"),
    ]);
  });

  it("does not send again to a person who was just invited, or who sits at the table", async () => {
    const tableId = await open(ali, { visibility: "open" });
    await omid.ok(API.sitDown, {}, { tableId });
    const before = mailsTo("sara@example.com").length;
    const sent = () => mailsTo("sara@example.com").length - before;
    const outcomes = async (browser: Client, userIds: string[]) =>
      (await invite(browser, tableId, userIds)).results.map(
        (result) => result.outcome,
      );

    expect(await outcomes(ali, [id.Sara])).toEqual(["mailed"]);
    expect(sent()).toBe(1);
    // Again, by the same person and by another one at the table.
    expect(await outcomes(ali, [id.Sara])).toEqual(["recent"]);
    expect(await outcomes(omid, [id.Sara])).toEqual(["recent"]);
    server.advance(AGAIN_MS - 1000);
    expect(await outcomes(omid, [id.Sara])).toEqual(["recent"]);
    expect(sent()).toBe(1);
    // A person on the site gets no second note either.
    const saraLobby = await openLobby(sara);
    expect(await outcomes(ali, [id.Sara])).toEqual(["recent"]);
    await saraLobby.close();
    await expect
      .poll(
        async () =>
          (await people(ali, tableId)).find((one) => one.user.id === id.Sara)!
            .online,
        { timeout: 20_000 },
      )
      .toBe(false);
    expect(saraLobby.notes).toEqual([]);

    // Ten minutes after the invite she can be invited again. The
    // newest invite is the one the table shows.
    server.advance(1000);
    expect(
      (await people(ali, tableId)).find((one) => one.user.id === id.Sara),
    ).toMatchObject({ canInvite: true });
    expect(await outcomes(omid, [id.Sara])).toEqual(["mailed"]);
    expect(sent()).toBe(2);
    expect(
      (await sara.ok(API.getTable, undefined, { tableId })).table.you.invited!
        .by,
    ).toEqual({ id: id.Omid, name: "Omid" });

    // She sits down. A person at the table is not invited to it. The
    // answer has one line for each person, in the order asked, and a
    // person who is named twice is in it once.
    await sara.ok(API.sitDown, {}, { tableId });
    const mixed = await invite(ali, tableId, [id.Sara, id.Mina, id.Sara]);
    expect(mixed.results).toEqual([
      { user: { id: id.Sara, name: "Sara" }, outcome: "seated" },
      { user: { id: id.Mina, name: "Mina" }, outcome: "mailed" },
    ]);
    expect(sent()).toBe(2);
  });

  it("ends the invite of a person who takes their seat back from a bot", async () => {
    const tableId = await open(ali, { visibility: "open" });
    await sara.ok(API.sitDown, {}, { tableId });
    await ali.ok(API.startGame, undefined, { tableId });
    // Sara leaves in the match: a bot plays for her. She is not at the
    // table now, so she can be invited back.
    await sara.ok(API.leaveTable, undefined, { tableId });
    expect((await invite(ali, tableId, [id.Sara])).results[0]!.outcome).toBe(
      "mailed",
    );
    const seen = async () =>
      (await sara.ok(API.getTable, undefined, { tableId })).table.you;
    expect(await seen()).toMatchObject({
      seat: null,
      invited: { by: { id: id.Ali, name: "Ali" } },
    });
    // She takes her seat back. That answers the invite.
    await sara.ok(API.sitDown, {}, { tableId });
    expect(await seen()).toMatchObject({ seat: 1, invited: null });
    const rows = await server.db
      .selectFrom("table_invites")
      .select("used_at")
      .where("table_id", "=", tableId)
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.used_at).not.toBeNull();
  });

  it("refuses a call that names someone who is not a member, and sends nothing", async () => {
    const tableId = await open(ali);
    const { guestId } = await guestOf(ali, tableId);
    const before = server.mailer.outbox.length;
    const none = { status: 404, code: "not_found" };
    const call = (userIds: string[]) =>
      ali.fail(API.inviteMembers, { userIds }, { tableId });

    // A guest, the person who invites, and nobody at all: each with a
    // member who could be invited.
    expect(await call([id.Mina, guestId])).toEqual(none);
    expect(await call([id.Mina, id.Ali])).toEqual(none);
    expect(await call([id.Mina, "nobody"])).toEqual(none);
    // Nobody, and too many.
    const bad = { status: 400, code: "bad_request" };
    expect(await call([])).toEqual(bad);
    expect(
      await call(
        Array.from(
          { length: MEMBER_INVITES_PER_CALL + 1 },
          (_, n) => `id-${n}`,
        ),
      ),
    ).toEqual(bad);

    // Mina was in three of the calls. She got nothing: no mail, and the
    // table is still not there for her.
    await server.idle();
    expect(server.mailer.outbox).toHaveLength(before);
    expect(await mina.fail(API.getTable, undefined, { tableId })).toEqual(none);
    expect(
      (await people(ali, tableId)).every((one) => one.invitedAt === null),
    ).toBe(true);
  });

  it("counts every chosen member against the invites one person may send in an hour", async () => {
    // Sara invites. She has sent no invite yet: 30 in an hour.
    const friends: string[] = [];
    for (let n = 0; n < 8; n += 1) {
      friends.push((await server.member(`Friend${n}`)).user.id);
    }
    const all = [id.Omid, id.Mina, ...friends];
    expect(all).toHaveLength(10);
    // Three tables, one after the other: 10, 10 and 9 invites.
    for (const count of [10, 10, 9]) {
      const tableId = await open(sara);
      const { results } = await invite(sara, tableId, all.slice(0, count));
      expect(results.map((result) => result.outcome)).toEqual(
        Array.from({ length: count }, () => "mailed"),
      );
      await sara.ok(API.leaveTable, undefined, { tableId });
    }

    // One invite is left. Two are refused as a whole: nothing is sent,
    // nothing is counted.
    const tableId = await open(sara);
    const before = server.mailer.outbox.length;
    const limited = { status: 429, code: "rate_limited" };
    expect(
      await sara.fail(
        API.inviteMembers,
        { userIds: [id.Omid, id.Mina] },
        { tableId },
      ),
    ).toEqual(limited);
    await server.idle();
    expect(server.mailer.outbox).toHaveLength(before);
    expect((await omid.fail(API.getTable, undefined, { tableId })).code).toBe(
      "not_found",
    );
    // The one that is left goes out. Then no more, by mail either.
    expect((await invite(sara, tableId, [id.Omid])).results[0]!.outcome).toBe(
      "mailed",
    );
    expect(
      await sara.fail(API.inviteMembers, { userIds: [id.Mina] }, { tableId }),
    ).toEqual(limited);
    expect(
      await sara.fail(
        API.inviteToTable,
        { email: "new@example.com" },
        { tableId },
      ),
    ).toEqual(limited);
    // A person who cannot be invited now costs nothing.
    expect((await invite(sara, tableId, [id.Omid])).results[0]!.outcome).toBe(
      "recent",
    );

    // An hour later she can invite again.
    server.advance(60 * 60 * 1000);
    expect((await invite(sara, tableId, [id.Mina])).results[0]!.outcome).toBe(
      "mailed",
    );
  }, 60_000);

  it("shows an invite by email of a member in the same way", async () => {
    const tableId = await open(ali);
    const saraLobby = await openLobby(sara);
    const before = mailsTo("sara@example.com").length;

    await ali.ok(API.inviteToTable, { email: "sara@example.com" }, { tableId });
    // The mail goes out as before, also to a person on the site.
    expect(mailsTo("sara@example.com")).toHaveLength(before + 1);
    // And she gets the note, and the table as "you are invited".
    await saraLobby.waitFor(() => saraLobby.notes.length > 0);
    const [note] = saraLobby.notes;
    const by = { id: id.Ali, name: "Ali" };
    expect(note).toMatchObject({ by, table: { id: tableId } });
    expect(note!.table.you.invited).toEqual({ by, at: note!.at });
    expect(await people(ali, tableId)).toContainEqual(
      line("Sara", { online: true, invitedAt: note!.at, canInvite: false }),
    );
  });
});
