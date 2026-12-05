import { API, CLOSE_CODES, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testGames } from "./helpers/games.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { LobbySocket, TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const base: CreateTableRequest = {
  game: "spades",
  variant: null,
  name: "Test table",
  visibility: "open",
  botsAllowed: false,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};
/** A seat waits this long for a person who is not there. */
// Long enough that a slow step on a busy machine is not taken for a
// person who is gone.
const GRACE_MS = 600;

describe("a player who is not there", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: (TableSocket | LobbySocket)[];
  const env = {
    BOT_DELAY_MS: "0",
    SEAT_GRACE_SECONDS: String(GRACE_MS / 1000),
  };

  beforeEach(async () => {
    server = await startTestServer({ games: testGames(), env, listen: true });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const atTable = (
    tableId: string,
    browser: Client,
    headers?: Record<string, string>,
  ) => {
    const socket = new TableSocket(server.address!, tableId, browser, headers);
    sockets.push(socket);
    return socket;
  };
  const inLobby = (browser: Client) => {
    const socket = new LobbySocket(server.address!, browser);
    sockets.push(socket);
    return socket;
  };
  const open = async (who: Client, changes: Partial<CreateTableRequest> = {}) =>
    (await who.ok(API.createTable, { ...base, ...changes })).table.id;
  const kinds = async (who: Client, tableId: string) =>
    (await who.ok(API.getTable, undefined, { tableId })).table.seats.map(
      (seat) => seat.kind,
    );
  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  describe("while the table waits for players", () => {
    it("frees the seat of a person who never opened the table or the lobby", async () => {
      const tableId = await open(ali);
      const host = atTable(tableId, ali);
      await host.waitFor((m) => m.type === "table");
      const sat = Date.now();
      await sara.ok(API.sitDown, {}, { tableId });
      expect(await kinds(omid, tableId)).toEqual(["person", "person", "empty"]);
      await host.waitFor(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "person",
      );

      // Sara has no connection at all. After the wait her seat is free.
      // (Only a new message counts: the seat was empty before she sat.)
      const freed = await host.waitForNew(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "empty",
      );
      expect(Date.now() - sat).toBeGreaterThanOrEqual(GRACE_MS);
      expect(freed).toMatchObject({ table: { status: "waiting" } });
      // She is free to sit somewhere else. The host kept his seat.
      expect(
        (await sara.ok(API.getTable, undefined, { tableId })).table.you,
      ).toMatchObject({
        seat: null,
        canSit: true,
      });
      await sleep(GRACE_MS + 200);
      expect(await kinds(omid, tableId)).toEqual(["person", "empty", "empty"]);
    });

    it("closes a table whose host is not there at all", async () => {
      // The host opens a table and has no connection of any kind. Nobody
      // else comes near the table.
      const opened = Date.now();
      await open(ali);
      expect((await sara.ok(API.listTables)).tables).toHaveLength(1);
      await vi.waitFor(async () =>
        expect((await sara.ok(API.listTables)).tables).toEqual([]),
      );
      expect(Date.now() - opened).toBeGreaterThanOrEqual(GRACE_MS);
      const [stored] = await server.db
        .selectFrom("tables")
        .selectAll()
        .execute();
      expect(stored).toMatchObject({ status: "closed" });
    });

    it("keeps the seat of a person who has the lobby open", async () => {
      // A host opens a table and goes back to the lobby to find friends.
      const lobby = inLobby(ali);
      await lobby.waitFor((m) => m.type === "tables");
      const tableId = await open(ali);
      await sleep(GRACE_MS * 3);
      expect(await kinds(sara, tableId)).toEqual(["person", "empty", "empty"]);

      // He closes the lobby too. Now nothing of him is left.
      const closedAt = Date.now();
      await lobby.close();
      await vi.waitFor(async () =>
        expect((await sara.ok(API.listTables)).tables).toEqual([]),
      );
      expect(Date.now() - closedAt).toBeGreaterThanOrEqual(GRACE_MS);
    });

    /** Start the server anew, with another wait for a person who is away. */
    const withGrace = async (seconds: number) => {
      await server.close();
      server = await startTestServer({
        games: testGames(),
        env: { ...env, SEAT_GRACE_SECONDS: String(seconds) },
        listen: true,
      });
      ali = await server.admin();
      sara = (await server.member("Sara")).browser;
    };
    type Kept = { connected: boolean; keptUntil: number | null };

    it("tells until when the seat of a person who is away is kept, and takes that back", async () => {
      // The wait is ten minutes: no seat is given up in this test, however
      // slow the machine is. Only the times that are told count here.
      const WAIT_MS = 600_000;
      await withGrace(WAIT_MS / 1000);
      const tableId = await open(ali);
      await sara.ok(API.sitDown, {}, { tableId });
      const [aliSocket, saraSocket] = [ali, sara].map((who) =>
        atTable(tableId, who),
      );
      await aliSocket!.waitFor((m) => m.type === "table");
      await saraSocket!.waitFor((m) => m.type === "table");
      const seat = async (index: number) => {
        const { table } = await ali.ok(API.getTable, undefined, { tableId });
        return table.seats[index] as Kept;
      };
      /** The next time Ali is told that the seat of Sara is kept, or not. */
      const toldOfSara = async (kept: boolean) => {
        const message = await aliSocket!.waitForNew(
          (m) =>
            m.type === "table" &&
            m.table.seats[1]?.kind === "person" &&
            (m.table.seats[1].keptUntil !== null) === kept &&
            m.table.seats[1].connected !== kept,
        );
        return (message as { table: { seats: unknown[] } }).table
          .seats[1] as Kept;
      };
      // Both are here: no seat is about to be given up.
      expect(await seat(0)).toMatchObject({ connected: true, keptUntil: null });
      expect(await seat(1)).toMatchObject({ connected: true, keptUntil: null });

      // Sara's page closes. Everyone is told until when her seat is kept:
      // a time on the clock of the server, not a number of seconds.
      const closedAt = Date.now();
      const first = toldOfSara(true);
      await saraSocket!.close();
      const hers = await first;
      expect(hers.connected).toBe(false);
      expect(hers.keptUntil).toBeGreaterThanOrEqual(closedAt + WAIT_MS - 5);
      expect(hers.keptUntil).toBeLessThanOrEqual(Date.now() + WAIT_MS);
      // Everyone reads the same, also Sara on her own page in the lobby.
      expect(await seat(1)).toEqual(hers);
      expect((await sara.ok(API.listTables)).tables[0]!.seats[1]).toEqual(hers);

      // She comes back: the time is taken away again, for everyone.
      const returned = toldOfSara(false);
      const back = atTable(tableId, sara);
      await back.waitFor((m) => m.type === "table");
      expect(await returned).toMatchObject({
        connected: true,
        keptUntil: null,
      });
      expect(await seat(1)).toMatchObject({ connected: true, keptUntil: null });

      // She goes again: a new wait begins, so the time is a later one.
      await new Promise((resolve) => setTimeout(resolve, 5));
      const second = toldOfSara(true);
      const closedAgain = Date.now();
      await back.close();
      const later = await second;
      expect(later.keptUntil).toBeGreaterThanOrEqual(closedAgain + WAIT_MS - 5);
      expect(later.keptUntil).toBeGreaterThan(hers.keptUntil!);
    });

    it("gives the seat up at the time it told, not before", async () => {
      const WAIT_MS = 300;
      await withGrace(WAIT_MS / 1000);
      // The site tells its wait, for a page that lost its own connection.
      expect((await ali.ok(API.getSite)).seatGraceSeconds).toBe(0.3);
      // Ali has the lobby open before he opens the table, so he is there
      // from the first moment. Nothing in this test must be done in time.
      const lobby = inLobby(ali);
      await lobby.waitFor((m) => m.type === "tables");
      const tableId = await open(ali);
      // Only lists that come from now on count: in the first list of the
      // table her seat is empty too.
      const seatOfSara = (kind: string) =>
        lobby.waitForNew(
          (m) => m.type === "tables" && m.tables[0]?.seats[1]?.kind === kind,
        );
      // Sara sits down and never opens the table or the lobby: the wait
      // for her begins when she sits down.
      const before = Date.now();
      const sat = seatOfSara("person");
      await sara.ok(API.sitDown, {}, { tableId });
      const seated = await sat;
      const hers = seated.tables[0]!.seats[1] as Kept;
      expect(hers.connected).toBe(false);
      expect(hers.keptUntil).toBeGreaterThanOrEqual(before + WAIT_MS - 5);
      // Ali is there: his seat is not about to be given up.
      expect(seated.tables[0]!.seats[0]).toMatchObject({ keptUntil: null });

      // The seat is given up, and not before the time that was told. The
      // clock of the test is read after the message came, so it can only
      // be later than the moment the seat was freed.
      const freed = await lobby.waitFor(
        (m) =>
          m.type === "tables" &&
          lobby.messages.indexOf(m) > lobby.messages.indexOf(seated) &&
          m.tables[0]?.seats[1]?.kind === "empty",
      );
      expect(Date.now()).toBeGreaterThanOrEqual(hers.keptUntil! - 20);
      expect(freed.tables[0]!.seats[0]).toMatchObject({
        kind: "person",
        keptUntil: null,
      });
    });

    it("stops the clock when the person comes back in time", async () => {
      const tableId = await open(ali);
      const first = atTable(tableId, ali);
      await first.waitFor((m) => m.type === "table");
      await first.close();
      // Gone for less than the wait, then back.
      await sleep(GRACE_MS / 2);
      const again = atTable(tableId, ali);
      await again.waitFor((m) => m.type === "table");
      await sleep(GRACE_MS * 2);
      expect(await kinds(sara, tableId)).toEqual(["person", "empty", "empty"]);
      expect(
        (await ali.ok(API.getTable, undefined, { tableId })).table.you.seat,
      ).toBe(0);
    });
  });

  describe("while a game is in play", () => {
    /** Three people at a table, each with a socket, and a game in play. */
    const playing = async (changes: Partial<CreateTableRequest> = {}) => {
      const tableId = await open(ali, changes);
      await sara.ok(API.sitDown, {}, { tableId });
      await omid.ok(API.sitDown, {}, { tableId });
      const [a, s, o] = [ali, sara, omid].map((who) => atTable(tableId, who));
      await Promise.all(
        [a, s, o].map((x) => x!.waitFor((m) => m.type === "table")),
      );
      await ali.ok(API.startGame, undefined, { tableId });
      await Promise.all(
        [a, s, o].map((x) => x!.waitFor((m) => m.type === "game")),
      );
      return { tableId, ali: a!, sara: s!, omid: o! };
    };

    it("ends a match when a player is gone for too long and bots are not allowed", async () => {
      const table = await playing();
      const closedAt = Date.now();
      await table.omid.close();
      // The others see at once that he is not connected.
      await table.ali.waitFor(
        (m) =>
          m.type === "table" &&
          m.table.seats[2]?.kind === "person" &&
          !m.table.seats[2].connected,
      );
      const over = await table.ali.waitFor((m) => m.type === "gameOver");
      expect(Date.now() - closedAt).toBeGreaterThanOrEqual(GRACE_MS);
      expect(over).toMatchObject({ reason: "player_left", result: null });
      await table.sara.waitFor(
        (m) =>
          m.type === "table" &&
          m.table.status === "waiting" &&
          m.table.seats[2]?.kind === "empty",
      );
      // The record says who was gone: Omid, and only he.
      const seats = await server.db
        .selectFrom("game_seats")
        .innerJoin("games", "games.id", "game_seats.game_id")
        .select([
          "game_seats.name",
          "game_seats.control",
          "game_seats.left_at",
          "games.ended_at",
        ])
        .orderBy("game_seats.seat")
        .execute();
      expect(seats.map((s) => [s.name, s.control])).toEqual([
        ["Ali", "person"],
        ["Sara", "person"],
        ["Omid", "auto"],
      ]);
      expect(seats.map((s) => s.left_at)).toEqual([
        null,
        null,
        seats[2]!.ended_at,
      ]);
      expect(seats[2]!.left_at).not.toBeNull();
      // Omid opens the table again. His match is over and no message
      // tells him. The table does: he was away too long, in that game.
      const { id: gameId } = await server.db
        .selectFrom("games")
        .select("id")
        .executeTakeFirstOrThrow();
      const his = (
        await omid.ok(API.getTable, undefined, { tableId: table.tableId })
      ).table.you;
      expect(his.left).toEqual({
        at: seats[2]!.left_at,
        why: "away",
        gameId,
      });
      // With that game id his page asks how the match ended, for the slip
      // "You were away too long".
      expect(
        await omid.ok(API.getGameAccounts, undefined, {
          gameId: his.left!.gameId!,
        }),
      ).toMatchObject({
        gameId,
        reason: "player_left",
        leftBy: { name: "Omid" },
      });
      // The others did not leave.
      const hers = (
        await sara.ok(API.getTable, undefined, { tableId: table.tableId })
      ).table.you;
      expect(hers.left).toBeNull();
    });

    it("does not count the lobby as being at a table in play", async () => {
      const table = await playing();
      // Omid leaves the table screen and looks at the lobby.
      const lobby = inLobby(omid);
      await lobby.waitFor((m) => m.type === "tables");
      await table.omid.close();
      expect(
        await table.ali.waitFor((m) => m.type === "gameOver"),
      ).toMatchObject({
        reason: "player_left",
      });
    });

    it("keeps the game when the player comes back in time", async () => {
      const table = await playing();
      await table.omid.close();
      await sleep(GRACE_MS / 2);
      const back = atTable(table.tableId, omid);
      const game = await back.waitFor((m) => m.type === "game");
      // He gets his own seat and his own hand again.
      expect(game).toMatchObject({ seq: 0, view: { viewer: 2 } });
      await sleep(GRACE_MS * 2);
      expect(table.ali.messages.some((m) => m.type === "gameOver")).toBe(false);
      expect(await kinds(ali, table.tableId)).toEqual([
        "person",
        "person",
        "person",
      ]);
    });

    it("gives a person who was away too long what is left of the turn, not a new turn", async () => {
      // Bots that wait a minute: the stand-in never gets to play here.
      await server.close();
      server = await startTestServer({
        games: testGames(),
        env: { ...env, BOT_DELAY_MS: "60000" },
        listen: true,
      });
      ali = await server.admin();
      sara = (await server.member("Sara")).browser;
      // Both look at the lobby first. So both are "there" from the
      // moment they sit, however slow the next steps are.
      const lobbies = [inLobby(ali), inLobby(sara)];
      await Promise.all(
        lobbies.map((s) => s.waitFor((m) => m.type === "tables")),
      );
      const tableId = await open(ali, { botsAllowed: true, turnSeconds: 30 });
      await sara.ok(API.sitDown, {}, { tableId });
      const aliSocket = atTable(tableId, ali);
      const saraSocket = atTable(tableId, sara);
      await aliSocket.waitFor((m) => m.type === "table");
      await saraSocket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      const start = await saraSocket.waitFor(
        (m): m is Extract<typeof m, { type: "game" }> => m.type === "game",
      );
      // It is Ali's turn, with 30 seconds.
      const [turn] = start.turn;
      expect(turn).toMatchObject({ seat: 0, deadline: expect.any(Number) });

      /** The first message that fits and came after another one. */
      type Message = (typeof saraSocket.messages)[number];
      const after = (earlier: Message, fits: (m: Message) => boolean) =>
        saraSocket.waitFor(
          (m) =>
            saraSocket.messages.indexOf(m) >
              saraSocket.messages.indexOf(earlier) && fits(m),
        );
      const botHasSeat = (m: Message) =>
        m.type === "table" && m.table.seats[0]?.kind === "bot";

      // His page is gone. The seat waits, then a bot stands in.
      await aliSocket.close();
      const gone = await after(start, botHasSeat);
      expect(saraSocket.last("game")!.turn).toEqual([
        { seat: 0, deadline: null },
      ]);

      // He comes back while the turn still has time: he gets the rest.
      server.advance(10_000);
      await ali.ok(API.sitDown, {}, { tableId });
      const back = await after(
        gone,
        (m) => m.type === "game" && m.players[0]?.left === false,
      );
      expect(back).toMatchObject({ seq: 0, turn: [turn] });

      // He has no page open, so the seat goes to the bot once more.
      // This time he comes back after the end of the turn: the game
      // plays for him at once.
      const goneAgain = await after(back, botHasSeat);
      server.advance(31_000);
      await ali.ok(API.sitDown, {}, { tableId });
      expect(
        await after(goneAgain, (m) => m.type === "game" && m.seq === 1),
      ).toMatchObject({ timedOut: [0] });
    });

    it("lets a bot take over when bots are allowed, and gives the seat back", async () => {
      const table = await playing({ botsAllowed: true });
      await table.sara.close();
      const taken = await table.ali.waitFor(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "bot",
      );
      expect(taken).toMatchObject({ table: { status: "playing" } });
      if (taken.type === "table") {
        expect(taken.table.seats[1]).toEqual({
          kind: "bot",
          standsInFor: expect.objectContaining({ name: "Sara" }),
          chips: null,
        });
      }
      expect(table.ali.messages.some((m) => m.type === "gameOver")).toBe(false);
      // The game says that the seat is still Sara's, and that she left.
      const left = await table.ali.waitFor(
        (m) => m.type === "game" && m.players[1]?.left === true,
      );
      expect(left).toMatchObject({
        players: [
          { user: { name: "Ali" }, left: false },
          { user: { name: "Sara" }, left: true },
          { user: { name: "Omid" }, left: false },
        ],
      });

      // Her page reads why a bot plays for her: she was away too long.
      const gameId = table.ali.last("game")!.gameId;
      const away = (
        await sara.ok(API.getTable, undefined, { tableId: table.tableId })
      ).table.you.left;
      expect(away).toEqual({ at: expect.any(Number), why: "away", gameId });

      // Sara comes back, takes her seat, and is a player again.
      const seated = await sara.ok(API.sitDown, {}, { tableId: table.tableId });
      expect(seated.table.you.left).toBeNull();
      const back = atTable(table.tableId, sara);
      expect(await back.waitFor((m) => m.type === "game")).toMatchObject({
        view: { viewer: 1 },
        players: [{ left: false }, { left: false }, { left: false }],
      });
      // The others are told that she plays again.
      await table.ali
        .waitForNew((m) => m.type === "game" && m.players[1]?.left === false)
        .catch(() => {});
      expect(table.ali.last("game")!.players[1]).toMatchObject({
        user: { name: "Sara" },
        left: false,
      });
      await sleep(GRACE_MS * 2);
      expect(await kinds(ali, table.tableId)).toEqual([
        "person",
        "person",
        "person",
      ]);
    });

    it("closes the table when everyone is gone, after the bots played the match to its end for them", async () => {
      const table = await playing({ botsAllowed: true });
      const watcher = atTable(
        table.tableId,
        (await server.member("Mina")).browser,
      );
      await watcher.waitFor((m) => m.type === "game");
      await Promise.all(
        [table.ali, table.sara, table.omid].map((s) => s.close()),
      );
      expect(await watcher.closed).toBe(CLOSE_CODES.tableClosed);
      // A bot stood in for each of the three. The match counts for them.
      expect(watcher.last("gameOver")).toMatchObject({
        reason: "finished",
        result: expect.anything(),
      });
      expect((await ali.ok(API.listTables)).tables).toEqual([]);
      const seats = await server.db
        .selectFrom("game_seats")
        .innerJoin("users", "users.id", "game_seats.user_id")
        .select(["users.name", "game_seats.control", "game_seats.left_at"])
        .orderBy("game_seats.seat")
        .execute();
      expect(seats).toEqual(
        ["Ali", "Sara", "Omid"].map((name) => ({
          name,
          control: "bot",
          left_at: expect.any(Number),
        })),
      );
    });
  });

  describe("a socket whose other end is gone", () => {
    it("is closed by the server, and its person counts as gone", async () => {
      await server.close();
      server = await startTestServer({
        games: testGames(),
        env: { ...env, HEARTBEAT_SECONDS: "0.2" },
        listen: true,
      });
      ali = await server.admin();
      sara = (await server.member("Sara")).browser;
      const tableId = await open(ali);
      await sara.ok(API.sitDown, {}, { tableId });
      const host = atTable(tableId, ali);
      // Sara's browser stops answering: it is there, but dead.
      const dead = atTable(tableId, sara, { "x-test-no-pong": "1" });
      await dead.waitFor((m) => m.type === "table");
      await host.waitFor(
        (m) =>
          m.type === "table" &&
          m.table.seats[1]?.kind === "person" &&
          m.table.seats[1].connected,
      );

      // The server notices, closes the socket, and later frees the seat.
      // (Only new messages count: she was "not connected" before her
      // socket opened, and the seat was empty before she sat.)
      const start = Date.now();
      await host.waitForNew(
        (m) =>
          m.type === "table" &&
          m.table.seats[1]?.kind === "person" &&
          !m.table.seats[1].connected,
      );
      expect(Date.now() - start).toBeGreaterThanOrEqual(150);
      expect(await dead.closed).not.toBe(1000);
      await host.waitForNew(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "empty",
      );
      // A socket that answers stays open the whole time.
      expect(host.messages.at(-1)).toMatchObject({
        table: { seats: [{ kind: "person", connected: true }, {}, {}] },
      });
    });
  });

  describe("a server that stops", () => {
    it("still tells a person after a restart that they were away too long", async () => {
      // No step of this test must be done in time. Everyone has the
      // lobby open before they sit down: while the table waits, that
      // counts as being there.
      for (const who of [ali, sara, omid]) {
        await inLobby(who).waitFor((m) => m.type === "tables");
      }
      const tableId = await open(ali, { botsAllowed: true });
      await sara.ok(API.sitDown, {}, { tableId });
      await omid.ok(API.sitDown, {}, { tableId });
      const [aliSocket, omidSocket] = [ali, omid].map((who) =>
        atTable(tableId, who),
      );
      await aliSocket!.waitFor((m) => m.type === "table");
      await omidSocket!.waitFor((m) => m.type === "table");
      // The game starts. Sara never opened the table: in a game the
      // lobby does not count, so after the wait a bot plays for her.
      await ali.ok(API.startGame, undefined, { tableId });
      await aliSocket!.waitFor(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "bot",
      );
      const before = (await sara.ok(API.getTable, undefined, { tableId })).table
        .you.left;
      expect(before).toMatchObject({ why: "away" });
      await server.stop();

      // The new server waits ten minutes for people, so nobody else is
      // taken for gone in this test.
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { ...env, SEAT_GRACE_SECONDS: "600" },
        listen: true,
      });
      const use = (old: Client) => {
        const browser = server.client();
        browser.cookie = old.cookie;
        return browser;
      };
      const table = (await use(sara).ok(API.getTable, undefined, { tableId }))
        .table;
      expect(table.you.left).toEqual(before);
      expect(table.seats[1]).toMatchObject({
        kind: "bot",
        standsInFor: { name: "Sara" },
      });
      expect(
        (await use(ali).ok(API.getTable, undefined, { tableId })).table.you
          .left,
      ).toBeNull();
    });

    it("gives everyone the time to come back after a restart", async () => {
      const tableId = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, { tableId });
      await omid.ok(API.sitDown, {}, { tableId });
      const before = [ali, sara, omid].map((who) => atTable(tableId, who));
      await Promise.all(
        before.map((s) => s.waitFor((m) => m.type === "table")),
      );
      await ali.ok(API.startGame, undefined, { tableId });
      await Promise.all(before.map((s) => s.waitFor((m) => m.type === "game")));

      await server.stop();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env,
        listen: true,
      });
      // The three come back to the new server right away.
      const use = (old: Client) => {
        const browser = server.client();
        browser.cookie = old.cookie;
        return browser;
      };
      const after = [ali, sara, omid].map((who) => atTable(tableId, use(who)));
      const games = await Promise.all(
        after.map((s) => s.waitFor((m) => m.type === "game")),
      );
      expect(games.map((g) => (g.type === "game" ? g.seq : -1))).toEqual([
        0, 0, 0,
      ]);
      await sleep(GRACE_MS * 2);
      // Nobody lost a seat and the game is still in play.
      const table = (await use(ali).ok(API.getTable, undefined, { tableId }))
        .table;
      expect(table.status).toBe("playing");
      expect(table.seats.map((seat) => seat.kind)).toEqual([
        "person",
        "person",
        "person",
      ]);
    });

    it("ends the game after a restart if a player does not come back", async () => {
      const tableId = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, { tableId });
      await omid.ok(API.sitDown, {}, { tableId });
      const before = [ali, sara, omid].map((who) => atTable(tableId, who));
      await Promise.all(
        before.map((s) => s.waitFor((m) => m.type === "table")),
      );
      await ali.ok(API.startGame, undefined, { tableId });

      await server.stop();
      const started = Date.now();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env,
        listen: true,
      });
      const use = (old: Client) => {
        const browser = server.client();
        browser.cookie = old.cookie;
        return browser;
      };
      // Only Ali and Sara come back.
      const back = [ali, sara].map((who) => atTable(tableId, use(who)));
      const over = await back[0]!.waitFor((m) => m.type === "gameOver");
      expect(over).toMatchObject({ reason: "player_left" });
      expect(Date.now() - started).toBeGreaterThanOrEqual(GRACE_MS);
    });

    it("stops the clocks of its tables", async () => {
      // A game with bots and a slow bot: its clock is running at the stop.
      await server.close();
      server = await startTestServer({
        games: testGames(),
        env: { ...env, BOT_DELAY_MS: "200" },
        listen: true,
      });
      ali = await server.admin();
      const tableId = await open(ali, { botsAllowed: true });
      const socket = atTable(tableId, ali);
      await socket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      const game = await socket.waitFor(
        (m): m is Extract<typeof m, { type: "game" }> => m.type === "game",
      );
      socket.send({
        type: "action",
        id: "a",
        gameId: game.gameId,
        seq: 0,
        action: (game.view as { legalActions: unknown[] }).legalActions[0],
      });
      await socket.waitFor((m) => m.type === "game" && m.seq === 1);

      const errors: string[] = [];
      server.ctx.log.error = (message) => errors.push(message);
      await server.stop();
      // Past the bot's clock and past the wait for the seat.
      await sleep(600);
      expect(errors).toEqual([]);
      // Nothing moved while no server ran.
      const again = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { ...env, BOT_DELAY_MS: "60000", SEAT_GRACE_SECONDS: "60" },
      });
      try {
        const [row] = await again.db.selectFrom("games").selectAll().execute();
        expect(row).toMatchObject({ status: "active", seq: 1 });
      } finally {
        await again.stop();
      }
    });
  });
});
