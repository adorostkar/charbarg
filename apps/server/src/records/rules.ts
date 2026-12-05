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

/*
 * Poker. A poker table is settled once, when it closes. The steps:
 *
 *   the stays of the people  ->  `pokerMoney`    what each one won or lost
 *                            ->  `amongPeople`   the part that people owe
 *                                                people, without the bots
 *                            ->  `fewestPayments` who pays whom
 *
 * `pokerLines` runs the three in a row.
 */

/** The result of one stay of a person at a poker table, in money. */
export interface PokerStay {
  userId: string;
  boughtIn: number;
  leftWith: number;
}

/**
 * RULE. Does a poker table add to who owes whom? Only a table where
 * chips are money. A table with play chips (a chip is worth 0) adds
 * nothing, and neither does a table from before chips had a worth.
 */
export function pokerCounts(chipValue: number | null): boolean {
  return chipValue !== null && chipValue > 0;
}

/**
 * RULE. The money of each person at a poker table: what they left with
 * minus what they bought in for, over all their stays at that table
 * together. Above 0: they won. Below 0: they lost. Bots have no stays:
 * they are not in it.
 */
export function pokerMoney(stays: PokerStay[]): Map<string, number> {
  const money = new Map<string, number>();
  for (const stay of stays) {
    money.set(
      stay.userId,
      (money.get(stay.userId) ?? 0) + stay.leftWith - stay.boughtIn,
    );
  }
  return money;
}

