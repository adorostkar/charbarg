import {
  aceHighValue,
  rankOf,
  RANKS,
  suitOf,
  type Card,
} from "../../core/cards.ts";

/** The kinds of poker hand, from the weakest to the strongest. */
export const POKER_HAND_CATEGORIES = [
  "high-card",
  "pair",
  "two-pair",
  "three-of-a-kind",
  "straight",
  "flush",
  "full-house",
  "four-of-a-kind",
  "straight-flush",
] as const;
export type PokerHandCategory = (typeof POKER_HAND_CATEGORIES)[number];

/** The best five cards a player can make, and how strong they are. */
export interface PokerHand {
  category: PokerHandCategory;
  /**
   * The five cards, the most important first: the cards of a set come
   * before the kickers, and a high card comes before a low card. In the
   * straight from ace to five, the ace is the last card.
   */
  cards: Card[];
  /** A higher score wins. Two hands with the same score tie. */
  score: number;
}

/** One number for a category and up to five ranks that break ties. */
function pack(category: number, a = 0, b = 0, c = 0, d = 0, e = 0): number {
  return (
    category * 0x100000 + a * 0x10000 + b * 0x1000 + c * 0x100 + d * 0x10 + e
  );
}

/**
 * The score of five cards. The values are ace-high (2 to 14), in any
 * order. `flush` says if all five cards have the same suit.
 */
function scoreFive(
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  flush: boolean,
): number {
  // Sort from high to low, with as few swaps as possible.
  if (a < b) [a, b] = [b, a];
  if (d < e) [d, e] = [e, d];
  if (c < e) [c, e] = [e, c];
  if (c < d) [c, d] = [d, c];
  if (b < e) [b, e] = [e, b];
  if (a < d) [a, d] = [d, a];
  if (a < c) [a, c] = [c, a];
  if (b < d) [b, d] = [d, b];
  if (b < c) [b, c] = [c, b];

  // Which neighbours are equal tells us every set of equal ranks.
  const ab = a === b;
  const bc = b === c;
  const cd = c === d;
  const de = d === e;

  if (ab || bc || cd || de) {
    if (ab && bc && cd) return pack(7, a, e);
    if (bc && cd && de) return pack(7, b, a);
    if (ab && bc && de) return pack(6, a, d);
    if (ab && cd && de) return pack(6, c, a);
    if (ab && bc) return pack(3, a, d, e);
    if (bc && cd) return pack(3, b, a, e);
    if (cd && de) return pack(3, c, a, b);
    if (ab && cd) return pack(2, a, c, e);
    if (ab && de) return pack(2, a, d, c);
    if (bc && de) return pack(2, b, d, a);
    if (ab) return pack(1, a, c, d, e);
    if (bc) return pack(1, b, a, d, e);
    if (cd) return pack(1, c, a, b, e);
    return pack(1, d, a, b, c);
  }

  // Five different ranks. The ace may also be the low card of a straight.
  const straightHigh = a - e === 4 ? a : a === 14 && b === 5 ? 5 : 0;
  if (straightHigh > 0) return pack(flush ? 8 : 4, straightHigh);
  return pack(flush ? 5 : 0, a, b, c, d, e);
}

/** The ace-high value of a card, by the character code of its rank. */
const VALUE_BY_CODE: number[] = [];
RANKS.forEach((rank, i) => (VALUE_BY_CODE[rank.charCodeAt(0)] = i + 2));

function valueOf(card: Card): number {
  return VALUE_BY_CODE[card.charCodeAt(0)]!;
}

function scoreCards(c0: Card, c1: Card, c2: Card, c3: Card, c4: Card): number {
  const suit = c0.charCodeAt(1);
  return scoreFive(
    valueOf(c0),
    valueOf(c1),
    valueOf(c2),
    valueOf(c3),
    valueOf(c4),
    c1.charCodeAt(1) === suit &&
      c2.charCodeAt(1) === suit &&
      c3.charCodeAt(1) === suit &&
      c4.charCodeAt(1) === suit,
  );
}

function categoryOf(score: number): PokerHandCategory {
  return POKER_HAND_CATEGORIES[Math.floor(score / 0x100000)]!;
}

