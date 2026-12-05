import { API, type HistoryGame } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { UserRow } from "../src/db/schema.ts";
import { HISTORY_PAGE } from "../src/records/history.ts";
import {
  addEndedGame,
  addPokerVisit,
  addTable,
  botFor,
  gone,
  teamWon,
} from "./helpers/records.ts";
import { type Client, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/**
 * The game history, through the real HTTP calls. The games are written
 * to the database as the table host writes them.
 */
describe("game history", () => {
  let server: TestServer;
  let as: Record<string, Client>;
  let ali: UserRow;
  let sara: UserRow;
  let omid: UserRow;
  let mina: UserRow;

  beforeEach(async () => {
    server = await startTestServer();
    as = { Ali: await server.admin() };
    const made: UserRow[] = [];
    for (const name of ["Sara", "Omid", "Mina"]) {
      const { browser, user } = await server.member(name);
      as[name] = browser;
      made.push(
        await server.db
          .selectFrom("users")
          .selectAll()
          .where("id", "=", user.id)
          .executeTakeFirstOrThrow(),
      );
    }
    ali = await server.db
      .selectFrom("users")
      .selectAll()
      .where("role", "=", "admin")
      .executeTakeFirstOrThrow();
    [sara, omid, mina] = made as [UserRow, UserRow, UserRow];
  });
  afterEach(() => server.close());

  const person = (user: UserRow) => ({
    id: user.id,
    name: user.name,
    guest: false,
  });
  const played = (user: UserRow, side: number) => ({
    user: person(user),
    side,
    playedBy: "person",
  });

  it("lists my games, newest first, with who played, the result and the money", async () => {
    const hokm = await addTable(server.db, ali, { name: "Friday night" });
    const first = await addEndedGame(server.db, hokm, [ali, sara, omid, mina], {
      result: teamWon(0),
      endedAt: 10_000,
    });
    // A bot from the start in seat 1, and a bot that took over for Omid.
    const withBots = await addEndedGame(
      server.db,
      hokm,
      [ali, null, sara, botFor(omid)],
      { result: teamWon(1, 5), endedAt: 20_000 },
    );
    // Charbarg with three players: each one alone.
    const charbarg = await addTable(server.db, sara, {
      game: "charbarg",
      name: "Charbarg for three",
      stake: 500,
      seat_count: 3,
    });
    const three = await addEndedGame(server.db, charbarg, [ali, sara, omid], {
      result: { winner: 2, winnerSeats: [2], score: [40, 51, 63] },
      endedAt: 30_000,
    });
    // Omid, the partner of Ali, left a table with no bots.
    const noBots = await addTable(server.db, ali, {
      name: "No bots",
      bots_allowed: 0,
    });
    const left = await addEndedGame(
      server.db,
      noBots,
      [ali, sara, gone(omid), mina],
      { reason: "player_left", endedAt: 40_000 },
    );
    // What is not in the list: a table that closed in a match, a round
    // of 21, and one hand of poker.
    await addEndedGame(server.db, hokm, [ali, sara, omid, mina], {
      reason: "table_closed",
      endedAt: 50_000,
    });
    const twentyOne = await addTable(server.db, ali, {
      game: "twenty-one",
      stake: 0,
      seat_count: 5,
    });
    await addEndedGame(server.db, twentyOne, [ali, sara], {
      result: { seats: [{ net: 50 }, { net: -25 }, null, null, null] },
      seatMap: [0, 1, 2, 3, 4],
      endedAt: 60_000,
    });
    const poker = await addTable(server.db, omid, {
      game: "poker",
      variant: "holdem",
      name: "Slow Hold'em",
      stake: 10000,
      seat_count: 6,
    });
    await addEndedGame(server.db, poker, [ali, omid], {
      result: {
        seats: [
          { stack: 9000, net: -1000 },
          { stack: 11000, net: 1000 },
        ],
        pots: [],
      },
      endedAt: 65_000,
    });
    // A stay at the poker table: two buy-ins, and less at the end.
    const stay = await addPokerVisit(server.db, poker, ali, {
      buyIns: 2,
      leftWith: 13500,
      leftAt: 70_000,
    });

    const mine = await as.Ali!.ok(API.getHistory);
    expect(mine.next).toBeNull();
    expect(mine.games).toEqual([
      {
        kind: "poker",
        id: stay,
        game: "poker",
        tableName: "Slow Hold'em",
        endedAt: 70_000,
        outcome: "lost",
        net: -6500,
        buyIns: 2,
        boughtIn: 20000,
        leftWith: 13500,
      },
      {
        kind: "match",
        id: left,
        game: "hokm",
        tableName: "No bots",
        endedAt: 40_000,
        // His partner left: Ali neither won nor lost, and owes nothing.
        outcome: "even",
        net: 0,
        stake: 2000,
        reason: "player_left",
        side: 0,
        score: null,
        players: [
          played(ali, 0),
          played(sara, 1),
          { user: person(omid), side: 0, playedBy: "nobody" },
          played(mina, 1),
        ],
      },
      {
        kind: "match",
        id: three,
        game: "charbarg",
        tableName: "Charbarg for three",
        endedAt: 30_000,
        outcome: "lost",
        net: -500,
        stake: 500,
        reason: "finished",
        side: 0,
        score: [40, 51, 63],
        players: [played(ali, 0), played(sara, 1), played(omid, 2)],
      },
      {
        kind: "match",
        id: withBots,
        game: "hokm",
        tableName: "Friday night",
        endedAt: 20_000,
        outcome: "lost",
        // The pair of Ali is the bot in seat 1: nothing is owed.
        net: 0,
        stake: 2000,
        reason: "finished",
        side: 0,
        score: [5, 7],
        players: [
          played(ali, 0),
          { user: null, side: 1, playedBy: "bot" },
          played(sara, 0),
          { user: person(omid), side: 1, playedBy: "bot" },
        ],
      },
      {
        kind: "match",
        id: first,
        game: "hokm",
        tableName: "Friday night",
        endedAt: 10_000,
        outcome: "won",
        net: 2000,
        stake: 2000,
        reason: "finished",
        side: 0,
        score: [7, 3],
        players: [
          played(ali, 0),
          played(sara, 1),
          played(omid, 0),
          played(mina, 1),
        ],
      },
    ]);

    // Omid sees the same games from his seat.
    const his = (await as.Omid!.ok(API.getHistory)).games;
    expect(his.map((game) => [game.id, game.outcome, game.net])).toEqual([
      [left, "lost", -4000],
      [three, "won", 1000],
      [withBots, "won", 2000],
      [first, "won", 2000],
    ]);

    // For everyone, the money of the matches is the money of the accounts.
    let site = 0;
    for (const name of Object.keys(as)) {
      const games = (await as[name]!.ok(API.getHistory)).games;
      const sum = games
        .filter((game) => game.kind === "match")
        .reduce((total, game) => total + game.net, 0);
      expect((await as[name]!.ok(API.getAccounts)).net).toBe(sum);
      site += sum;
    }
    expect(site).toBe(0);
  });

  it("gives a long list in parts, with no game twice and none left out", async () => {
    const hokm = await addTable(server.db, ali);
    const poker = await addTable(server.db, ali, {
      game: "poker",
      variant: "holdem",
      stake: 10000,
    });
    const expected: string[] = [];
    // 45 matches and 5 poker stays. Many end at the very same moment,
    // also a match and a stay.
    for (let n = 0; n < 45; n++) {
      const endedAt = 1_000_000 + Math.floor(n / 4) * 1000;
      expected.push(
        await addEndedGame(server.db, hokm, [ali, sara, omid, mina], {
          result: teamWon(n % 2 === 0 ? 0 : 1),
          endedAt,
        }),
      );
      if (n % 9 === 0) {
        expected.push(
          await addPokerVisit(server.db, poker, ali, {
            leftWith: 10000 + n,
            leftAt: endedAt,
          }),
        );
      }
    }

    const seen: HistoryGame[] = [];
    const sizes: number[] = [];
    let page = await as.Ali!.ok(API.getHistory);
    for (;;) {
      seen.push(...page.games);
      sizes.push(page.games.length);
      if (page.next === null) break;
      page = await as.Ali!.ok(API.getHistoryBefore, undefined, {
        before: page.next,
      });
    }
    expect(sizes).toEqual([HISTORY_PAGE, HISTORY_PAGE, 10]);
    expect(seen.map((game) => game.id).sort()).toEqual([...expected].sort());
    const times = seen.map((game) => game.endedAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));

    for (const before of ["nonsense", "m.x.y", "q.1.abc", "m.1"]) {
      expect(
        (await as.Ali!.fail(API.getHistoryBefore, undefined, { before })).code,
      ).toBe("bad_request");
    }
    // A place after the last game: an empty part, and no more.
    expect(
      await as.Ali!.ok(API.getHistoryBefore, undefined, { before: "m.1.a" }),
    ).toEqual({ games: [], next: null });
  });

  it("wants a login, and shows a person only their own games", async () => {
    await addEndedGame(
      server.db,
      await addTable(server.db, ali),
      [ali, sara, null, null],
      { result: teamWon(0) },
    );
    expect(await server.client().fail(API.getHistory)).toEqual({
      status: 401,
      code: "unauthorized",
    });
    expect((await as.Ali!.ok(API.getHistory)).games).toHaveLength(1);
    expect(await as.Mina!.ok(API.getHistory)).toEqual({
      games: [],
      next: null,
    });
  });
});
