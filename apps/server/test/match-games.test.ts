import {
  type Card,
  CHARBARG_POINTS_TO_WIN,
  type CharbargState,
  type CharbargView,
  type ShelemLegal,
  type ShelemState,
  type ShelemView,
  type SpadesState,
  type SpadesView,
} from "@charbarg/engine";
import { API, type CreateTableRequest, type GameId } from "@charbarg/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultGames, type GameWaits } from "../src/tables/registry.ts";
import { gamesOf, isGame, playFor } from "./helpers/play.ts";
import { watched as watchedGames } from "./helpers/watched.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type Viewer = number | "spectator";

const env = { BOT_DELAY_MS: "0", SEAT_GRACE_SECONDS: "600" };
const SHORT: GameWaits = {
  afterTrickMs: 2,
  afterHandMs: 4,
  afterCaptureMs: 2,
  afterSurMs: 3,
  afterLastCardMs: 1,
  afterCountMs: 4,
  perShodamLevelMs: 5,
  shelemAllPassed: { callsMs: 0, noteMs: 0 },
  trumpScene: { shownMs: 0, moveMs: 0 },
  deal: { roundMs: 0, endMs: 0 },
  hakemSearch: { startMs: 0, cardMs: 0, doneMs: 0 },
  pokerHandEnd: { boardCardMs: 0, showdownMs: 0 },
};
const watched = () => watchedGames(SHORT);
const base: CreateTableRequest = {
  game: "shelem",
  variant: null,
  name: "Game night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 1500,
  options: {},
};

/** One game to play through, and what is special about it. */
interface Match {
  title: string;
  table: Partial<CreateTableRequest> & { game: GameId };
  /** The names at the table seats when the match starts. */
  seats: ("Ali" | "Sara" | "Bot")[];
  /** What a person sends when it is their turn. */
  choose(view: never): unknown;
  /** The cards that this viewer must not learn at this step. */
  hidden(state: never, viewer: Viewer): Card[];
  /** The cards the viewer holds, as the view must show them. */
  ownHand(state: never, seat: number): Card[];
  /** The parts of a view that are the same for everyone. */
  shared: string[];
  /** Events that such a match must have. */
  events: string[];
  checkResult(result: never): void;
}

const others = (hands: Card[][], viewer: Viewer): Card[] =>
  hands.flatMap((hand, seat) => (seat === viewer ? [] : hand));

const shelemMatch: Match = {
  title: "Shelem, with the settings of the table",
  table: {
    game: "shelem",
    options: { strictMode: true, triplePenalty: false },
  },
  seats: ["Ali", "Bot", "Sara", "Bot"],
  // Ali bids in the first hand, so that a person wins a bidding, takes
  // the widow and puts four cards down. After that both people pass.
  choose(view: ShelemView) {
    const legal = view.legalActions;
    const bidding = view.phase === "bidding";
    const pick: ShelemLegal =
      bidding && view.viewer === 0 && view.handNumber === 1
        ? legal[0]!
        : legal.at(-1)!;
    return pick.type === "discard"
      ? { type: "discard", cards: pick.from.slice(0, pick.count) }
      : pick;
  },
  hidden: (state: ShelemState, viewer) => [
    ...others(state.hands, viewer),
    // The widow lies face down for everyone, until the declarer takes it.
    ...state.widow,
    // The cards put down are known to the declarer only.
    ...(viewer === state.declarer ? [] : state.discard),
  ],
  ownHand: (state: ShelemState, seat) => state.hands[seat]!,
  shared: [
    "options",
    "phase",
    "handNumber",
    "dealer",
    "turn",
    "cardCounts",
    "widowCount",
    "discardCount",
    "bidding",
    "declarer",
    "bid",
    "trump",
    "trick",
    "completedTricks",
    "tricksWon",
    "trickPoints",
    "score",
  ],
  events: [
    "handStarted",
    "dealt",
    "bid",
    "passed",
    "biddingEnded",
    "widowTaken",
    "discarded",
    "trumpChosen",
    "cardPlayed",
    "trickWon",
    "handEnded",
    "matchEnded",
  ],
  checkResult(result: { winner: number; score: number[] }) {
    expect(result.score[result.winner]).toBeGreaterThan(
      result.score[1 - result.winner]!,
    );
  },
};

