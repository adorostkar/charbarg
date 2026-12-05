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
  /**
   * No test here needs a step to be done in time: a busy machine must
   * not make one fail. So a person who must stay is made "there" before
   * the wait for them can begin (the lobby open before they sit, or the
   * table open before they sit), and a test that needs a person to come
   * back "in time" runs on a server whose wait is ten minutes.
   */
  const LONG_WAIT_MS = 600_000;
  /** Start the server anew, with other settings, and the three people. */
  const fresh = async (more: Record<string, string>) => {
    await server.close();
    server = await startTestServer({
      games: testGames(),
      env: { ...env, ...more },
      listen: true,
    });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
  };
  /** The lobby, open and with its first list: this person is "there". */
  const lobbyOf = async (who: Client) => {
    const lobby = inLobby(who);
    await lobby.waitFor((m) => m.type === "tables");
    return lobby;
  };
  type Message = TableSocket["messages"][number];
  /** The first message that fits and came after another one. */
  const after = (
    socket: TableSocket,
    earlier: Message,
    fits: (message: Message) => boolean,
  ) =>
    socket.waitFor(
      (m) =>
        socket.messages.indexOf(m) > socket.messages.indexOf(earlier) &&
        fits(m),
    );
  /** What a table message says about one seat of a person. */
  const seatIn = (message: Message, index: number) => {
    const seat = message.type === "table" ? message.table.seats[index] : null;
    return seat?.kind === "person" ? seat : null;
  };

  describe("while the table waits for players", () => {
    it("frees the seat of a person who never opened the table or the lobby", async () => {
      // The host has the lobby open before he opens the table.
      await lobbyOf(ali);
      const tableId = await open(ali);
      const host = atTable(tableId, ali);
      await host.waitFor((m) => m.type === "table");
      const sat = Date.now();
      await sara.ok(API.sitDown, {}, { tableId });
      const seated = await host.waitFor(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "person",
      );

      // Sara has no connection at all. After the wait her seat is free.
      // (Only a later message counts: the seat was empty before she sat.)
      const freed = await after(
        host,
        seated,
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
      // Sara looks at the lobby: her lists tell what happens, in order.
      const lobby = await lobbyOf(sara);
      const opened = Date.now();
      await open(ali);
      const listed = await lobby.waitFor((m) => m.tables.length === 1);
      await lobby.waitFor(
        (m) =>
          lobby.messages.indexOf(m) > lobby.messages.indexOf(listed) &&
          m.tables.length === 0,
      );
      expect(Date.now() - opened).toBeGreaterThanOrEqual(GRACE_MS);
      expect((await sara.ok(API.listTables)).tables).toEqual([]);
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
    const withGrace = (seconds: number) =>
      fresh({ SEAT_GRACE_SECONDS: String(seconds) });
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

    it("stops the clock when the person comes back", async () => {
      // The wait is ten minutes, so he is back in time however slow the
      // machine is. That the clock is stopped shows in what is told:
      // the seat has no time any more at which it is given up.
      await withGrace(LONG_WAIT_MS / 1000);
      const tableId = await open(ali);
      const watcher = atTable(tableId, sara);
      const first = atTable(tableId, ali);
      const here = await watcher.waitFor(
        (m) => seatIn(m, 0)?.connected === true,
      );
      expect(seatIn(here, 0)).toMatchObject({ keptUntil: null });

      // His page closes: the clock of his seat runs.
      await first.close();
      const gone = await after(
        watcher,
        here,
        (m) => seatIn(m, 0)?.connected === false,
      );
      expect(seatIn(gone, 0)!.keptUntil).toBeGreaterThan(Date.now());

      // He comes back: the clock is stopped, and the seat is his.
      const again = atTable(tableId, ali);
      await again.waitFor((m) => m.type === "table");
      const back = await after(
        watcher,
        gone,
        (m) => seatIn(m, 0)?.connected === true,
      );
      expect(seatIn(back, 0)).toMatchObject({ keptUntil: null });
      expect(await kinds(sara, tableId)).toEqual(["person", "empty", "empty"]);
      expect(
        (await ali.ok(API.getTable, undefined, { tableId })).table.you.seat,
      ).toBe(0);
    });
  });

  describe("while a game is in play", () => {
    /** Three people at a table, each with a socket, and a game in play. */
    const playing = async (changes: Partial<CreateTableRequest> = {}) => {
      // Everyone has the lobby open before they sit: while the table
      // waits, that counts as being there. Once the game is in play it
      // does not count any more, and by then each has the table open.
      for (const who of [ali, sara, omid]) await lobbyOf(who);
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

    it("keeps the game when the player comes back", async () => {
      // Ten minutes of wait: he is back in time on any machine.
      await fresh({ SEAT_GRACE_SECONDS: String(LONG_WAIT_MS / 1000) });
      const table = await playing();
      const start = table.ali.last("game")!;
      await table.omid.close();
      // The others are told that the clock of his seat runs.
      const gone = await after(
        table.ali,
        start,
        (m) => seatIn(m, 2)?.connected === false,
      );
      expect(seatIn(gone, 2)!.keptUntil).toBeGreaterThan(Date.now());

      const back = atTable(table.tableId, omid);
      const game = await back.waitFor((m) => m.type === "game");
      // He gets his own seat and his own hand again.
      expect(game).toMatchObject({ seq: 0, view: { viewer: 2 } });
      // The clock is stopped, the game goes on, and nobody lost a seat.
      const here = await after(
        table.ali,
        gone,
        (m) => seatIn(m, 2)?.connected === true,
      );
      expect(seatIn(here, 2)).toMatchObject({ keptUntil: null });
      expect(table.ali.messages.some((m) => m.type === "gameOver")).toBe(false);
      expect(
        (await ali.ok(API.getTable, undefined, { tableId: table.tableId }))
          .table,
      ).toMatchObject({
        status: "playing",
        seats: [{ kind: "person" }, { kind: "person" }, { kind: "person" }],
      });
    });

    it("gives a person who was away too long what is left of the turn, not a new turn", async () => {
      // Bots that wait an hour, and five minutes for a turn: no clock
      // of the game can run out here, however slow the machine is. The
      // test moves the clock of the server instead.
      await fresh({ BOT_DELAY_MS: "3600000" });
      // Both look at the lobby first. So both are "there" from the
      // moment they sit, however slow the next steps are.
      for (const who of [ali, sara]) await lobbyOf(who);
      const tableId = await open(ali, { botsAllowed: true, turnSeconds: 300 });
      await sara.ok(API.sitDown, {}, { tableId });
      const aliSocket = atTable(tableId, ali);
      const saraSocket = atTable(tableId, sara);
      await aliSocket.waitFor((m) => m.type === "table");
      await saraSocket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      const start = await saraSocket.waitFor(
        (m): m is Extract<typeof m, { type: "game" }> => m.type === "game",
      );
      // It is Ali's turn, with five minutes.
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
      server.advance(100_000);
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
      server.advance(301_000);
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

      // Sara comes back. She opens the table first, so she is there
      // from the moment she takes her seat, and is a player again.
      const back = atTable(table.tableId, sara);
      await back.waitFor((m) => m.type === "table");
      const seated = await sara.ok(API.sitDown, {}, { tableId: table.tableId });
      expect(seated.table.you.left).toBeNull();
      expect(
        await back.waitFor(
          (m) => m.type === "game" && m.players[1]?.left === false,
        ),
      ).toMatchObject({
        view: { viewer: 1 },
        players: [{ left: false }, { left: false }, { left: false }],
      });
      // The others are told that she plays again.
      expect(
        await after(
          table.ali,
          left,
          (m) => m.type === "game" && m.players[1]?.left === false,
        ),
      ).toMatchObject({ players: [{}, { user: { name: "Sara" } }, {}] });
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
      await fresh({ HEARTBEAT_SECONDS: "0.2" });
      // Both have the lobby open before they sit, so both are there.
      await lobbyOf(ali);
      const saraLobby = await lobbyOf(sara);
      const tableId = await open(ali);
      await sara.ok(API.sitDown, {}, { tableId });
      const host = atTable(tableId, ali);
      // Sara's browser stops answering: it is there, but dead.
      const opened = Date.now();
      const dead = atTable(tableId, sara, { "x-test-no-pong": "1" });
      const there = await host.waitFor((m) => seatIn(m, 1)?.connected === true);
      // From now on she is at the table through that socket alone.
      await saraLobby.close();

      // The server notices, closes the socket, and later frees the seat.
      // (Only later messages count: she was "not connected" before her
      // socket opened, and the seat was empty before she sat.)
      const lost = await after(
        host,
        there,
        (m) => seatIn(m, 1)?.connected === false,
      );
      // Not before the server asked twice.
      expect(Date.now() - opened).toBeGreaterThanOrEqual(150);
      expect(await dead.closed).not.toBe(1000);
      await after(
        host,
        lost,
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

    /** Three people in a game, each with the table open. */
    const inPlay = async () => {
      for (const who of [ali, sara, omid]) await lobbyOf(who);
      const tableId = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, { tableId });
      await omid.ok(API.sitDown, {}, { tableId });
      const before = [ali, sara, omid].map((who) => atTable(tableId, who));
      await Promise.all(
        before.map((s) => s.waitFor((m) => m.type === "table")),
      );
      await ali.ok(API.startGame, undefined, { tableId });
      await Promise.all(before.map((s) => s.waitFor((m) => m.type === "game")));
      return tableId;
    };
    /** The same login, at the server that runs now. */
    const use = (old: Client) => {
      const browser = server.client();
      browser.cookie = old.cookie;
      return browser;
    };

    it("gives everyone the time to come back after a restart", async () => {
      const tableId = await inPlay();
      await server.stop();
      // The new server waits ten minutes, so the three are back in time
      // on any machine. What it tells shows that the wait is the whole
      // one, counted from the restart.
      const restarted = Date.now();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { ...env, SEAT_GRACE_SECONDS: String(LONG_WAIT_MS / 1000) },
        listen: true,
      });
      const waiting = (await use(ali).ok(API.getTable, undefined, { tableId }))
        .table;
      expect(waiting.status).toBe("playing");
      for (const seat of waiting.seats) {
        expect(seat).toMatchObject({ kind: "person", connected: false });
        if (seat.kind !== "person") continue;
        expect(seat.keptUntil).toBeGreaterThanOrEqual(restarted + LONG_WAIT_MS);
        expect(seat.keptUntil).toBeLessThanOrEqual(Date.now() + LONG_WAIT_MS);
      }

      // The three come back to the new server, and the game is theirs.
      const sockets = [ali, sara, omid].map((who) =>
        atTable(tableId, use(who)),
      );
      const games = await Promise.all(
        sockets.map((s) => s.waitFor((m) => m.type === "game")),
      );
      expect(games.map((g) => (g.type === "game" ? g.seq : -1))).toEqual([
        0, 0, 0,
      ]);
      // Nobody lost a seat, no clock runs, and the game is still in play.
      await sockets[0]!.waitFor((m) =>
        [0, 1, 2].every((seat) => seatIn(m, seat)?.connected === true),
      );
      const table = (await use(ali).ok(API.getTable, undefined, { tableId }))
        .table;
      expect(table.status).toBe("playing");
      expect(table.seats).toMatchObject(
        [0, 1, 2].map(() => ({
          kind: "person",
          connected: true,
          keptUntil: null,
        })),
      );
    });

    it("ends the game after a restart if the players do not come back", async () => {
      const tableId = await inPlay();
      await server.stop();
      const started = Date.now();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env,
        listen: true,
      });
      // Nobody comes back. The first seat that is given up ends the
      // match, as when a player leaves it. Then the others go, and the
      // table closes. Nothing here must be done in time: the test only
      // reads what is left when all of it is over.
      await vi.waitFor(async () =>
        expect(
          await server.db
            .selectFrom("tables")
            .select("status")
            .where("id", "=", tableId)
            .executeTakeFirstOrThrow(),
        ).toEqual({ status: "closed" }),
      );
      expect(Date.now() - started).toBeGreaterThanOrEqual(GRACE_MS);
      const [game] = await server.db.selectFrom("games").selectAll().execute();
      expect(game).toMatchObject({
        status: "abandoned",
        end_reason: "player_left",
        seq: 0,
      });
      // The record names the one whose seat was given up first.
      const seats = await server.db
        .selectFrom("game_seats")
        .select(["name", "control", "left_at"])
        .orderBy("seat")
        .execute();
      expect(seats).toEqual([
        { name: "Ali", control: "auto", left_at: game!.ended_at },
        { name: "Sara", control: "person", left_at: null },
        { name: "Omid", control: "person", left_at: null },
      ]);
    });

    it("stops the clock of a game in play", async () => {
      // A game with bots and a slow bot.
      await fresh({ BOT_DELAY_MS: "300" });
      await lobbyOf(ali);
      const tableId = await open(ali, { botsAllowed: true });
      const socket = atTable(tableId, ali);
      await socket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      await socket.waitFor((m) => m.type === "game");
      const table = server.lobby.get(tableId)!;
      const run = table.game!;
      const admin = await server.db
        .selectFrom("users")
        .select("id")
        .where("role", "=", "admin")
        .executeTakeFirstOrThrow();
      const { legalActions } = run.view(admin.id) as {
        legalActions: unknown[];
      };
      const errors: string[] = [];
      server.ctx.log.error = (message) => errors.push(message);
      const stopped = vi.spyOn(server.lobby, "shutdown");

      // Ali plays: the clock of the bot runs now. The clocks are stopped
      // in the same breath, before any clock can run out, so this does
      // not depend on how fast the machine is.
      await table.act(admin.id, run.id, 0, legalActions[0]);
      expect(run.seq).toBe(1);
      server.lobby.shutdown();
      expect(stopped).toHaveBeenCalledTimes(1);
      // A server that stops does the same by itself.
      await server.stop();
      expect(stopped.mock.calls.length).toBeGreaterThanOrEqual(2);

      // Past the bot's clock and past the wait for the seat.
      await sleep(GRACE_MS + 300);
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

    it("starts no clock for the seats when its sockets close", async () => {
      // Bots that wait a minute: only the seats could have a clock here.
      await fresh({ BOT_DELAY_MS: "60000" });
      await lobbyOf(ali);
      const tableId = await open(ali, { botsAllowed: true });
      const socket = atTable(tableId, ali);
      await socket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      await socket.waitFor((m) => m.type === "game");

      const errors: string[] = [];
      server.ctx.log.error = (message) => errors.push(message);
      // The server stops and closes the socket of Ali. He is the only
      // person: a clock for his seat would close the table.
      await server.stop();
      await sleep(GRACE_MS + 300);
      expect(errors).toEqual([]);
      const again = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { ...env, BOT_DELAY_MS: "60000", SEAT_GRACE_SECONDS: "60" },
      });
      try {
        const [row] = await again.db.selectFrom("games").selectAll().execute();
        expect(row).toMatchObject({ status: "active", seq: 0 });
        expect(
          await again.db.selectFrom("tables").select("status").execute(),
        ).toEqual([{ status: "playing" }]);
        expect(
          await again.db
            .selectFrom("table_seats")
            .select("kind")
            .orderBy("seat")
            .execute(),
        ).toEqual([{ kind: "person" }, { kind: "bot" }, { kind: "bot" }]);
      } finally {
        await again.stop();
      }
    });
  });
});
