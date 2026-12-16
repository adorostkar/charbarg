import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultGames } from "../src/tables/registry.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type GameMessage = Extract<TableSocket["messages"][number], { type: "game" }>;
/** The parts of a view that these tests read. */
interface View {
  viewer: number | "spectator";
  legalActions: {
    type: string;
    bid?: unknown;
    from?: unknown[];
    count?: number;
  }[];
}
/** The parts of an event that these tests read. */
interface Event {
  type: string;
  captured?: unknown[];
  sur?: string;
}

/**
 * The waits of these tests: shorter than the real ones, not zero, and
 * each one another number, so a sum says which waits are in it.
 */
const TRICK_MS = 120;
const HAND_MS = 300;
const CAPTURE_MS = 80;
const SUR_MS = 110;
const LAST_CARD_MS = 150;
const COUNT_MS = 310;
/** The shortest turn timer a table can have. No test waits for it. */
const TURN_SECONDS = 5;
/** The limit of a turn at a table with no turn timer. */
const IDLE_SECONDS = 300;

const has = (events: Event[], type: string) =>
  events.some((event) => event.type === type);

/** What a step of Hokm, Shelem or Spades must wait. */
const trickGameWait = (events: Event[]) =>
  (has(events, "trickWon") ? TRICK_MS : 0) +
  (has(events, "handEnded") ? HAND_MS : 0);

/** What a step of Charbarg must wait. */
const charbargWait = (events: Event[]) => {
  const played = events.find((event) => event.type === "cardPlayed");
  const took = (played?.captured?.length ?? 0) > 0;
  const capture = !took ? 0 : played!.sur === "none" ? CAPTURE_MS : SUR_MS;
  return has(events, "handEnded")
    ? (took ? capture : LAST_CARD_MS) + COUNT_MS
    : capture;
};