const spadesMatch: Match = {
  title: "Spades",
  table: { game: "spades" },
  seats: ["Ali", "Bot", "Sara", "Bot"],
  choose: (view: SpadesView) => view.legalActions[0],
  hidden: (state: SpadesState, viewer) => [
    ...others(state.hands, viewer),
    // A seat that has not looked yet does not know its own cards.
    ...(viewer !== "spectator" && !state.looked[viewer]
      ? state.hands[viewer]!
      : []),
  ],
  ownHand: (state: SpadesState, seat) =>
    state.looked[seat] ? state.hands[seat]! : [],
  shared: [
    "phase",
    "handNumber",
    "dealer",
    "turn",
    "looked",
    "cardCounts",
    "bids",
    "spadesBroken",
    "trick",
    "completedTricks",
    "tricksWon",
    "score",
    "bags",
  ],
  events: [
    "handStarted",
    "dealt",
    "bid",
    "cardPlayed",
    "spadesBroken",
    "trickWon",
    "handEnded",
    "matchEnded",
  ],
  checkResult(result: { winner: number; score: number[] }) {
    expect(result.score[result.winner]).toBeGreaterThan(
      result.score[1 - result.winner]!,
    );
  },
};

const charbargMatch = (seats: Match["seats"]): Match => ({
  title: `Charbarg for ${seats.length}`,
  table: { game: "charbarg", seats: seats.length },
  seats,
  choose: (view: CharbargView) => view.legalActions[0],
  hidden: (state: CharbargState, viewer) => [
    ...others(state.hands, viewer),
    ...state.stock,
  ],
  ownHand: (state: CharbargState, seat) => state.hands[seat]!,
  shared: [
    "phase",
    "handNumber",
    "dealer",
    "turn",
    "sides",
    "cardCounts",
    "table",
    "stockCount",
    "capturedCounts",
    "surs",
    "lastCapturer",
    "score",
  ],
  events: [
    "handStarted",
    "dealt",
    "cardPlayed",
    "tableTaken",
    "handEnded",
    "matchEnded",
  ],
  checkResult(result: {
    winner: number;
    winnerSeats: number[];
    score: number[];
  }) {
    expect(result.score).toHaveLength(seats.length === 4 ? 2 : seats.length);
    expect(result.score[result.winner]).toBeGreaterThanOrEqual(
      CHARBARG_POINTS_TO_WIN,
    );
    expect(Math.max(...result.score)).toBe(result.score[result.winner]);
    // With 4 seats two partners win together.
    expect(result.winnerSeats).toHaveLength(seats.length === 4 ? 2 : 1);
  },
});

const matches: Match[] = [
  shelemMatch,
  spadesMatch,
  charbargMatch(["Ali", "Sara"]),
  charbargMatch(["Ali", "Sara", "Bot"]),
  charbargMatch(["Ali", "Bot", "Sara", "Bot"]),
];

