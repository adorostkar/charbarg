import type { GameId } from "@charbarg/protocol";
import { describe, expect, it } from "vitest";
import type { GameRow, GameSeatRow } from "../src/db/schema.ts";
import { mayMarkPaid, owedTo } from "../src/records/accounts.ts";
import {
  type EndedGame,
  type EndedSeat,
  type Finish,
  readEndedGame,
  sideOf,
  UnreadableGame,
} from "../src/records/ended-game.ts";
import {
  linesOf,
  type Outcome,
  type Owed,
  resultsOf,
} from "../src/records/rules.ts";

/**
 * A seat in short: the name of its person, or "bot".
 * - "Ali": Ali played to the end.
 * - "Ali+bot": Ali left and a bot took over.
 * - "Ali+left": Ali left a table with no bots.
 * - "bot": a bot held the seat from the start.
 */
type SeatText = string;

function seats(game: GameId, texts: SeatText[]): EndedSeat[] {
  return texts.map((text, seat) => {
    const [name, how] = text.split("+");
    return {
      seat,
      side: sideOf(game, texts.length, seat),
      userId: name === "bot" ? null : name!,
      playedBy:
        name === "bot" || how === "bot"
          ? "bot"
          : how === "left"
            ? "auto"
            : "person",
      left: how !== undefined,
    };
  });
}

function ended(
  game: GameId,
  texts: SeatText[],
  finish: Finish,
  more: Partial<EndedGame> = {},
): EndedGame {
  return {
    id: "g1",
    tableId: "t1",
    game,
    stake: 2000,
    reason: finish.kind === "none" ? "player_left" : "finished",
    endedAt: 1000,
    seats: seats(game, texts),
    finish,
    ...more,
  };
}

const won = (winner: number, score = [7, 3]): Finish => ({
  kind: "sides",
  winner,
  score,
});
const none: Finish = { kind: "none" };
/** "Ali>Sara": Ali owes Sara the stake. */
const owes = (texts: string[], amount = 2000): Owed[] =>
  texts.map((text) => {
    const [from, to] = text.split(">");
    return { from: from!, to: to!, amount };
  });
const four = ["Ali", "Babak", "Shirin", "Mina"];

interface Case {
  name: string;
  game: EndedGame;
  lines: string[];
  /** The outcome of each person. A person who is not named did not play. */
  outcomes: Record<string, Outcome>;
}

