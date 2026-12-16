import { API, type CreateTableRequest, DEAL, dealMs } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultGames } from "../src/tables/registry.ts";
import { TIMING } from "../src/timing.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type GameMessage = Extract<TableSocket["messages"][number], { type: "game" }>;
/** The parts of a view that these tests read. */
interface View {
  viewer: number | "spectator";
  legalActions: { type: string; from?: unknown[]; count?: number }[];
}
interface Dealt {
  type: "dealt";
  firstSeat: number;
  count: number;
}

/** The deal of these tests: shorter than the real one, and not zero. */
const SCENE = { roundMs: 150, endMs: 100 };
/** The scene of the trump, to see that the deal of Hokm comes on top. */
const TRUMP = { shownMs: 100, moveMs: 50 };
const TRUMP_MS = 150;
/** The shortest turn timer a table can have. No test waits for it. */
const TURN_SECONDS = 5;
/** The limit of a turn at a table with no turn timer. */
const IDLE_SECONDS = 300;

/**
 * The games with a deal, and what the first deal of a match is: how
 * many people play in these tests, the cards each seat gets, and the
 * rounds they come in.
 */
const GAMES = [
  { game: "hokm", people: 4, cards: 5, rounds: 1 },
  { game: "shelem", people: 4, cards: 12, rounds: 3 },
  { game: "spades", people: 4, cards: 13, rounds: 3 },
  { game: "charbarg", people: 2, cards: 4, rounds: 1 },
] as const;

const table = (
  game: (typeof GAMES)[number]["game"],
  seats: number,
): CreateTableRequest => ({
  game,
  variant: null,
  name: "Game night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
  seats,
});

/**
 * Cards are dealt: the page shows the packets go out from the dealer.
 * These tests use the real games and their bots. Every other wait for
 * people is zero, but for the scene of the trump, so a wait that is
 * seen here is the deal.
 */
