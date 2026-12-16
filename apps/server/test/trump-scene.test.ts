import {
  API,
  type CreateTableRequest,
  TRUMP_SCENE,
  trumpSceneMs,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultGames } from "../src/tables/registry.ts";
import { TIMING } from "../src/timing.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type GameMessage = Extract<TableSocket["messages"][number], { type: "game" }>;
/** The parts of a view of Hokm or Shelem that these tests read. */
interface View {
  viewer: number | "spectator";
  trump: string | null;
  hakem?: number;
  declarer?: number | null;
  legalActions: { type: string; from?: unknown[]; count?: number }[];
}
interface TrumpChosen {
  type: "trumpChosen";
  seat: number;
  suit: string;
}

/** The scene of these tests: shorter than the real one, and not zero. */
const SCENE = { shownMs: 400, moveMs: 200 };
const SCENE_MS = 600;
/** The shortest turn timer a table can have. No test waits for it. */
const TURN_SECONDS = 5;
/** The limit of a turn at a table with no turn timer. */
const IDLE_SECONDS = 300;

const table = (game: "hokm" | "shelem"): CreateTableRequest => ({
  game,
  variant: null,
  name: "Game night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
});

/**
 * The trump is chosen: the page shows the suit in the middle of the
 * cloth, then moves it to its corner. These tests use the real games
 * and their bots. Every other wait for people is zero, so a wait that
 * is seen here is the scene.
 */