const GAMES = [
  { game: "hokm", people: 4, wait: trickGameWait },
  { game: "shelem", people: 4, wait: trickGameWait },
  { game: "spades", people: 4, wait: trickGameWait },
  { game: "charbarg", people: 2, wait: charbargWait },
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
 * The end of a trick and the end of a hand: the page holds the trick,
 * then shows the result of the hand. In Charbarg it holds the last card
 * of the hand, then shows the count. These tests use the real games and
 * their bots. Every other wait for people is zero, so a wait that is
 * seen here is one of these.
 */
describe.each(GAMES)(
  "the end of a trick and of a hand in $game",
  ({ game, people, wait }) => {
    let server: TestServer;
    let ali: Client;
    let sockets: TableSocket[];

    beforeEach(async () => {
      server = await startTestServer({
        games: defaultGames({
          afterTrickMs: TRICK_MS,
          afterHandMs: HAND_MS,
          afterCaptureMs: CAPTURE_MS,
          afterSurMs: SUR_MS,
          afterLastCardMs: LAST_CARD_MS,
          afterCountMs: COUNT_MS,
          perShodamLevelMs: 0,
          hakemSearch: { startMs: 0, cardMs: 0, doneMs: 0 },
          shelemAllPassed: { callsMs: 0, noteMs: 0 },
          trumpScene: { shownMs: 0, moveMs: 0 },
          deal: { roundMs: 0, endMs: 0 },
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
    const eventsOf = (message: GameMessage) => message.events as Event[];
    const endsHand = (m: TableSocket["messages"][number]): boolean =>
      isGame(m) && has(eventsOf(m), "handEnded");

    /**
     * Play for a person until the first hand is over: whenever their
     * newest picture lists something they may do, send one of it, the
     * first one but for a bid of Spades.
     */
    const playHand = async (socket: TableSocket) => {
      let answered = -1;
      for (;;) {
        await socket.waitFor(
          (m) =>
            endsHand(m) ||
            (isGame(m) &&
              m.seq > answered &&
              viewOf(m).legalActions.length > 0),
          20_000,
        );
        if (socket.messages.some(endsHand)) return;
        const newest = socket.last("game")!;
        answered = newest.seq;
        const all = viewOf(newest).legalActions;
        // Spades: bid 3 tricks. The first bid on the list is Nil, and
        // two Nils that fail in one team end the match in its first
        // hand: then no turn would come after it.
        const legal = all.find((one) => one.bid === 3) ?? all[0];
        if (legal === undefined) continue;
        socket.send({
          type: "action",
          id: `seq-${newest.seq}`,
          gameId: newest.gameId,
          seq: newest.seq,
          // Shelem lists the cards to choose from: put the first ones
          // down.
          action:
            legal.type === "discard"
              ? { type: "discard", cards: legal.from!.slice(0, legal.count) }
              : legal,
        });
      }
    };
    /** The steps of the first hand, up to the one that ends it. */
    const firstHand = (socket: TableSocket) => {
      const steps = socket.messages.filter(isGame);
      return steps.slice(0, steps.findIndex(endsHand) + 1);
    };

    it.each([
      { title: "the turn timer", turnSeconds: TURN_SECONDS },
      { title: "the long clock of a table with no timer", turnSeconds: null },
    ])(
      "starts $title of the next turn after them",
      async ({ turnSeconds }) => {
        const limit = (turnSeconds ?? IDLE_SECONDS) * 1000;
        const tableId = (
          await ali.ok(API.createTable, {
            ...table(game, people),
            turnSeconds,
          })
        ).table.id;
        // People on every seat, so a person plays after every step and
        // each step says when that turn ends. One more person watches.
        const seated = [connect(tableId, ali)];
        for (const [index, name] of ["Sara", "Omid", "Mina"]
          .slice(0, people - 1)
          .entries()) {
          const { browser } = await server.member(name);
          await browser.ok(API.sitDown, { seat: index + 1 }, { tableId });
          seated.push(connect(tableId, browser));
        }
        const watcher = connect(tableId, (await server.member("Reza")).browser);
        await Promise.all(
          [...seated, watcher].map((s) => s.waitFor((m) => m.type === "table")),
        );
        await ali.ok(API.startGame, undefined, { tableId });
        await Promise.all(seated.map(playHand));
        await watcher.waitFor(endsHand);

        const hand = firstHand(seated[0]!);
        // The match goes on after its first hand, so a turn follows.
        expect(has(eventsOf(hand.at(-1)!), "matchEnded")).toBe(false);
        const kinds = { plain: 0, held: 0, handEnd: 0 };
        for (const step of hand) {
          const events = eventsOf(step);
          const held = wait(events);
          kinds[
            has(events, "handEnded") ? "handEnd" : held > 0 ? "held" : "plain"
          ] += 1;
          // What the step shows, then a whole turn. A clock starts a
          // moment before its message is built, so a little less is
          // left.
          const time = step.turn[0]!.deadline! - step.now;
          expect(time, JSON.stringify(events)).toBeLessThanOrEqual(
            held + limit,
          );
          expect(time, JSON.stringify(events)).toBeGreaterThan(
            held + limit - 100,
          );
          // The watcher is told the same end of the turn.
          const seen = watcher.messages
            .filter(isGame)
            .find((m) => m.seq === step.seq)!;
          expect(seen.turn).toEqual(step.turn);
        }
        // The hand had steps of each kind: plain turns, tricks that
        // were won (in Charbarg: captures), and its end.
        expect(kinds.handEnd).toBe(1);
        expect(kinds.held).toBeGreaterThanOrEqual(game === "charbarg" ? 1 : 6);
        expect(kinds.plain).toBeGreaterThanOrEqual(6);

        // The end of the hand holds both: the last trick and the result
        // (in Charbarg: the last card and the count).
        const end = wait(eventsOf(hand.at(-1)!));
        if (game === "charbarg") {
          expect(end).toBeOneOf([
            LAST_CARD_MS + COUNT_MS,
            CAPTURE_MS + COUNT_MS,
            SUR_MS + COUNT_MS,
          ]);
        } else {
          expect(end).toBe(TRICK_MS + HAND_MS);
        }
      },
      60_000,
    );

    it("makes a bot wait as long before it plays", async () => {
      // One person, and bots on the other seats.
      const tableId = (await ali.ok(API.createTable, table(game, people))).table
        .id;
      const socket = connect(tableId, ali);
      await socket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      await playHand(socket);
      const hand = firstHand(socket);
      const me = viewOf(hand[0]!).viewer;
      let byBots = 0;
      for (const [index, step] of hand.entries()) {
        const held = wait(eventsOf(step));
        const [turn] = step.turn;
        if (held === 0 || turn === undefined || turn.seat === me) continue;
        // A bot has no clock to show, and it plays with no wait of its
        // own in this test. So what it waits is what the step shows.
        byBots += 1;
        expect(turn.deadline).toBeNull();
        // After the end of the hand the bot plays the first card of
        // the next one.
        const next =
          hand[index + 1] ??
          (await socket.waitFor(
            (m): m is GameMessage => isGame(m) && m.seq === step.seq + 1,
            20_000,
          ));
        expect(
          next.now - step.now,
          JSON.stringify(eventsOf(step)),
        ).toBeGreaterThanOrEqual(held - 5);
      }
      expect(byBots).toBeGreaterThanOrEqual(1);
    }, 60_000);
  },
);
