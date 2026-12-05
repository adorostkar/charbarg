import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { UserRow } from "../src/db/schema.ts";
import { testGames } from "./helpers/games.ts";
import { addEndedGame, addTable, teamWon } from "./helpers/records.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { LobbySocket, TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

// The games of a test server: "spades" is a match for three with bots,
// "twenty-one" a game of rounds with chips and a score sheet.
const match: CreateTableRequest = {
  game: "spades",
  variant: null,
  name: "Test table",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};
const env = {
  // Bots that never get to play, and seats that are never given up.
  BOT_DELAY_MS: "3600000",
  SEAT_GRACE_SECONDS: "600",
  NEXT_HAND_SECONDS: "600",
};

describe("a person changes their name", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: (TableSocket | LobbySocket)[];

  const start = async (database?: TestServer["database"]) => {
    server = await startTestServer({
      games: testGames(),
      env,
      listen: true,
      ...(database ? { database } : {}),
    });
  };
  beforeEach(async () => {
    await start();
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const atTable = async (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    await socket.waitFor((m) => m.type === "table");
    return socket;
  };
  const inLobby = async (browser: Client) => {
    const socket = new LobbySocket(server.address!, browser);
    sockets.push(socket);
    await socket.waitFor((m) => m.type === "tables");
    return socket;
  };
  const open = async (who: Client, changes: Partial<CreateTableRequest> = {}) =>
    (await who.ok(API.createTable, { ...match, ...changes })).table.id;
  const rename = (who: Client, name: string) => who.ok(API.updateMe, { name });
  type Message = TableSocket["messages"][number];
  /** The first table message of a socket that says this. */
  const told = (socket: TableSocket, fits: (text: string) => boolean) =>
    socket.waitFor((m) => m.type === "table" && fits(JSON.stringify(m.table)));
  const row = (email: string): Promise<UserRow> =>
    server.db
      .selectFrom("users")
      .selectAll()
      .where("email", "=", email)
      .executeTakeFirstOrThrow();

  it("shows the new name at once at the table and in the lobby: a seat, the host, a watcher", async () => {
    const tableId = await open(ali);
    await sara.ok(API.sitDown, {}, { tableId });
    const host = await atTable(tableId, ali);
    await atTable(tableId, sara);
    await atTable(tableId, omid);
    const lobby = await inLobby((await server.member("Mina")).browser);
    await host.waitFor(
      (m) => m.type === "table" && m.table.watchers.length === 1,
    );

    // A person who sits at the table.
    expect((await rename(sara, "Soraya")).user.name).toBe("Soraya");
    const seated = await told(host, (text) => text.includes("Soraya"));
    expect(seated).toMatchObject({
      table: {
        host: { name: "Ali" },
        seats: [
          { user: { name: "Ali" } },
          { user: { name: "Soraya" } },
          { kind: "empty" },
        ],
        watchers: [{ name: "Omid" }],
      },
    });
    // The host.
    await rename(ali, "Alireza");
    expect(await told(host, (text) => text.includes("Alireza"))).toMatchObject({
      table: {
        host: { name: "Alireza" },
        seats: [
          { user: { name: "Alireza" } },
          { user: { name: "Soraya" } },
          {},
        ],
      },
    });
    // A person who watches.
    await rename(omid, "Omidvar");
    expect(await told(host, (text) => text.includes("Omidvar"))).toMatchObject({
      table: { watchers: [{ name: "Omidvar" }] },
    });
    // The old names are nowhere: at the table, in the lobby, in a call.
    const now = (await sara.ok(API.getTable, undefined, { tableId })).table;
    const listed = await lobby.waitFor((m) =>
      JSON.stringify(m.tables).includes("Omidvar"),
    );
    for (const text of [JSON.stringify(now), JSON.stringify(listed.tables)]) {
      expect(text).not.toMatch(/"name":"(Ali|Sara|Omid)"/);
      expect(text).toContain('"name":"Alireza"');
      expect(text).toContain('"name":"Soraya"');
    }
  });

  it("puts the new name on the chat lines to come, and leaves the old lines as they were", async () => {
    const tableId = await open(ali);
    await sara.ok(API.sitDown, {}, { tableId });
    const host = await atTable(tableId, ali);
    const hers = await atTable(tableId, sara);
    hers.send({ type: "chat", text: "before" });
    await host.waitFor((m) => m.type === "chat");
    await rename(sara, "Soraya");
    // The socket that was open before the change says the new name.
    hers.send({ type: "chat", text: "after" });
    hers.send({ type: "reaction", reaction: "wow" });
    const chat = (m: Message) => (m.type === "chat" ? m.message : null);
    const after = await host.waitFor((m) => chat(m)?.text === "after");
    expect(chat(after)!.from.name).toBe("Soraya");
    expect(await host.waitFor((m) => m.type === "reaction")).toMatchObject({
      from: { name: "Soraya" },
    });
    // A person who comes later reads the lines as they were said.
    const late = new TableSocket(server.address!, tableId, omid);
    sockets.push(late);
    expect(await late.waitFor((m) => m.type === "chatHistory")).toMatchObject({
      messages: [
        { text: "before", from: { name: "Sara" } },
        { text: "after", from: { name: "Soraya" } },
      ],
    });
  });

  it("shows the new name in the game in play, for a bot that stands in, and after a restart", async () => {
    const tableId = await open(ali);
    await sara.ok(API.sitDown, {}, { tableId });
    const host = await atTable(tableId, ali);
    await ali.ok(API.startGame, undefined, { tableId });
    await host.waitFor((m) => m.type === "game");

    // The players of the game are told, with no step of the game.
    await rename(sara, "Soraya");
    const game = await host.waitFor(
      (m) => m.type === "game" && m.players[1]?.user?.name === "Soraya",
    );
    expect(game).toMatchObject({
      seq: 0,
      events: [],
      players: [{ user: { name: "Ali" } }, { user: { name: "Soraya" } }, {}],
    });

    // She leaves: a bot stands in for her. She takes another name.
    await sara.ok(API.leaveTable, undefined, { tableId });
    await told(host, (text) => text.includes('"standsInFor":{'));
    await rename(sara, "Sorayya");
    const stands = await told(host, (text) => text.includes("Sorayya"));
    expect(stands).toMatchObject({
      table: {
        seats: [{}, { kind: "bot", standsInFor: { name: "Sorayya" } }, {}],
      },
    });
    await host.waitFor(
      (m) => m.type === "game" && m.players[1]?.user?.name === "Sorayya",
    );

    // The server starts anew: the game and the table still say it.
    await Promise.all(sockets.map((socket) => socket.close()));
    sockets = [];
    await server.stop();
    await start(server.database);
    const again = server.client();
    again.cookie = ali.cookie;
    const back = await atTable(tableId, again);
    expect(back.last("table")!.table.seats[1]).toMatchObject({
      standsInFor: { name: "Sorayya" },
    });
    expect(
      (await back.waitFor((m) => m.type === "game")) as Message,
    ).toMatchObject({
      players: [{}, { user: { name: "Sorayya" }, left: true }, {}],
    });
  });

  it("changes the name on the score sheet: the people there, those who left, and the last hands", async () => {
    const tableId = await open(ali, { game: "twenty-one", botsAllowed: false });
    await sara.ok(API.sitDown, {}, { tableId });
    await omid.ok(API.sitDown, {}, { tableId });
    const host = await atTable(tableId, ali);
    await ali.ok(API.startGame, undefined, { tableId });
    // One round: everyone bets, then shows, the lowest seat first.
    const table = server.lobby.get(tableId)!;
    const ids = await Promise.all(
      ["admin", "sara", "omid"].map(
        async (name) => (await row(`${name}@example.com`)).id,
      ),
    );
    for (const type of ["bet", "show"] as const) {
      for (const id of ids) {
        const run = table.game!;
        await table.act(
          id,
          run.id,
          run.seq,
          type === "bet" ? { type, amount: 1 } : { type },
        );
      }
    }
    await host.waitFor(
      (m) => m.type === "table" && m.table.sheet!.hands.length === 1,
    );
    // Omid leaves: his line stays on the sheet. Then he and Sara take
    // other names.
    await omid.ok(API.leaveTable, undefined, { tableId });
    await rename(omid, "Omidvar");
    await rename(sara, "Soraya");
    const { sheet } = (await ali.ok(API.getTable, undefined, { tableId }))
      .table;
    expect(sheet!.players.map((line) => [line.user?.name, line.seat])).toEqual([
      ["Ali", 0],
      ["Soraya", 1],
      ["Omidvar", null],
    ]);
    expect(sheet!.hands[0]!.results.map((result) => result.user?.name)).toEqual(
      ["Ali", "Soraya", "Omidvar"],
    );
    // The sheet is saved with the new names.
    const stored = await server.db
      .selectFrom("tables")
      .select("sheet")
      .where("id", "=", tableId)
      .executeTakeFirstOrThrow();
    expect(stored.sheet).toContain("Omidvar");
    expect(stored.sheet).not.toContain('"Omid"');
    expect(stored.sheet).not.toContain('"Sara"');
  });

  it("needs nothing more for who owes whom, the history and the stats: they go by the person", async () => {
    const [aliRow, saraRow, omidRow] = await Promise.all(
      ["admin", "sara", "omid"].map((name) => row(`${name}@example.com`)),
    );
    await server.member("Mina");
    const minaRow = await row("mina@example.com");
    // A match of Hokm that Ali and Omid won against Sara and Mina.
    await addEndedGame(
      server.db,
      await addTable(server.db, aliRow!, { stake: 2000 }),
      [aliRow!, saraRow!, omidRow!, minaRow],
      { result: teamWon(0) },
    );
    expect(
      (await ali.ok(API.getAccounts)).accounts.map((a) => a.user.name),
    ).toEqual(["Sara"]);
    await rename(sara, "Soraya");
    await rename(ali, "Alireza");
    expect(
      (await ali.ok(API.getAccounts)).accounts.map((a) => a.user.name),
    ).toEqual(["Soraya"]);
    expect(
      (await sara.ok(API.getAccounts)).accounts.map((a) => a.user.name),
    ).toEqual(["Alireza"]);
    const game = (await omid.ok(API.getHistory)).games[0]!;
    expect(
      game.kind === "match" && game.players.map((player) => player.user?.name),
    ).toEqual(["Alireza", "Soraya", "Omid", "Mina"]);
    expect(
      (await omid.ok(API.getLeaderboard, undefined, { game: "hokm" })).rows
        .map((line) => line.user.name)
        .sort(),
    ).toEqual(["Alireza", "Mina", "Omid", "Soraya"]);
  });

  it("lets a guest change their name too, and gives a guest who comes in again the new name at their seat", async () => {
    const tableId = await open(ali, { visibility: "private" });
    const invite = async () => {
      await ali.ok(
        API.inviteToTable,
        { email: "mina@example.com" },
        { tableId },
      );
      await server.idle();
      return linkToken(server.mailer.last("mina@example.com"));
    };
    const guest = server.client();
    await guest.ok(API.joinAsGuest, {
      token: await invite(),
      name: "Mina",
      locale: "en",
    });
    await guest.ok(API.sitDown, {}, { tableId });
    const host = await atTable(tableId, ali);

    // A name that is taken is refused, and nothing is told.
    expect((await guest.fail(API.updateMe, { name: "sara" })).code).toBe(
      "name_taken",
    );
    expect((await rename(guest, "Minoo")).user.name).toBe("Minoo");
    expect(await told(host, (text) => text.includes("Minoo"))).toMatchObject({
      table: { seats: [{}, { user: { name: "Minoo" }, guest: true }, {}] },
    });
    // The same person comes in from a new link, with another name. The
    // seat from before is still theirs, and shows the new name.
    await server.client().ok(API.joinAsGuest, {
      token: await invite(),
      name: "Minoo J",
      locale: "en",
    });
    expect(await told(host, (text) => text.includes("Minoo J"))).toMatchObject({
      table: { seats: [{}, { user: { name: "Minoo J" }, guest: true }, {}] },
    });
  });

  it("shows the name a guest chose as a member where the table still knows them", async () => {
    const tableId = await open(ali, {
      game: "twenty-one",
      botsAllowed: false,
      visibility: "private",
    });
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, { tableId });
    await server.idle();
    const guest = server.client();
    await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Mina",
      locale: "en",
    });
    // She sits down and gets chips. Then she makes an account, with
    // another name: the seat is given up, and her line stays on the
    // sheet as a person who left.
    await guest.ok(API.sitDown, {}, { tableId });
    await ali.ok(API.createInvite, { email: "mina@example.com" });
    await server.idle();
    await server.client().ok(API.signUp, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Minoo",
      password: "Minoo password",
      locale: "en",
    });
    const { sheet, seats } = (
      await ali.ok(API.getTable, undefined, { tableId })
    ).table;
    expect(seats[1]).toEqual({ kind: "empty" });
    expect(sheet!.players.map((line) => [line.user?.name, line.seat])).toEqual([
      ["Ali", 0],
      ["Minoo", null],
    ]);
  });

  it("tells nobody when the name is the same, and no table that does not know the person", async () => {
    const tableId = await open(ali);
    const host = await atTable(tableId, ali);
    await host.waitFor(
      (m) => m.type === "table" && m.table.seats[0]?.kind === "person",
    );
    const before = host.messages.length;
    // Sara is not at this table. Ali changes his language, and sends
    // the name he has.
    await rename(sara, "Soraya");
    await ali.ok(API.updateMe, { name: "Ali", locale: "fa" });
    await ali.ok(API.updateMe, { locale: "en" });
    // A change that the table does hear of comes after them.
    await rename(ali, "Alireza");
    await told(host, (text) => text.includes("Alireza"));
    expect(
      host.messages.slice(before).filter((m) => m.type === "table"),
    ).toHaveLength(1);
  });
});