const cases: Case[] = [
  {
    name: "two teams of two: seats 0 and 2 win",
    game: ended("hokm", four, won(0)),
    lines: ["Babak>Ali", "Mina>Shirin"],
    outcomes: { Ali: "won", Shirin: "won", Babak: "lost", Mina: "lost" },
  },
  {
    name: "two teams of two: seats 1 and 3 win, with the same pairs",
    game: ended("hokm", four, won(1, [5, 7])),
    lines: ["Ali>Babak", "Shirin>Mina"],
    outcomes: { Ali: "lost", Shirin: "lost", Babak: "won", Mina: "won" },
  },
  {
    name: "Shelem and Spades follow the same rule",
    game: ended("shelem", four, won(0, [1180, 870])),
    lines: ["Babak>Ali", "Mina>Shirin"],
    outcomes: { Ali: "won", Shirin: "won", Babak: "lost", Mina: "lost" },
  },
  {
    name: "Charbarg with four players is two teams",
    game: ended("charbarg", four, won(1, [48, 62])),
    lines: ["Ali>Babak", "Shirin>Mina"],
    outcomes: { Ali: "lost", Shirin: "lost", Babak: "won", Mina: "won" },
  },
  {
    name: "Charbarg with two players: the loser owes the winner",
    game: ended("charbarg", ["Ali", "Leila"], won(1, [48, 62])),
    lines: ["Ali>Leila"],
    outcomes: { Ali: "lost", Leila: "won" },
  },
  {
    name: "three players each alone: both losers owe the winner",
    game: ended("charbarg", ["Ali", "Leila", "Omid"], won(2, [40, 51, 63])),
    lines: ["Ali>Omid", "Leila>Omid"],
    outcomes: { Ali: "lost", Leila: "lost", Omid: "won" },
  },
  {
    name: "a stake of zero: the game counts, and nobody owes anything",
    game: ended("hokm", four, won(0), { stake: 0 }),
    lines: [],
    outcomes: { Ali: "won", Shirin: "won", Babak: "lost", Mina: "lost" },
  },
  {
    name: "a bot took over for a loser: the result counts for the person",
    game: ended("hokm", ["Ali", "Babak+bot", "Shirin", "Mina"], won(0)),
    lines: ["Babak>Ali", "Mina>Shirin"],
    outcomes: { Ali: "won", Shirin: "won", Babak: "lost", Mina: "lost" },
  },
  {
    name: "a bot took over for a winner: the person is still owed",
    game: ended("hokm", ["Ali+bot", "Babak", "Shirin", "Mina"], won(0)),
    lines: ["Babak>Ali", "Mina>Shirin"],
    outcomes: { Ali: "won", Shirin: "won", Babak: "lost", Mina: "lost" },
  },
  {
    name: "a bot from the start owes nothing and is owed nothing",
    game: ended("hokm", ["Ali", "bot", "Shirin", "Mina"], won(0)),
    lines: ["Mina>Shirin"],
    outcomes: { Ali: "won", Shirin: "won", Mina: "lost" },
  },
  {
    name: "two people against two bots: nothing is owed",
    game: ended("hokm", ["Ali", "bot", "Shirin", "bot"], won(1, [2, 7])),
    lines: [],
    outcomes: { Ali: "lost", Shirin: "lost" },
  },
  {
    name: "one person and a bot on each side: the two people settle",
    game: ended("hokm", ["Ali", "Babak", "bot", "bot"], won(1, [2, 7])),
    lines: ["Ali>Babak"],
    outcomes: { Ali: "lost", Babak: "won" },
  },
  {
    name: "a player left a table with no bots: they owe each opponent",
    game: ended("hokm", ["Ali", "Babak", "Shirin", "Mina+left"], none),
    lines: ["Mina>Ali", "Mina>Shirin"],
    outcomes: { Ali: "won", Shirin: "won", Babak: "even", Mina: "lost" },
  },
  {
    name: "a player left a game of two",
    game: ended("charbarg", ["Ali+left", "Leila"], none),
    lines: ["Ali>Leila"],
    outcomes: { Ali: "lost", Leila: "won" },
  },
  {
    name: "a player left a game of three, each alone",
    game: ended("charbarg", ["Ali", "Leila+left", "Omid"], none),
    lines: ["Leila>Ali", "Leila>Omid"],
    outcomes: { Ali: "won", Leila: "lost", Omid: "won" },
  },
  {
    name: "a player left, with a stake of zero",
    game: ended("hokm", ["Ali", "Babak", "Shirin", "Mina+left"], none, {
      stake: 0,
    }),
    lines: [],
    outcomes: { Ali: "won", Shirin: "won", Babak: "even", Mina: "lost" },
  },
  {
    name: "a match that ended with nobody marked as gone counts for nobody",
    game: ended("hokm", four, none),
    lines: [],
    outcomes: {},
  },
  {
    name: "the table closed: the match counts for nobody",
    game: ended("hokm", ["Ali+bot", "bot", "Shirin+bot", "bot"], none, {
      reason: "table_closed",
    }),
    lines: [],
    outcomes: {},
  },
  {
    // The table host also marks the last person who leaves a table.
    name: "the table closed when the last person left: still for nobody",
    game: ended("hokm", ["Ali+bot", "bot", "Shirin+left", "bot"], none, {
      reason: "table_closed",
    }),
    lines: [],
    outcomes: {},
  },
  {
    name: "a round of 21: for fun, and a round with nothing won is not played",
    game: ended(
      "twenty-one",
      ["Ali", "Sara", "Omid"],
      { kind: "seats", nets: [50, -25, 0] },
      { stake: 0 },
    ),
    lines: [],
    outcomes: { Ali: "won", Sara: "lost" },
  },
  {
    name: "21 never adds a line, whatever the row says about a stake",
    game: ended("twenty-one", ["Ali"], { kind: "seats", nets: [-10] }),
    lines: [],
    outcomes: { Ali: "lost" },
  },
  {
    name: "a hand of poker is not a game of its own",
    game: ended("poker", ["Ali", "Sara"], none, { reason: "finished" }),
    lines: [],
    outcomes: {},
  },
];