describe.each(GAMES)("the deal in $game", ({ game, people, cards, rounds }) => {
  let server: TestServer;
  let ali: Client;
  let sockets: TableSocket[];

  beforeEach(async () => {
    server = await startTestServer({
      games: defaultGames({
        afterTrickMs: 0,
        afterHandMs: 0,
        afterCaptureMs: 0,
        afterSurMs: 0,
        afterLastCardMs: 0,
        afterCountMs: 0,
        perShodamLevelMs: 0,
        hakemSearch: { startMs: 0, cardMs: 0, doneMs: 0 },
        shelemAllPassed: { callsMs: 0, noteMs: 0 },
        trumpScene: TRUMP,
        deal: SCENE,
      }),
      env: {
        BOT_DELAY_MS: "0",
        SEAT_GRACE_SECONDS: "600",
        IDLE_TURN_SECONDS: String(IDLE_SECONDS),
      },
      listen: true,
    });
    ali = await server.admin();
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const connect = (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    return socket;
  };
  const isGame = (m: TableSocket["messages"][number]): m is GameMessage =>
    m.type === "game";
  const viewOf = (message: GameMessage) => message.view as View;
  const dealsIn = (message: GameMessage) =>
    (message.events as { type: string }[]).filter(
      (event): event is Dealt => event.type === "dealt",
    );
  /** The step with this number, as this socket got it. */
  const step = (socket: TableSocket, seq: number) =>
    socket.waitFor((m): m is GameMessage => isGame(m) && m.seq === seq, 20_000);
  /** Send the first thing this person may do at this step. */
  const act = async (socket: TableSocket, seq: number) => {
    const message = await step(socket, seq);
    const [legal] = viewOf(message).legalActions;
    expect(legal).toBeDefined();
    socket.send({
      type: "action",
      id: `seq-${seq}`,
      gameId: message.gameId,
      seq,
      action: legal,
    });
  };
  /** How long the seat that must act has, as the message says it. */
  const timeOf = (message: GameMessage) =>
    message.turn[0]!.deadline! - message.now;
  /**
   * The time is this much. A clock starts a moment before its message
   * is built, so a little less is left.
   */
  const expectTime = (message: GameMessage, ms: number) => {
    expect(timeOf(message)).toBeLessThanOrEqual(ms);
    expect(timeOf(message)).toBeGreaterThan(ms - 100);
  };

  it("uses the numbers that the page uses", () => {
    expect(TIMING.deal).toBe(DEAL);
    expect(dealMs(rounds)).toBe(rounds * 300 + 300);
    expect(dealMs(rounds, SCENE)).toBe(rounds * 150 + 100);
  });

  it.each([
    { title: "the turn timer", turnSeconds: TURN_SECONDS },
    { title: "the long clock of a table with no timer", turnSeconds: null },
  ])(
    "starts $title of the next turn after the deal",
    async ({ turnSeconds }) => {
      const limit = (turnSeconds ?? IDLE_SECONDS) * 1000;
      const tableId = (
        await ali.ok(API.createTable, { ...table(game, people), turnSeconds })
      ).table.id;
      // People on every seat, so a person plays after the deal. One
      // more person watches.
      const seated = [connect(tableId, ali)];
      for (const [index, name] of ["Sara", "Omid", "Mina"]
        .slice(0, people - 1)
        .entries()) {
        const { browser } = await server.member(name);
        await browser.ok(API.sitDown, { seat: index + 1 }, { tableId });
        seated.push(connect(tableId, browser));
      }
      const reza = (await server.member("Reza")).browser;
      const watcher = connect(tableId, reza);
      const everyone = [...seated, watcher];
      await Promise.all(
        everyone.map((s) => s.waitFor((m) => m.type === "table")),
      );
      await ali.ok(API.startGame, undefined, { tableId });

      // The match starts with a deal. Everyone gets the same step, the
      // watcher too: what was dealt, and when the first turn ends.
      const first = await step(seated[0]!, 0);
      expect(dealsIn(first).map((deal) => deal.count)).toEqual([cards]);
      // The seat that got the first cards is the one that plays first.
      expect(first.turn.map((turn) => turn.seat)).toEqual([
        dealsIn(first)[0]!.firstSeat,
      ]);
      for (const socket of everyone) {
        const message = await step(socket, 0);
        expect(dealsIn(message)).toEqual(dealsIn(first));
        expect(message.turn).toEqual(first.turn);
        // The deal, then a whole turn.
        expectTime(message, dealMs(rounds, SCENE) + limit);
      }

      // A person who opens the table in the middle of the deal gets no
      // events. The picture holds the cards and the same end of the
      // turn.
      const late = connect(tableId, reza);
      const picture = await late.waitFor(isGame);
      expect(picture.seq).toBe(0);
      expect(picture.events).toEqual([]);
      expect(picture.turn).toEqual(first.turn);

      // The first play.
      await act(seated[first.turn[0]!.seat]!, 0);
      const second = await step(seated[0]!, 1);
      if (game === "hokm") {
        // The Hakem named the trump, and the last 4 and 4 cards came in
        // the same step: the scene of the trump, then two rounds.
        expect(dealsIn(second).map((deal) => deal.count)).toEqual([4, 4]);
        expectTime(second, TRUMP_MS + dealMs(2, SCENE) + limit);
        // The play after it is a plain step: a turn is a turn.
        await act(seated[second.turn[0]!.seat]!, 1);
        const third = await step(seated[0]!, 2);
        expect(dealsIn(third)).toEqual([]);
        expectTime(third, limit);
        return;
      }
      // Nothing was dealt in it: a turn is a turn.
      expect(dealsIn(second)).toEqual([]);
      expectTime(second, limit);
      if (game !== "charbarg") return;

      // Charbarg: when the hands are empty, 4 new cards go to each
      // seat, in the step of the last card. The next turn waits again.
      let last = second;
      while (dealsIn(last).length === 0) {
        expect(last.seq).toBeLessThan(4 * people);
        await act(seated[last.turn[0]!.seat]!, last.seq);
        last = await step(seated[0]!, last.seq + 1);
      }
      expect(last.seq).toBe(4 * people);
      expect(dealsIn(last).map((deal) => deal.count)).toEqual([4]);
      for (const socket of everyone) {
        const message = await step(socket, last.seq);
        expect(message.turn).toEqual(last.turn);
        expectTime(message, dealMs(1, SCENE) + limit);
      }
    },
    60_000,
  );

  it("makes a bot wait for the deal before it plays", async () => {
    // One person, and bots on the other seats. A bot plays first at
    // most tables. Open tables until one is so.
    for (let tries = 1; ; tries += 1) {
      expect(tries).toBeLessThanOrEqual(25);
      const tableId = (
        await ali.ok(API.createTable, {
          ...table(game, people),
          name: `Table ${tries}`,
        })
      ).table.id;
      const socket = connect(tableId, ali);
      await socket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      const first = await step(socket, 0);
      const [turn] = first.turn;
      if (turn!.seat !== viewOf(first).viewer) {
        // A bot has no clock to show, and it plays with no wait of its
        // own in this test. So what it waits is the deal.
        expect(turn!.deadline).toBeNull();
        const next = await step(socket, 1);
        expect(next.now - first.now).toBeGreaterThanOrEqual(
          dealMs(rounds, SCENE) - 5,
        );
        return;
      }
      // The person plays first here. Leave, and try again.
      await socket.close();
      await ali.ok(API.leaveTable, undefined, { tableId });
    }
  }, 120_000);
});