describe("the match games of the site at a table", () => {
  let server: TestServer;
  let sockets: TableSocket[] = [];
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    sockets = [];
    await server.close();
  });

  const connect = (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    return socket;
  };
  /** Open the table of a match and seat Ali and Sara where it says. */
  const seatPeople = async (match: Match) => {
    const ali = await server.admin();
    const sara = (await server.member("Sara")).browser;
    const omid = (await server.member("Omid")).browser;
    const tableId = (await ali.ok(API.createTable, { ...base, ...match.table }))
      .table.id;
    const saraSeat = match.seats.indexOf("Sara");
    await sara.ok(API.sitDown, { seat: saraSeat }, { tableId });
    return { ali, sara, omid, tableId, saraSeat };
  };

  describe.each(matches)("$title", (match) => {
    it("plays a whole match over the sockets, and nobody learns a hidden card", async () => {
      const { games, states } = watched();
      server = await startTestServer({ games, env, listen: true });
      const { ali, sara, omid, tableId, saraSeat } = await seatPeople(match);
      const aliSocket = connect(tableId, ali);
      const saraSocket = connect(tableId, sara);
      const watcher = connect(tableId, omid);
      const everyone = [aliSocket, saraSocket, watcher];
      const viewers: Viewer[] = [0, saraSeat, "spectator"];
      await Promise.all(
        everyone.map((s) => s.waitFor((m) => m.type === "table")),
      );

      // Opening the table tried the settings on a game. Forget that one.
      states.length = 0;
      await ali.ok(API.startGame, undefined, { tableId });
      const sent = await Promise.all([
        playFor(aliSocket, server.advance, match.choose),
        playFor(saraSocket, server.advance, match.choose),
      ]);
      expect(Math.min(...sent)).toBeGreaterThan(10);

      // The match is over for everyone, with the same result.
      const overs = await Promise.all(
        everyone.map((s) => s.waitFor((m) => m.type === "gameOver")),
      );
      const [over] = overs;
      expect(over).toMatchObject({ type: "gameOver", reason: "finished" });
      for (const other of overs) expect(other).toEqual(over);
      const result = over!.result as never;
      match.checkResult(result);
      // What a view lists as allowed is allowed: nothing was refused.
      for (const socket of everyone) {
        expect(socket.messages.filter((m) => m.type === "error")).toEqual([]);
      }

      // The record: the match, who sat where, the stake and the result.
      const row = await server.db
        .selectFrom("games")
        .selectAll()
        .executeTakeFirstOrThrow();
      expect(row).toMatchObject({
        game: match.table.game,
        status: "finished",
        end_reason: "finished",
        stake: 1500,
        state: null,
      });
      expect(JSON.parse(row.options)).toEqual(match.table.options ?? {});
      expect(JSON.parse(row.result!)).toEqual(result);
      const seats = await server.db
        .selectFrom("game_seats")
        .select(["seat", "name", "control"])
        .where("game_id", "=", row.id)
        .orderBy("seat")
        .execute();
      expect(seats).toEqual(
        match.seats.map((name, seat) => ({
          seat,
          name,
          control: name === "Bot" ? "bot" : "person",
        })),
      );
      // The bots are gone again and the people keep their seats.
      const table = (await ali.ok(API.getTable, undefined, { tableId })).table;
      expect(table.status).toBe("waiting");
      expect(table.seats.map((seat) => seat.kind)).toEqual(
        match.seats.map((name) => (name === "Bot" ? "empty" : "person")),
      );

      // Now what each connection was sent, step by step.
      const steps = gamesOf(watcher).length;
      expect(steps).toBe(row.seq + 1);
      expect(states).toHaveLength(steps);
      for (const socket of everyone) {
        // Every step arrived, once, in order.
        expect(gamesOf(socket).map((m) => m.seq)).toEqual(
          Array.from({ length: steps }, (_, seq) => seq),
        );
        // Nothing of the inside of the server.
        for (const text of socket.raw) {
          for (const inside of ['"hands"', '"rng"', '"seed"', row.seed]) {
            expect(text).not.toContain(inside);
          }
        }
      }

      const leaks: string[] = [];
      let sawOwnCards = 0;
      for (let seq = 0; seq < steps; seq++) {
        const state = states[seq] as never;
        const messages = everyone.map((socket) => gamesOf(socket)[seq]!);
        const views = messages.map(
          (m) =>
            m.view as {
              viewer: Viewer;
              hand: Card[];
              legalActions: unknown[];
            } & Record<string, unknown>,
        );
        for (const [index, view] of views.entries()) {
          const viewer = viewers[index]!;
          expect(view.viewer).toBe(viewer);
          // Each player sees their own cards, and a watcher sees none.
          const own =
            viewer === "spectator" ? [] : match.ownHand(state, viewer);
          expect([...view.hand].sort()).toEqual([...own].sort());
          sawOwnCards += view.hand.length;
          // Not one hidden card is in the picture. The list of old hands
          // is left out: its cards are back in the deck.
          const picture = JSON.stringify({ ...view, history: undefined });
          for (const card of match.hidden(state, viewer)) {
            if (picture.includes(`"${card}"`)) {
              leaks.push(`step ${seq}: ${String(viewer)} sees ${card}`);
            }
          }
          // What is public is the same for everyone.
          for (const key of match.shared) {
            expect(view[key], key).toEqual(views[0]![key]);
            expect(view[key], key).not.toBeUndefined();
          }
          // The events of a step are the same for everyone.
          expect(messages[index]!.events).toEqual(messages[0]!.events);
        }
        expect(views[2]!.legalActions).toEqual([]);
        // The events hold no card that is still hidden from a watcher.
        // A step that deals a new hand is left out: it tells the last
        // trick of the old hand, and those cards were dealt again.
        const events = messages[0]!.events as { type: string }[];
        if (!events.some((event) => event.type === "handStarted")) {
          const told = JSON.stringify(events);
          for (const card of match.hidden(state, "spectator")) {
            if (told.includes(`"${card}"`)) {
              leaks.push(`step ${seq}: an event tells ${card}`);
            }
          }
        }
      }
      expect(leaks).toEqual([]);
      // The check above did look at real cards.
      expect(sawOwnCards).toBeGreaterThan(100);

      const told = new Set(
        gamesOf(watcher).flatMap((m) =>
          (m.events as { type: string }[]).map((event) => event.type),
        ),
      );
      for (const type of match.events) expect(told, type).toContain(type);
    }, 90_000);

    it("goes on with a match after a restart of the server", async () => {
      server = await startTestServer({
        games: defaultGames(SHORT),
        env,
        listen: true,
      });
      const { ali, sara, tableId } = await seatPeople(match);
      const before = connect(tableId, ali);
      const saraBefore = connect(tableId, sara);
      await before.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, { tableId });
      // Play some way into the match, then stop the server.
      const far = (m: { seq: number }) => m.seq >= 30;
      await Promise.all([
        playFor(before, server.advance, match.choose, far),
        playFor(saraBefore, server.advance, match.choose, far),
      ]);
      await server.stop();
      const last = before.last("game")!;
      const lastOfSara = saraBefore.last("game")!;

      server = await startTestServer({
        database: server.database,
        games: defaultGames(SHORT),
        env,
        listen: true,
      });
      const again = (old: Client) => {
        const browser = server.client();
        browser.cookie = old.cookie;
        return connect(tableId, browser);
      };
      const after = again(ali);
      const saraAfter = again(sara);
      const first = await after.waitFor(isGame);
      const firstOfSara = await saraAfter.waitFor(isGame);
      // The same match, at the same place or further.
      expect(first.gameId).toBe(last.gameId);
      expect(first.seq).toBeGreaterThanOrEqual(last.seq);
      // If nothing happened in between, each has the same cards as before.
      if (first.seq === last.seq) expect(first.view).toEqual(last.view);
      if (firstOfSara.seq === lastOfSara.seq) {
        expect(firstOfSara.view).toEqual(lastOfSara.view);
      }

      // It is played to the end on the new server.
      await Promise.all([
        playFor(after, server.advance, match.choose),
        playFor(saraAfter, server.advance, match.choose),
      ]);
      const over = await after.waitFor((m) => m.type === "gameOver");
      expect(over).toMatchObject({ gameId: last.gameId, reason: "finished" });
      match.checkResult(over.result as never);
      const rows = await server.db.selectFrom("games").selectAll().execute();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: "finished" });
    }, 90_000);
  });

  it("counts a match that bots played to the end for people who all left", async () => {
    server = await startTestServer({ games: defaultGames(SHORT), env });
    const ali = await server.admin();
    const sara = (await server.member("Sara")).browser;
    // Hokm with a stake: Ali and Sara on the two teams, bots beside them.
    const table = { ...base, game: "hokm" as const, stake: 1500 };
    const tableId = (await ali.ok(API.createTable, table)).table.id;
    await sara.ok(API.sitDown, { seat: 1 }, { tableId });
    await ali.ok(API.startGame, undefined, { tableId });
    const { id: gameId } = await server.db
      .selectFrom("games")
      .select("id")
      .executeTakeFirstOrThrow();

    // Sara leaves, then Ali: nobody is left. The match is not lost.
    await sara.ok(API.leaveTable, undefined, { tableId });
    await ali.ok(API.leaveTable, undefined, { tableId });
    await vi.waitFor(
      async () =>
        expect(
          (await ali.fail(API.getTable, undefined, { tableId })).code,
        ).toBe("not_found"),
      { timeout: 60_000, interval: 100 },
    );

    // One of the two owes the other the stake, as after any match.
    const slip = await ali.ok(API.getGameAccounts, undefined, { gameId });
    expect(slip).toMatchObject({
      gameId,
      game: "hokm",
      stake: 1500,
      reason: "finished",
      leftBy: null,
    });
    expect(slip.lines).toHaveLength(1);
    expect(slip.lines[0]!.amount).toBe(1500);
    expect([slip.lines[0]!.from.name, slip.lines[0]!.to.name].sort()).toEqual([
      "Ali",
      "Sara",
    ]);
    // Both have it in their history, one as won and one as lost.
    const mine = (await ali.ok(API.getHistory)).games;
    const hers = (await sara.ok(API.getHistory)).games;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: gameId, reason: "finished" });
    expect([mine[0]!.outcome, hers[0]!.outcome].sort()).toEqual([
      "lost",
      "won",
    ]);
    expect(mine[0]!.net + hers[0]!.net).toBe(0);
    expect(Math.abs(mine[0]!.net)).toBe(1500);
  }, 90_000);

  it("records a Charbarg match that a player stopped with per shodam, like any match that was won", async () => {
    // The cards repeat on this server, and the two people always choose
    // the same way. So the matches of this table are the same in every
    // run: one of the first is stopped with "per shodam".
    server = await startTestServer({
      games: defaultGames(SHORT),
      env: {
        ...env,
        TEST_DEAL_SEED: "per-shodam",
        PUBLIC_URL: "http://localhost:3000",
      },
      listen: true,
    });
    const ali = await server.admin();
    const sara = (await server.member("Sara")).browser;
    const table = {
      ...base,
      game: "charbarg" as const,
      botsAllowed: false,
      stake: 1500,
      seats: 2,
    };
    const tableId = (await ali.ok(API.createTable, table)).table.id;
    await sara.ok(API.sitDown, { seat: 1 }, { tableId });
    // Each says "per shodam" as soon as the rules allow it.
    const choose = (view: CharbargView) =>
      view.legalActions.find((action) => action.perShodam) ??
      view.legalActions[0]!;
    type Over = {
      gameId: string;
      result: { winner: number; score: number[]; stoppedBy?: number };
    };
    const matches: Over[] = [];
    for (let match = 0; match < 12; match++) {
      const pages = [connect(tableId, ali), connect(tableId, sara)];
      await Promise.all(pages.map((p) => p.waitFor((m) => m.type === "table")));
      await ali.ok(API.startGame, undefined, { tableId });
      await Promise.all(
        pages.map((page) =>
          playFor(page, (ms) => server.advance(ms), choose as never),
        ),
      );
      const over = pages[0]!.last("gameOver")!;
      expect(over.reason).toBe("finished");
      matches.push(over as unknown as Over);
      await Promise.all(pages.map((page) => page.close()));
      sockets = [];
      if (matches.at(-1)!.result.stoppedBy !== undefined) break;
    }
    const stopped = matches.at(-1)!;
    // The match was stopped: the result says by which seat, and the
    // step before the end was the "per shodam" with a winner.
    expect(stopped.result.stoppedBy).toBeOneOf([0, 1]);
    const { winner, score } = stopped.result;
    expect(score[winner]).toBeGreaterThanOrEqual(CHARBARG_POINTS_TO_WIN);
    expect(score[winner]).toBeGreaterThan(score[1 - winner]!);
    const row = await server.db
      .selectFrom("games")
      .select(["status", "end_reason", "result"])
      .where("id", "=", stopped.gameId)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({ status: "finished", end_reason: "finished" });
    expect(JSON.parse(row.result!)).toEqual(stopped.result);

    // Who owes whom: the loser owes the winner the stake, as after a
    // match that was played to the last card.
    const people = [
      { browser: ali, name: "Ali" },
      { browser: sara, name: "Sara" },
    ];
    const won = people[winner]!;
    const lost = people[1 - winner]!;
    const slip = await ali.ok(API.getGameAccounts, undefined, {
      gameId: stopped.gameId,
    });
    expect(slip).toMatchObject({
      game: "charbarg",
      stake: 1500,
      reason: "finished",
      leftBy: null,
      lines: [
        { from: { name: lost.name }, to: { name: won.name }, amount: 1500 },
      ],
    });
    // The history of both: the newest game, won and lost, with the score.
    const [hers] = (await won.browser.ok(API.getHistory)).games;
    const [his] = (await lost.browser.ok(API.getHistory)).games;
    expect(hers).toMatchObject({
      id: stopped.gameId,
      game: "charbarg",
      outcome: "won",
      net: 1500,
      reason: "finished",
      side: winner,
      score,
    });
    expect(his).toMatchObject({
      id: stopped.gameId,
      outcome: "lost",
      net: -1500,
      side: 1 - winner,
      score,
    });
    // The stats count every match of the table, the stopped one too.
    const wins = [0, 1].map(
      (side) => matches.filter((m) => m.result.winner === side).length,
    );
    const board = await ali.ok(API.getLeaderboard, undefined, {
      game: "charbarg",
    });
    for (const [side, person] of people.entries()) {
      const mine = board.rows.find((r) => r.user.name === person.name)!;
      expect(mine.totals).toMatchObject({
        played: matches.length,
        won: wins[side],
        net: (wins[side]! - wins[1 - side]!) * 1500,
      });
      const stats = await person.browser.ok(API.getStats);
      expect(stats.games.charbarg).toMatchObject({
        played: matches.length,
        won: wins[side],
      });
    }
  }, 120_000);

  it("lets only the declarer of Shelem see the cards put down", async () => {
    const { games, states } = watched();
    server = await startTestServer({ games, env, listen: true });
    const { ali, sara, tableId } = await seatPeople(shelemMatch);
    const aliSocket = connect(tableId, ali);
    const saraSocket = connect(tableId, sara);
    await aliSocket.waitFor((m) => m.type === "table");
    await saraSocket.waitFor((m) => m.type === "table");
    states.length = 0;
    await ali.ok(API.startGame, undefined, { tableId });
    // Until the first trick of the first hand is won.
    const trickWon = (m: { events: unknown[] }) =>
      (m.events as { type: string }[]).some((e) => e.type === "trickWon");
    await Promise.all([
      playFor(aliSocket, server.advance, shelemMatch.choose, trickWon),
      playFor(saraSocket, server.advance, shelemMatch.choose, trickWon),
    ]);
    const mine = gamesOf(aliSocket).map((m) => m.view as ShelemView);
    const hers = gamesOf(saraSocket).map((m) => m.view as ShelemView);
    // Ali won the bidding, took the widow and put four cards down.
    const put = mine.findIndex((view) => view.discardCount === 4);
    expect(put).toBeGreaterThan(0);
    expect(mine[put]!.declarer).toBe(0);
    expect(mine[put - 1]!.phase).toBe("discard");
    expect(mine[put - 1]!.hand).toHaveLength(16);
    expect(mine[put]!.hand).toHaveLength(12);
    expect(mine[put]!.discard).toHaveLength(4);
    expect(mine[put]!.discard).toEqual((states[put] as ShelemState).discard);
    // His partner knows that he did, and not which cards.
    expect(hers[put]!.discardCount).toBe(4);
    expect(hers[put]!.discard).toEqual([]);
    // The settings of the table are the rules of the game.
    expect(mine[0]!.options).toEqual({
      strictMode: true,
      triplePenalty: false,
    });
  }, 60_000);

  it("refuses settings that a game does not have", async () => {
    server = await startTestServer({ games: defaultGames(SHORT), env });
    const ali = await server.admin();
    const refused = async (table: Partial<CreateTableRequest>) => {
      const reply = await ali.raw(API.createTable, { ...base, ...table });
      expect(reply.statusCode).toBe(400);
      return reply.json().error.message as string;
    };
    expect(
      await refused({ game: "shelem", options: { strictMode: "yes" } }),
    ).toContain("strictMode must be true or false");
    expect(await refused({ game: "shelem", options: { blinds: 2 } })).toContain(
      "unknown Shelem option",
    );
    expect(
      await refused({ game: "spades", options: { strictMode: true } }),
    ).toContain("Spades has no options");
    expect(
      await refused({ game: "charbarg", options: { seats: 3 } }),
    ).toContain("Charbarg has no options");
    expect(await server.db.selectFrom("tables").selectAll().execute()).toEqual(
      [],
    );
    // With no settings, Shelem gets its own.
    const { table } = await ali.ok(API.createTable, base);
    await ali.ok(API.startGame, undefined, { tableId: table.id });
    const view = server.lobby.get(table.id)!.game!.view(null) as ShelemView;
    expect(view.options).toEqual({ strictMode: false, triplePenalty: true });
  });
});