/** The five cards in the order that `PokerHand.cards` promises. */
function inHandOrder(cards: readonly Card[], score: number): Card[] {
  const category = categoryOf(score);
  const isWheel =
    (category === "straight" || category === "straight-flush") &&
    cards.some((card) => rankOf(card) === "5") &&
    cards.some((card) => rankOf(card) === "A");
  const value = (card: Card) =>
    isWheel && rankOf(card) === "A" ? 1 : aceHighValue(card);
  const count = (card: Card) =>
    cards.filter((other) => rankOf(other) === rankOf(card)).length;
  return [...cards].sort(
    (x, y) =>
      count(y) - count(x) ||
      value(y) - value(x) ||
      suitOf(x).localeCompare(suitOf(y)),
  );
}

function handOf(cards: readonly Card[], score: number): PokerHand {
  return {
    category: categoryOf(score),
    cards: inHandOrder(cards, score),
    score,
  };
}

/** The hand that exactly five cards make. */
export function evaluateFive(cards: readonly Card[]): PokerHand {
  const [c0, c1, c2, c3, c4] = cards;
  if (cards.length !== 5 || !c0 || !c1 || !c2 || !c3 || !c4) {
    throw new Error(`a poker hand has 5 cards, got ${cards.length}`);
  }
  return handOf(cards, scoreCards(c0, c1, c2, c3, c4));
}

/** Every way to pick `size` items from the list, in list order. */
function choose<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]];
  return items.flatMap((item, i) =>
    choose(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
  );
}

/** Every way to pick `size` places out of `count`, as lists of indexes. */
function places(count: number, size: number): number[][] {
  return choose([...Array(count).keys()], size);
}

/** The ways to pick five cards out of five, six or seven. */
const FIVE_OF = [5, 6, 7].map((count) => places(count, 5));

/**
 * The strongest five cards among the given ways to pick five places out
 * of the list of cards.
 */
function strongest(
  cards: readonly Card[],
  picks: readonly number[][],
): { score: number; pick: readonly number[] } {
  let score = -1;
  let pick: readonly number[] = [];
  for (const five of picks) {
    const found = scoreCards(
      cards[five[0]!]!,
      cards[five[1]!]!,
      cards[five[2]!]!,
      cards[five[3]!]!,
      cards[five[4]!]!,
    );
    if (found > score) {
      score = found;
      pick = five;
    }
  }
  return { score, pick };
}

/** The hand that the strongest pick makes. */
function strongestHand(
  cards: readonly Card[],
  picks: readonly number[][],
): PokerHand {
  const { score, pick } = strongest(cards, picks);
  return handOf(
    pick.map((place) => cards[place]!),
    score,
  );
}

/** The ways to pick the best five cards out of five or more. */
function fiveOf(cards: readonly Card[]): number[][] {
  if (cards.length < 5) {
    throw new Error(`a poker hand needs 5 cards, got ${cards.length}`);
  }
  return FIVE_OF[cards.length - 5] ?? places(cards.length, 5);
}

/**
 * The best five cards out of five or more. Hold'em uses it with the two
 * hole cards and the board together.
 */
export function bestHand(cards: readonly Card[]): PokerHand {
  return strongestHand(cards, fiveOf(cards));
}

/** The score of `bestHand`, for when the cards themselves are not needed. */
export function bestScore(cards: readonly Card[]): number {
  return strongest(cards, fiveOf(cards)).score;
}

/**
 * The ways to pick an Omaha hand, for a board of three, four or five
 * cards. The four hole cards are places 0 to 3 and the board comes after
 * them. Each way takes two places of the hole cards and three of the board.
 */
const OMAHA_PICKS = [3, 4, 5].map((boardCards) =>
  places(4, 2).flatMap((two) =>
    places(boardCards, 3).map((three) => [
      ...two,
      ...three.map((place) => place + 4),
    ]),
  ),
);

function omahaPicks(hole: readonly Card[], board: readonly Card[]) {
  if (hole.length !== 4 || board.length < 3 || board.length > 5) {
    throw new Error("an Omaha hand needs 4 hole cards and 3 to 5 board cards");
  }
  return OMAHA_PICKS[board.length - 3]!;
}

/**
 * The best hand in Omaha. A player must use exactly two of the four hole
 * cards and exactly three cards of the board.
 */
export function bestOmahaHand(
  hole: readonly Card[],
  board: readonly Card[],
): PokerHand {
  return strongestHand([...hole, ...board], omahaPicks(hole, board));
}

/** The score of `bestOmahaHand`. */
export function bestOmahaScore(
  hole: readonly Card[],
  board: readonly Card[],
): number {
  return strongest([...hole, ...board], omahaPicks(hole, board)).score;
}