describe.each(["hokm", "shelem"] as const)(
  "the scene of the trump in %s",
  (game) => {
    let server: TestServer;
    let ali: Client;
    let sockets: TableSocket[];

    beforeEach(async () => {
      server = await startTestServer({
        games: defaultGames({
          afterTrickMs: 0,
          afterHandMs: 0,
          hakemSearch: { startMs: 0, cardMs: 0, doneMs: 0 },
          shelemAllPassed: { callsMs: 0, noteMs: 0 },
          trumpScene: SCENE,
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
    const trumpIn = (message: GameMessage) =>
      (message.events as { type: string }[]).find(
        (event) => event.type === "trumpChosen",
      ) as TrumpChosen | undefined;
    const hasTrump = (m: TableSocket["messages"][number]): m is GameMessage =>
      isGame(m) && trumpIn(m) !== undefined;

    /** Send the first thing this person may do in their newest picture. */
    const act = (socket: TableSocket) => {
      const newest = socket.last("game")!;
      const [legal] = viewOf(newest).legalActions;
      if (legal === undefined) return false;
      socket.send({
        type: "action",
        id: `seq-${newest.seq}`,
        gameId: newest.gameId,
        seq: newest.seq,
        // Shelem lists the cards to choose from: put the first ones down.
        action:
          legal.type === "discard"
            ? { type: "discard", cards: legal.from!.slice(0, legal.count) }
            : legal,
      });
      return true;
    };

    /**
     * Play for a person until the step in which the trump is chosen.
     * That step is not answered: the test looks at it first.
     */
    const playToTrump = async (socket: TableSocket) => {
      let answered = -1;
      for (;;) {
        await socket.waitFor(
          (m) =>
            isGame(m) &&
            m.seq > answered &&
            (hasTrump(m) || viewOf(m).legalActions.length > 0),
          20_000,
        );
        if (socket.messages.some(hasTrump)) return;
        answered = socket.last("game")!.seq;
        act(socket);
      }
    };
    const trumpStep = (socket: TableSocket) => socket.messages.find(hasTrump)!;

    it("uses the numbers that the page uses", () => {
      expect(TIMING.trumpScene).toBe(TRUMP_SCENE);
      expect(TRUMP_SCENE).toEqual({ shownMs: 1700, moveMs: 800 });
      expect(trumpSceneMs()).toBe(2500);
      expect(trumpSceneMs(SCENE)).toBe(SCENE_MS);
    });

    it.each([
      { title: "the turn timer", turnSeconds: TURN_SECONDS },
      { title: "the long clock of a table with no timer", turnSeconds: null },
    ])(
      "starts $title of the next turn after the scene",
      async ({ turnSeconds }) => {
        const limit = (turnSeconds ?? IDLE_SECONDS) * 1000;
        const tableId = (
          await ali.ok(API.createTable, { ...table(game), turnSeconds })
        ).table.id;
        // Four people play, so a person chooses the trump and a person
        // plays next. A fifth one watches.
        const seated = [connect(tableId, ali)];
        for (const [index, name] of ["Sara", "Omid", "Mina"].entries()) {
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
        await Promise.all(seated.map(playToTrump));
        await watcher.waitFor(hasTrump);

        const step = trumpStep(seated[0]!);
        const chosen = trumpIn(step)!;
        // Who plays after the trump: the Hakem leads in Hokm. In Shelem
        // the first card of the declarer made the trump, so the next
        // seat plays.
        const next = game === "hokm" ? chosen.seat : (chosen.seat + 1) % 4;
        for (const socket of everyone) {
          // Everyone gets the same step, the watcher too: the suit and
          // the seat that chose it, and when the next turn ends.
          const message = trumpStep(socket);
          expect(message.seq).toBe(step.seq);
          expect(trumpIn(message)).toEqual(chosen);
          expect(viewOf(message).trump).toBe(chosen.suit);
          expect(
            game === "hokm" ? viewOf(message).hakem : viewOf(message).declarer,
          ).toBe(chosen.seat);
          expect(message.turn).toEqual(step.turn);
          expect(message.turn.map((turn) => turn.seat)).toEqual([next]);
          // The scene, then a whole turn. A clock starts a moment
          // before its message is built, so a little less is left.
          const time = message.turn[0]!.deadline! - message.now;
          expect(time).toBeLessThanOrEqual(SCENE_MS + limit);
          expect(time).toBeGreaterThan(SCENE_MS + limit - 100);
        }
        expect(seated.map((s) => viewOf(trumpStep(s)).viewer)).toEqual([
          0, 1, 2, 3,
        ]);
        expect(viewOf(trumpStep(watcher)).viewer).toBe("spectator");

        // The turn before was a plain turn: no scene before the choice.
        const before = seated[0]!.messages
          .filter(isGame)
          .find((m) => m.seq === step.seq - 1)!;
        const timeBefore = before.turn[0]!.deadline! - before.now;
        expect(timeBefore).toBeLessThanOrEqual(limit);

        // A person who opens the table in the middle of the scene gets
        // no events. The picture holds the suit and who chose it, and
        // the same end of the turn.
        const late = connect(tableId, reza);
        const picture = await late.waitFor(isGame);
        expect(picture.seq).toBe(step.seq);
        expect(picture.events).toEqual([]);
        expect(viewOf(picture).trump).toBe(chosen.suit);
        expect(picture.turn).toEqual(step.turn);

        // The play after it is a plain step again: a turn is a turn.
        expect(act(seated[next]!)).toBe(true);
        const after = await seated[0]!.waitFor(
          (m): m is GameMessage => isGame(m) && m.seq === step.seq + 1,
        );
        expect(trumpIn(after)).toBeUndefined();
        const timeAfter = after.turn[0]!.deadline! - after.now;
        expect(timeAfter).toBeLessThanOrEqual(limit);
        expect(timeAfter).toBeGreaterThan(limit - 100);
      },
      60_000,
    );

    it("makes a bot wait for the scene before it plays", async () => {
      // One person and three bots. A bot plays after the trump at most
      // tables: in Hokm when a bot is the Hakem, in Shelem when the seat
      // after the declarer is a bot. Open tables until one is so.
      for (let tries = 1; ; tries += 1) {
        expect(tries).toBeLessThanOrEqual(25);
        const tableId = (
          await ali.ok(API.createTable, {
            ...table(game),
            name: `Table ${tries}`,
          })
        ).table.id;
        const socket = connect(tableId, ali);
        await socket.waitFor((m) => m.type === "table");
        await ali.ok(API.startGame, undefined, { tableId });
        await playToTrump(socket);
        const step = trumpStep(socket);
        const seat = viewOf(step).viewer;
        const [turn] = step.turn;
        if (turn!.seat !== seat) {
          // A bot has no clock to show, and it plays with no wait of
          // its own in this test. So what it waits is the scene.
          expect(turn!.deadline).toBeNull();
          const next = await socket.waitFor(
            (m): m is GameMessage => isGame(m) && m.seq === step.seq + 1,
          );
          expect(next.now - step.now).toBeGreaterThanOrEqual(SCENE_MS - 5);
          return;
        }
        // The person plays after the trump here. Leave, and try again.
        await socket.close();
        await ali.ok(API.leaveTable, undefined, { tableId });
      }
    }, 120_000);
  },
);
