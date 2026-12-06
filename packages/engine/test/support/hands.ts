import { SUITS, type Card } from "../../src/index.ts";

// Small tools to measure the hands of many deals, for the shuffle tests.

/** The number of cards in the longest suit, and if a suit is missing. */
export function shapeOf(hand: readonly Card[]) {
  const lengths = SUITS.map(
    (suit) => hand.filter((card) => card[1] === suit).length,
  );
  return {
    longest: Math.max(...lengths),
    hasVoid: lengths.includes(0),
  };
}

/** What is counted for one place at the table, over many deals. */
export interface HandTally {
  hands: number;
  /** Hands with a suit of 6 cards or more. */
  long: number;
  /** Hands with no card of some suit. */
  voids: number;
  /** The points of all hands together. */
  points: number;
}

export const newTally = (): HandTally => ({
  hands: 0,
  long: 0,
  voids: 0,
  points: 0,
});

export function addHand(
  tally: HandTally,
  hand: readonly Card[],
  points: number,
) {
  const shape = shapeOf(hand);
  tally.hands += 1;
  if (shape.longest >= 6) tally.long += 1;
  if (shape.hasVoid) tally.voids += 1;
  tally.points += points;
}

/** The share of long suits, the share of voids and the points of a hand. */
export function ratesOf(tally: HandTally) {
  return {
    long: tally.long / tally.hands,
    voids: tally.voids / tally.hands,
    points: tally.points / tally.hands,
  };
}

/** The tallies of some places, added up. */
export function sumOf(tallies: readonly HandTally[]): HandTally {
  const sum = newTally();
  for (const tally of tallies) {
    sum.hands += tally.hands;
    sum.long += tally.long;
    sum.voids += tally.voids;
    sum.points += tally.points;
  }
  return sum;
}

/** The gap between the highest and the lowest number. */
export const spread = (numbers: readonly number[]) =>
  Math.max(...numbers) - Math.min(...numbers);