/** The fixed order for ties: the larger amount first, then the id. */
function largerFirst(
  a: { id: string; size: number },
  b: { id: string; size: number },
): number {
  return b.size - a.size || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * RULE. Share out `total` among people by the size of each one, in whole
 * units. Each one first gets their share rounded down. The units that
 * are left go one each to the people who lost the most by the rounding.
 * If two lost the same, the one with the larger size comes first, then
 * the one with the smaller id. So the shares always add up to `total`,
 * nobody is more than one unit off, and the same input gives the same
 * shares every time.
 *
 * `total` must not be above the sum of the sizes. Then nobody gets more
 * than their own size.
 */
export function shareOut(
  total: number,
  parts: { id: string; size: number }[],
): Map<string, number> {
  const sum = parts.reduce((all, part) => all + part.size, 0);
  const shares = new Map<string, number>();
  if (total === 0 || sum === 0) {
    for (const part of parts) shares.set(part.id, 0);
    return shares;
  }
  if (total < 0 || total > sum || parts.some((part) => part.size < 0)) {
    throw new Error("Cannot share out more than there is");
  }
  // Whole numbers of any size: a share is size * total / sum, and that
  // product can be too large for a plain number.
  const rounded = parts.map((part) => {
    const product = BigInt(part.size) * BigInt(total);
    return {
      id: part.id,
      size: part.size,
      share: Number(product / BigInt(sum)),
      lost: product % BigInt(sum),
    };
  });
  let left = total - rounded.reduce((all, part) => all + part.share, 0);
  rounded.sort((a, b) =>
    a.lost === b.lost ? largerFirst(a, b) : a.lost > b.lost ? -1 : 1,
  );
  for (const part of rounded) {
    shares.set(part.id, part.share + (left > 0 ? 1 : 0));
    if (left > 0) left -= 1;
  }
  return shares;
}

/**
 * RULE. Bots are outside the count. So the gains and the losses of the
 * people may not add up to zero: the bots won or lost the rest. Only
 * what people lost to people is settled.
 *
 * The amount that moves is the smaller of all gains and all losses of
 * the people. Each winner gets a share of it by the size of their gain.
 * Each loser pays a share of it by the size of their loss. See
 * `shareOut` for the rounding.
 *
 * - No bots, or bots that broke even: everyone gets or pays their own
 *   money in full.
 * - The bots won: the winners get all they won. The losers pay less
 *   than they lost.
 * - The bots lost: the losers pay all they lost. The winners get less
 *   than they won.
 *
 * Returns what each person gets (above 0) or pays (below 0). It adds up
 * to zero.
 */
export function amongPeople(money: Map<string, number>): Map<string, number> {
  const winners: { id: string; size: number }[] = [];
  const losers: { id: string; size: number }[] = [];
  for (const [id, amount] of money) {
    if (amount > 0) winners.push({ id, size: amount });
    if (amount < 0) losers.push({ id, size: -amount });
  }
  const sum = (parts: { size: number }[]) =>
    parts.reduce((all, part) => all + part.size, 0);
  const moves = Math.min(sum(winners), sum(losers));
  const gets = shareOut(moves, winners);
  const pays = shareOut(moves, losers);
  const settled = new Map<string, number>();
  for (const id of money.keys()) {
    settled.set(id, (gets.get(id) ?? 0) - (pays.get(id) ?? 0));
  }
  return settled;
}

/**
 * Above this many people, `evenGroups` does not look for groups: the
 * search doubles with each person. A poker table has 9 seats, so it
 * takes many people who come and go to get here.
 */
const MOST_PEOPLE_TO_GROUP = 16;

/**
 * Split people into as many groups as there can be, so that each group
 * is even by itself: what its members get and pay adds up to zero. No
 * money has to move between two groups. A group of `n` people needs
 * `n - 1` payments, so more groups means fewer payments.
 *
 * `people` is sorted, and the same input gives the same groups.
 */
function evenGroups<P extends { size: number }>(people: P[]): P[][] {
  const count = people.length;
  if (count === 0) return [];
  if (count > MOST_PEOPLE_TO_GROUP) return [people];
  // A set of people is a number: bit `i` is on if person `i` is in it.
  const sets = 1 << count;
  const sums = new Float64Array(sets);
  /** The most even groups this set can be taken apart into, one by one. */
  const most = new Int8Array(sets);
  /** The person to take out of the set first, to get there. */
  const first = new Int8Array(sets);
  for (let set = 1; set < sets; set++) {
    const lowest = 31 - Math.clz32(set & -set);
    sums[set] = sums[set & (set - 1)]! + people[lowest]!.size;
    let best = -1;
    for (let i = 0; i < count; i++) {
      if (!(set & (1 << i))) continue;
      const rest = most[set ^ (1 << i)]!;
      if (rest > best) {
        best = rest;
        first[set] = i;
      }
    }
    most[set] = best + (sums[set] === 0 ? 1 : 0);
  }
  // Take the people out in that order. Each time what is left is even,
  // the people taken out since the last time are one group.
  const groups: P[][] = [];
  let group: P[] = [];
  for (let set = sets - 1; set !== 0;) {
    const i = first[set]!;
    group.push(people[i]!);
    set ^= 1 << i;
    if (sums[set] === 0) {
      groups.push(group);
      group = [];
    }
  }
  return groups;
}

/**
 * RULE. Turn what each person gets (above 0) or pays (below 0) into the
 * fewest payments. The amounts must add up to zero.
 *
 * First the people are split into as many groups as there can be that
 * are even by themselves (see `evenGroups`). Inside a group, the one
 * who pays the most pays the one who gets the most, as much as the
 * smaller of the two amounts, and so on until all are even. With the
 * same amount, the smaller id comes first.
 *
 * No two payments are between the same two people.
 */
export function fewestPayments(settled: Map<string, number>): Owed[] {
  const people = [...settled]
    .filter(([, amount]) => amount !== 0)
    .map(([id, amount]) => ({ id, size: amount }))
    .sort((a, b) => largerFirst(a, b));
  if (people.reduce((all, person) => all + person.size, 0) !== 0) {
    throw new Error("Cannot settle amounts that do not add up to zero");
  }
  const lines: Owed[] = [];
  for (const group of evenGroups(people)) {
    const get = group
      .filter((person) => person.size > 0)
      .map((person) => ({ ...person }));
    const pay = group
      .filter((person) => person.size < 0)
      .map((person) => ({ id: person.id, size: -person.size }));
    while (pay.length > 0 && get.length > 0) {
      pay.sort(largerFirst);
      get.sort(largerFirst);
      const from = pay[0]!;
      const to = get[0]!;
      const amount = Math.min(from.size, to.size);
      lines.push({ from: from.id, to: to.id, amount });
      from.size -= amount;
      to.size -= amount;
      if (from.size === 0) pay.shift();
      if (to.size === 0) get.shift();
    }
  }
  return lines;
}

/**
 * Who owes whom from one poker table that closed: the stays of all the
 * people at that table go in, and the lines come out. The caller checks
 * `pokerCounts` first.
 */
export function pokerLines(stays: PokerStay[]): Owed[] {
  return fewestPayments(amongPeople(pokerMoney(stays)));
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
