import { aceHighValue, suitOf, type Card } from "../../../src/index.ts";

/**
 * A slow evaluator that is easy to check by eye. The tests compare the
 * real one against it. A hand value is a list: the category (0 for a high
 * card, 8 for a straight flush), then the ranks that break a tie.
 */
export function slowFive(cards: readonly Card[]): number[] {
  const values = cards.map(aceHighValue).sort((a, b) => b - a);
  const isFlush = new Set(cards.map(suitOf)).size === 1;
  // The ranks that occur exactly `n` times, from high to low.
  const ranksSeen = (n: number) =>
    [...new Set(values)].filter(
      (value) => values.filter((other) => other === value).length === n,
    );
  const fours = ranksSeen(4);
  const threes = ranksSeen(3);
  const pairs = ranksSeen(2);
  const singles = ranksSeen(1);

  // The top card of the straight, or 0. An ace may count as a one.
  let straightHigh = 0;
  for (let high = 5; high <= 14; high++) {
    const needed = [0, 1, 2, 3, 4].map((i) => (high - i === 1 ? 14 : high - i));
    if (needed.every((value) => values.includes(value))) straightHigh = high;
  }

  if (straightHigh > 0 && isFlush) return [8, straightHigh];
  if (fours.length === 1) return [7, fours[0]!, singles[0]!];
  if (threes.length === 1 && pairs.length === 1) {
    return [6, threes[0]!, pairs[0]!];
  }
  if (isFlush) return [5, ...values];
  if (straightHigh > 0) return [4, straightHigh];
  if (threes.length === 1) return [3, threes[0]!, ...singles];
  if (pairs.length === 2) return [2, ...pairs, singles[0]!];
  if (pairs.length === 1) return [1, pairs[0]!, ...singles];
  return [0, ...values];
}

/** Above 0 if `a` is the stronger hand, below 0 if `b` is, 0 for a tie. */
export function compareValues(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Every way to take `size` cards, by counting through all subsets. */
function subsets(cards: readonly Card[], size: number): Card[][] {
  const found: Card[][] = [];
  for (let mask = 0; mask < 1 << cards.length; mask++) {
    const picked = cards.filter((_, i) => (mask & (1 << i)) !== 0);
    if (picked.length === size) found.push(picked);
  }
  return found;
}

function strongest(fives: Card[][]): number[] {
  return fives
    .map(slowFive)
    .reduce((best, value) => (compareValues(value, best) > 0 ? value : best));
}

/** The best five cards out of all the cards given. */
export function slowBest(cards: readonly Card[]): number[] {
  return strongest(subsets(cards, 5));
}

/** The best Omaha hand: two of the hole cards and three of the board. */
export function slowOmaha(
  hole: readonly Card[],
  board: readonly Card[],
): number[] {
  const fives = subsets(hole, 2).flatMap((two) =>
    subsets(board, 3).map((three) => [...two, ...three]),
  );
  return strongest(fives);
}
