import { GAME_RULES } from "@charbarg/protocol";
import type { EndedGame, EndedSeat } from "./ended-game.ts";

/*
 * The rules that turn a game that is over into who owes whom, and into
 * won and lost for the stats. They are plain functions of the facts of
 * the game, so the same game always gives the same lines.
 *
 * Each rule that may change has its own function, marked RULE. To change
 * a rule, change that one function.
 */

/** One line from a game: `from` owes `amount` to `to`. */
export interface Owed {
  from: string;
  to: string;
  amount: number;
}

export type Outcome = "won" | "lost" | "even";

/** What a game was for one person: one played game in the stats. */
export interface PlayerResult {
  userId: string;
  seat: number;
  side: number;
  outcome: Outcome;
  /** The money of this game for this person: the sum of their lines. */
  net: number;
}

/**
 * RULE. The stake is one fixed amount per player per match: the stake of
 * the table. Only Hokm, Shelem, Spades and Charbarg have it. 21 is for
 * fun, and a hand of poker is not settled by itself.
 */
export function stakeOf(game: Pick<EndedGame, "game" | "stake">): number {
  return GAME_RULES[game.game].stake === "match" ? game.stake : 0;
}

/**
 * RULE. The person a seat counts for. When a bot took over for a person
 * who left, the result still counts for that person. A seat that a bot
 * held from the start counts for nobody: it owes nothing and is owed
 * nothing.
 */
export function personOf(seat: EndedSeat): string | null {
  return seat.userId;
}

/**
 * RULE. The winner that one loser owes the stake to. Each loser owes
 * the stake to one winner.
 * - Two teams of two: the seats settle in fixed pairs, 0 with 1 and 2
 *   with 3. So the same two people settle with each other whoever wins.
 * - One winner (two players, or three players each alone): every loser
 *   owes the winner.
 */
export function winnerOwedBy(
  loser: EndedSeat,
  winners: EndedSeat[],
): EndedSeat | null {
  if (winners.length === 1) return winners[0]!;
  return winners.find((winner) => winner.seat === (loser.seat ^ 1)) ?? null;
}

/**
 * RULE. A player who leaves a match at a table with no bots ends the
 * match. The one who left owes the stake to each player of the other
 * sides. Their partner owes nothing.
 */
export function owedByLeaver(leaver: EndedSeat, seats: EndedSeat[]) {
  return seats.filter((seat) => seat.side !== leaver.side && !seat.left);
}

/** The result of one stay of a person at a poker table, in money. */
export interface PokerStay {
  userId: string;
  boughtIn: number;
  leftWith: number;
}

/**
 * RULE, NOT DECIDED YET. How the results of a poker table become who
 * owes whom. Until it is decided, a poker table adds no lines. When it
 * is, this function gets the stays of one closed table and gives the
 * lines, and the caller writes them to `account_lines`.
 */
export function pokerLines(stays: PokerStay[]): Owed[] {
  void stays;
  return [];
}

/** The seats of people who left a match that ended because of it. */
function leavers(game: EndedGame): EndedSeat[] {
  if (game.reason !== "player_left") return [];
  return game.seats.filter((seat) => seat.left && personOf(seat) !== null);
}

/** Who owes whom from one game. The amounts of all lines are above 0. */
export function linesOf(game: EndedGame): Owed[] {
  const amount = stakeOf(game);
  if (amount <= 0) return [];
  const lines: Owed[] = [];
  const add = (from: EndedSeat, to: EndedSeat) => {
    const debtor = personOf(from);
    const creditor = personOf(to);
    if (debtor === null || creditor === null || debtor === creditor) return;
    lines.push({ from: debtor, to: creditor, amount });
  };
  if (game.finish.kind === "sides") {
    const { winner } = game.finish;
    const winners = game.seats.filter((seat) => seat.side === winner);
    for (const loser of game.seats) {
      if (loser.side === winner) continue;
      const owed = winnerOwedBy(loser, winners);
      if (owed) add(loser, owed);
    }
  }
  for (const leaver of leavers(game)) {
    for (const other of owedByLeaver(leaver, game.seats)) add(leaver, other);
  }
  return lines;
}

/**
 * What a game was for each person in it. A game with no entry for a
 * person does not count as played for them.
 *
 * - A match that was played to its end: the people of the winning side
 *   won, the others lost.
 * - A match that ended because a player left: the one who left lost,
 *   the players of the other sides won, the partner neither.
 * - A round of 21: a person who won or lost chips. A round with nothing
 *   won or lost is not counted: the record cannot tell a push from a
 *   round the person sat out.
 * - Anything else (the table closed, a hand of poker): not played.
 */
export function resultsOf(game: EndedGame): PlayerResult[] {
  const outcomes = new Map<number, Outcome>();
  const { finish } = game;
  const left = leavers(game);
  if (finish.kind === "sides") {
    for (const seat of game.seats) {
      outcomes.set(seat.seat, seat.side === finish.winner ? "won" : "lost");
    }
  } else if (finish.kind === "seats") {
    for (const seat of game.seats) {
      const net = finish.nets[seat.seat] ?? 0;
      if (net !== 0) outcomes.set(seat.seat, net > 0 ? "won" : "lost");
    }
  } else if (left.length > 0) {
    const leftSides = new Set(left.map((seat) => seat.side));
    for (const seat of game.seats) {
      outcomes.set(
        seat.seat,
        seat.left ? "lost" : leftSides.has(seat.side) ? "even" : "won",
      );
    }
  }

  const lines = linesOf(game);
  const results: PlayerResult[] = [];
  for (const seat of game.seats) {
    const userId = personOf(seat);
    const outcome = outcomes.get(seat.seat);
    if (userId === null || outcome === undefined) continue;
    const net = lines.reduce(
      (sum, line) =>
        sum +
        (line.to === userId ? line.amount : 0) -
        (line.from === userId ? line.amount : 0),
      0,
    );
    results.push({ userId, seat: seat.seat, side: seat.side, outcome, net });
  }
  return results;
}