describe("the rules for who owes whom", () => {
  it.each(cases)("$name", ({ game, lines, outcomes }) => {
    const sort = (list: Owed[]) =>
      [...list].sort((a, b) =>
        `${a.from}>${a.to}`.localeCompare(`${b.from}>${b.to}`),
      );
    const made = linesOf(game);
    expect(sort(made)).toEqual(sort(owes(lines, game.stake)));

    const results = resultsOf(game);
    expect(
      Object.fromEntries(results.map((r) => [r.userId, r.outcome])),
    ).toEqual(outcomes);

    // What every game must hold, whatever the rule:
    // the money of all players adds up to zero,
    expect(results.reduce((sum, r) => sum + r.net, 0)).toBe(0);
    for (const line of made) {
      // nobody owes themselves, every amount is the stake,
      expect(line.from).not.toBe(line.to);
      expect(line.amount).toBe(game.stake);
      // and everyone in a line has a result, so no money is left out.
      for (const person of [line.from, line.to]) {
        expect(results.map((r) => r.userId)).toContain(person);
      }
    }
    // The money of a person is the sum of their lines.
    for (const result of results) {
      const sum = made.reduce(
        (total, line) =>
          total +
          (line.to === result.userId ? line.amount : 0) -
          (line.from === result.userId ? line.amount : 0),
        0,
      );
      expect(result.net).toBe(sum);
    }
    // No two lines of one game are between the same two people.
    const pairs = made.map((line) => [line.from, line.to].sort().join());
    expect(new Set(pairs).size).toBe(pairs.length);
  });
});

describe("reading an ended game from its rows", () => {
  const row = (changes: Partial<GameRow>): GameRow => ({
    id: "g1",
    table_id: "t1",
    game: "hokm",
    variant: null,
    options: "{}",
    seed: "secret",
    stake: 2000,
    seat_map: "[0,1,2,3]",
    seats: "[]",
    status: "finished",
    end_reason: "finished",
    state: null,
    seq: 80,
    result: JSON.stringify({ winner: 1, score: [4, 7] }),
    started_at: 500,
    ended_at: 1000,
    ...changes,
  });
  const seatRows = (
    people: (string | null)[],
    changes: Record<number, Partial<GameSeatRow>> = {},
  ): GameSeatRow[] =>
    people.map((userId, seat) => ({
      game_id: "g1",
      seat,
      table_seat: seat,
      user_id: userId,
      name: userId ?? "Bot",
      control: userId === null ? "bot" : "person",
      left_at: null,
      ...changes[seat],
    }));

  it("reads a finished Hokm match, with a bot seat and a bot that took over", () => {
    const game = readEndedGame(
      row({}),
      seatRows(["Ali", null, "Shirin", "Mina"], {
        3: { control: "bot", left_at: 900 },
      }).reverse(),
    );
    expect(game).toEqual({
      id: "g1",
      tableId: "t1",
      game: "hokm",
      stake: 2000,
      reason: "finished",
      endedAt: 1000,
      finish: { kind: "sides", winner: 1, score: [4, 7] },
      seats: [
        { seat: 0, side: 0, userId: "Ali", playedBy: "person", left: false },
        { seat: 1, side: 1, userId: null, playedBy: "bot", left: false },
        { seat: 2, side: 0, userId: "Shirin", playedBy: "person", left: false },
        { seat: 3, side: 1, userId: "Mina", playedBy: "bot", left: true },
      ],
    });
    // It holds nothing of the inside of the game.
    expect(JSON.stringify(game)).not.toContain("secret");
  });

  it("reads a Charbarg match of three: every seat is its own side", () => {
    const game = readEndedGame(
      row({
        game: "charbarg",
        seat_map: "[0,2,3]",
        result: JSON.stringify({
          winner: 2,
          winnerSeats: [2],
          score: [40, 51, 63],
        }),
      }),
      seatRows(["Ali", "Leila", "Omid"]),
    );
    expect(game.seats.map((seat) => seat.side)).toEqual([0, 1, 2]);
    expect(game.finish).toEqual({
      kind: "sides",
      winner: 2,
      score: [40, 51, 63],
    });
  });

  it("reads a round of 21 and a match that a player left", () => {
    const round = readEndedGame(
      row({
        game: "twenty-one",
        stake: 0,
        seat_map: "[0,1,2,3,4]",
        result: JSON.stringify({
          seats: [{ stack: 150, net: 50, refill: 0 }, null, null, null, null],
        }),
      }),
      seatRows(["Ali"]),
    );
    expect(round.finish).toEqual({
      kind: "seats",
      nets: [50, null, null, null, null],
    });

    const left = readEndedGame(
      row({ status: "abandoned", end_reason: "player_left", result: null }),
      seatRows(["Ali", "Babak", "Shirin", "Mina"], {
        1: { control: "auto", left_at: 900 },
      }),
    );
    expect(left.finish).toEqual({ kind: "none" });
    expect(left.seats.filter((seat) => seat.left)).toEqual([
      { seat: 1, side: 1, userId: "Babak", playedBy: "auto", left: true },
    ]);
  });

  it.each<[string, Partial<GameRow>]>([
    ["a game in play", { status: "active", end_reason: null, ended_at: null }],
    ["a result of another shape", { result: '{"lastSeat":2,"plays":9}' }],
    ["a finished game with no result", { result: null }],
    ["a result that is not JSON", { result: "{" }],
    ["a winner that is not a side", { result: '{"winner":2,"score":[1,2]}' }],
    ["an end for an unknown reason", { end_reason: "bored" }],
    ["a finished game that says it was abandoned", { status: "abandoned" }],
    [
      "Charbarg winners that are not a side",
      {
        game: "charbarg",
        result: JSON.stringify({
          winner: 0,
          winnerSeats: [0, 1],
          score: [62, 40],
        }),
      },
    ],
  ])("refuses %s", (_name, changes) => {
    expect(() =>
      readEndedGame(row(changes), seatRows(["Ali", "Babak", "Shirin", "Mina"])),
    ).toThrow(UnreadableGame);
  });
});

