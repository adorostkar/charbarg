import type { HokmEvent, HokmView } from "@charbarg/engine";
import {
  API,
  type CreateTableRequest,
  hakemSearchMs,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultGames, type GameWaits } from "../src/tables/registry.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type GameMessage = Extract<TableSocket["messages"][number], { type: "game" }>;

const hokmTable: CreateTableRequest = {
  game: "hokm",
  variant: null,
  name: "Hokm night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 2000,
  options: {},
};
const env = { BOT_DELAY_MS: "0", SEAT_GRACE_SECONDS: "600" };

/**
 * These tests use the games the real server hosts: Hokm from the engine,
 * with its bot. Only the waits for people are shorter, so that a whole
 * match takes a moment.
 */
describe("Hokm at a table", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: TableSocket[];

  /** No wait for the search for the first Hakem, unless a test asks. */
  const NO_SEARCH = { startMs: 0, cardMs: 0, doneMs: 0 };
  /** The same for the scene of the trump. */
  const NO_SCENE = { shownMs: 0, moveMs: 0 };
  /** The deal takes no time, for the same reason. */
  const NO_DEAL = { roundMs: 0, endMs: 0 };
  const start = async (
    waits: Partial<GameWaits> = { afterTrickMs: 3, afterHandMs: 8 },
  ) => {
    server = await startTestServer({
      games: defaultGames({
        hakemSearch: NO_SEARCH,
        trumpScene: NO_SCENE,
        deal: NO_DEAL,
        ...waits,
      }),
      env,
      listen: true,
    });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    sockets = [];
  };
  beforeEach(() => start());
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const connect = (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    return socket;
  };
  const viewOf = (message: GameMessage) => message.view as HokmView;
  const eventsOf = (message: GameMessage) => message.events as HokmEvent[];
  const isGame = (m: TableSocket["messages"][number]): m is GameMessage =>
    m.type === "game";

  /**
   * Play for a person: whenever their newest picture of the game lists
   * something they may do, send the first of it. Stops when the game is
   * over, or when `until` says so. Returns how many actions were sent.
   */
  const playFor = async (
    socket: TableSocket,
    until: (message: GameMessage) => boolean = () => false,
  ) => {
    let answered = -1;
    let sent = 0;
    for (;;) {
      const next = await socket.waitFor(
        (m) =>
          m.type === "gameOver" ||
          (m.type === "game" &&
            m.seq > answered &&
            (until(m) || viewOf(m).legalActions.length > 0)),
        20_000,
      );
      if (next.type !== "game" || until(next)) return sent;
      // Only the newest picture counts: an older one may be out of date.
      const newest = socket.last("game")!;
      answered = newest.seq;
      const [action] = viewOf(newest).legalActions;
      if (action === undefined) continue;
      socket.send({
        type: "action",
        id: `seq-${newest.seq}`,
        gameId: newest.gameId,
        seq: newest.seq,
        action,
      });
      sent += 1;
      // A socket may send 40 messages in ten seconds. A person never
      // plays that fast, but this loop does: it plays a whole match in a
      // moment. So it moves the clock of the server on now and then.
      if (sent % 30 === 0) server.advance(11_000);
    }
  };

  it("plays a whole match over the sockets: two people, two bots and a watcher", async () => {
    const tableId = (await ali.ok(API.createTable, hokmTable)).table.id;
    // Ali and Sara sit across from each other: they are partners.
    await sara.ok(API.sitDown, { seat: 2 }, { tableId });
    const aliSocket = connect(tableId, ali);
    const saraSocket = connect(tableId, sara);
    const watcher = connect(tableId, omid);
    const everyone = [aliSocket, saraSocket, watcher];
    await Promise.all(
      everyone.map((s) => s.waitFor((m) => m.type === "table")),
    );

    await ali.ok(API.startGame, undefined, { tableId });
    const [aliMoves, saraMoves] = await Promise.all([
      playFor(aliSocket),
      playFor(saraSocket),
    ]);
    expect(aliMoves).toBeGreaterThan(20);
    expect(saraMoves).toBeGreaterThan(20);

    // The match is over for everyone, with the same result.
    const overs = await Promise.all(
      everyone.map((s) => s.waitFor((m) => m.type === "gameOver")),
    );
    const [over] = overs;
    expect(over).toMatchObject({ type: "gameOver", reason: "finished" });
    const result = (over as { result: { winner: number; score: number[] } })
      .result;
    // A match goes to 7 points. A hand can give 2 or 3, so the winner
    // may end above 7.
    expect(result.score[result.winner]).toBeGreaterThanOrEqual(7);
    expect(result.score[1 - result.winner]).toBeLessThan(7);
    for (const other of overs) expect(other).toEqual(over);

    // Nobody was ever told that an action was refused: what a view lists
    // as allowed is allowed.
    for (const socket of everyone) {
      expect(socket.messages.filter((m) => m.type === "error")).toEqual([]);
    }

    // The record: the match, who sat where, the stake and the result.
    const row = await server.db
      .selectFrom("games")
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      game: "hokm",
      status: "finished",
      end_reason: "finished",
      stake: 2000,
      state: null,
    });
    expect(JSON.parse(row.result!)).toEqual(result);
    const seats = await server.db
      .selectFrom("game_seats")
      .select(["seat", "name", "control"])
      .where("game_id", "=", row.id)
      .orderBy("seat")
      .execute();
    expect(seats).toEqual([
      { seat: 0, name: "Ali", control: "person" },
      { seat: 1, name: "Bot", control: "bot" },
      { seat: 2, name: "Sara", control: "person" },
      { seat: 3, name: "Bot", control: "bot" },
    ]);
    const table = (await ali.ok(API.getTable, undefined, { tableId })).table;
    expect(table.status).toBe("waiting");
    expect(table.seats.map((seat) => seat.kind)).toEqual([
      "person",
      "empty",
      "person",
      "empty",
    ]);

    // Now what each connection was sent, step by step.
    const games = (socket: TableSocket) => socket.messages.filter(isGame);
    const steps = games(watcher).length;
    expect(steps).toBe(row.seq + 1);
    for (const socket of everyone) {
      // Every step arrived, once, in order.
      expect(games(socket).map((m) => m.seq)).toEqual(
        Array.from({ length: steps }, (_, seq) => seq),
      );
      for (const text of socket.raw) {
        // Nothing of the inside of the server.
        for (const hidden of [
          '"hands"',
          '"stock"',
          '"rng"',
          '"seed"',
          row.seed,
        ]) {
          expect(text).not.toContain(hidden);
        }
      }
    }
    for (let seq = 0; seq < steps; seq++) {
      const [mine, hers, seen] = everyone.map((socket) =>
        viewOf(games(socket)[seq]!),
      );
      expect(mine!.viewer).toBe(0);
      expect(hers!.viewer).toBe(2);
      // A watcher holds no cards and may do nothing.
      expect(seen!.viewer).toBe("spectator");
      expect(seen!.hand).toEqual([]);
      expect(seen!.legalActions).toEqual([]);
      // Each player holds as many cards as the table says, and no card is
      // in two hands.
      expect(mine!.hand).toHaveLength(mine!.cardCounts[0]!);
      expect(hers!.hand).toHaveLength(hers!.cardCounts[2]!);
      expect(mine!.hand.filter((card) => hers!.hand.includes(card))).toEqual(
        [],
      );
      // What is public is the same for everyone.
      for (const key of [
        "phase",
        "trump",
        "turn",
        "trick",
        "score",
        "cardCounts",
      ] as const) {
        expect(hers![key]).toEqual(mine![key]);
        expect(seen![key]).toEqual(mine![key]);
      }
      // The events of a step are the same for everyone.
      expect(games(saraSocket)[seq]!.events).toEqual(
        games(aliSocket)[seq]!.events,
      );
      expect(games(watcher)[seq]!.events).toEqual(
        games(aliSocket)[seq]!.events,
      );
    }
    // The match had what a match has.
    const all = games(watcher)
      .flatMap(eventsOf)
      .map((event) => event.type);
    expect(all.filter((type) => type === "matchEnded")).toHaveLength(1);
    expect(
      all.filter((type) => type === "handEnded").length,
    ).toBeGreaterThanOrEqual(3);
    expect(all).toContain("hakemChosen");
    expect(all).toContain("trumpChosen");
    expect(all).toContain("trickWon");
  }, 60_000);

  it("leaves time to see the end of a trick before the next turn counts", async () => {
    const PAUSE_MS = 250;
    await server.close();
    await start({ afterTrickMs: PAUSE_MS, afterHandMs: PAUSE_MS });
    // The shortest turn timer a table can have: 5 seconds. The test does
    // not wait for it: it only reads when the server says the time is up.
    const TURN_MS = 5000;
    const tableId = (
      await ali.ok(API.createTable, {
        ...hokmTable,
        turnSeconds: TURN_MS / 1000,
      })
    ).table.id;
    const socket = connect(tableId, ali);
    await socket.waitFor((m) => m.type === "table");
    await ali.ok(API.startGame, undefined, { tableId });

    // A clock starts a moment before its message is built. So the time
    // left in a message is at most the limit, and only a little less.
    // Play the first hand: one person and three bots.
    const has = (m: GameMessage, type: HokmEvent["type"]) =>
      eventsOf(m).some((event) => event.type === type);
    await playFor(socket, (m) => has(m, "handEnded"));
    const games = socket.messages.filter(isGame);
    const hand = games.slice(
      0,
      games.findIndex((m) => has(m, "handEnded")),
    );

    let afterATrick = 0;
    let plainTurns = 0;
    for (const [index, message] of hand.entries()) {
      const [turn] = message.turn;
      const next = hand[index + 1];
      if (has(message, "trickWon")) {
        afterATrick += 1;
        if (turn!.deadline !== null) {
          // The person leads the next trick: the wait, then a whole turn.
          const time = turn!.deadline - message.now;
          expect(time).toBeLessThanOrEqual(PAUSE_MS + TURN_MS);
          expect(time).toBeGreaterThan(PAUSE_MS + TURN_MS - 100);
        } else if (next) {
          // A bot leads the next trick: it waits before it plays.
          expect(next.now - message.now).toBeGreaterThan(PAUSE_MS - 50);
        }
      } else if (turn!.deadline !== null) {
        // Inside a trick there is no such wait: a turn is just a turn.
        plainTurns += 1;
        const time = turn!.deadline - message.now;
        expect(time).toBeLessThanOrEqual(TURN_MS);
        expect(time).toBeGreaterThan(TURN_MS - 100);
      }
    }
    // A hand has at least seven tricks, and the person plays in each.
    expect(afterATrick).toBeGreaterThanOrEqual(6);
    expect(plainTurns).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it("holds the first turn until the search for the first Hakem is over", async () => {
    // The page turns cards until the first ace: a wait before the first
    // card, one for each card, and one on the result.
    const search = { startMs: 40, cardMs: 25, doneMs: 60 };
    await server.close();
    await start({ afterTrickMs: 0, afterHandMs: 0, hakemSearch: search });
    const TURN_MS = 5000;
    const tableId = (
      await ali.ok(API.createTable, {
        ...hokmTable,
        turnSeconds: TURN_MS / 1000,
      })
    ).table.id;
    const socket = connect(tableId, ali);
    await socket.waitFor((m) => m.type === "table");
    await ali.ok(API.startGame, undefined, { tableId });
    const first = await socket.waitFor(isGame);
    const chosen = eventsOf(first).find((e) => e.type === "hakemChosen")!;
    const draws = (chosen as { draws: unknown[] }).draws.length;
    expect(draws).toBeGreaterThanOrEqual(1);
    const scene = hakemSearchMs(draws, search);
    expect(scene).toBe(40 + 25 * draws + 60);

    const [turn] = first.turn;
    if (viewOf(first).viewer === turn!.seat) {
      // Ali is the Hakem: his time is the scene, then a whole turn.
      const time = turn!.deadline! - first.now;
      expect(time).toBeLessThanOrEqual(scene + TURN_MS);
      expect(time).toBeGreaterThan(scene + TURN_MS - 100);
    } else {
      // A bot is the Hakem: it waits for the scene before it chooses.
      const next = await socket.waitFor(
        (m) => m.type === "game" && m.seq === 1,
      );
      expect((next as GameMessage).now - first.now).toBeGreaterThanOrEqual(
        scene - 5,
      );
    }
  }, 30_000);

  it("goes on with a match after a restart of the server", async () => {
    const tableId = (await ali.ok(API.createTable, hokmTable)).table.id;
    const before = connect(tableId, ali);
    await before.waitFor((m) => m.type === "table");
    await ali.ok(API.startGame, undefined, { tableId });
    // Play until two tricks are won, then stop the server.
    let tricks = 0;
    let counted = -1;
    await playFor(before, (m) => {
      if (m.seq > counted) {
        counted = m.seq;
        tricks += eventsOf(m).filter(
          (event) => event.type === "trickWon",
        ).length;
      }
      return tricks >= 2;
    });
    const last = before.last("game")!;
    await server.stop();

    server = await startTestServer({
      database: server.database,
      games: defaultGames({
        afterTrickMs: 3,
        afterHandMs: 8,
        hakemSearch: NO_SEARCH,
        trumpScene: NO_SCENE,
        deal: NO_DEAL,
      }),
      env,
      listen: true,
    });
    const aliAgain = server.client();
    aliAgain.cookie = ali.cookie;
    const after = connect(tableId, aliAgain);
    const first = await after.waitFor(isGame);
    // The same match, the same hand of cards, the same tricks.
    expect(first.gameId).toBe(last.gameId);
    expect(first.seq).toBeGreaterThanOrEqual(last.seq);
    if (first.seq === last.seq) expect(first.view).toEqual(last.view);
    expect(
      viewOf(first).tricksWon[0] + viewOf(first).tricksWon[1],
    ).toBeGreaterThanOrEqual(
      viewOf(last).tricksWon[0] + viewOf(last).tricksWon[1],
    );
    expect(viewOf(first).handNumber).toBe(viewOf(last).handNumber);

    // It is played to the end on the new server.
    await playFor(after);
    expect(await after.waitFor((m) => m.type === "gameOver")).toMatchObject({
      gameId: last.gameId,
      reason: "finished",
    });
    const rows = await server.db.selectFrom("games").selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "finished" });
  }, 60_000);
});