describe("the account between two people", () => {
  /** "Omid owes Ali 2000" from a game, or "Omid paid Ali 500". */
  const game = (from: string, to: string, amount: number) => ({
    kind: "game" as const,
    from_id: from,
    to_id: to,
    amount,
  });
  const paid = (from: string, to: string, amount: number) => ({
    kind: "payment" as const,
    from_id: from,
    to_id: to,
    amount,
  });
  const lost = game("Omid", "Ali", 2000);

  it.each([
    { name: "no lines", lines: [], owed: 0 },
    { name: "one game lost to me", lines: [lost], owed: 2000 },
    {
      name: "a part payment: the rest stays open",
      lines: [lost, paid("Omid", "Ali", 500)],
      owed: 1500,
    },
    {
      name: "paid in two parts: even",
      lines: [lost, paid("Omid", "Ali", 500), paid("Omid", "Ali", 1500)],
      owed: 0,
    },
    {
      name: "one game each way: even",
      lines: [lost, game("Ali", "Omid", 2000)],
      owed: 0,
    },
    {
      name: "a debt that turned around after a payment",
      lines: [
        lost,
        paid("Omid", "Ali", 2000),
        game("Ali", "Omid", 500),
        game("Ali", "Omid", 500),
      ],
      owed: -1000,
    },
    {
      // A line from a poker table counts like a line from a game.
      name: "a poker table, a match the other way, and a part payment",
      lines: [
        { ...game("Omid", "Ali", 4000), kind: "table" as const },
        game("Ali", "Omid", 2000),
        paid("Omid", "Ali", 500),
      ],
      owed: 1500,
    },
    {
      name: "payments both ways",
      lines: [
        lost,
        game("Ali", "Omid", 3000),
        paid("Ali", "Omid", 1000),
        game("Omid", "Ali", 700),
        paid("Omid", "Ali", 200),
      ],
      owed: 500,
    },
  ])("$name", ({ lines, owed }) => {
    expect(owedTo("Ali", lines)).toBe(owed);
    // The other person sees the same account, turned around.
    expect(owedTo("Omid", lines) + owed).toBe(0);
  });

  it.each([
    { name: "all of it", owed: 2000, amount: 2000, ok: true },
    { name: "a part of it", owed: 2000, amount: 1, ok: true },
    { name: "more than is owed", owed: 2000, amount: 2001, ok: false },
    { name: "when the two are even", owed: 0, amount: 1, ok: false },
    // The wrong person: the one who owes sees a debt below zero.
    { name: "by the one who owes", owed: -2000, amount: 2000, ok: false },
    { name: "nothing", owed: 2000, amount: 0, ok: false },
    { name: "less than nothing", owed: 2000, amount: -5, ok: false },
    { name: "a part of the smallest unit", owed: 2000, amount: 0.5, ok: false },
  ])("marking as paid: $name", ({ owed, amount, ok }) => {
    expect(mayMarkPaid(owed, amount)).toBe(ok);
  });
});
