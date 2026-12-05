import { rankOf, type Card } from "../../core/cards.ts";

/** The total a hand tries to reach. A hand above it is bust. */
export const TWENTY_ONE = 21;

/**
 * The points of one card. A ten, jack, queen or king counts 10. An ace
 * counts 1 here. `twentyOneHandValue` counts one ace as 11 when it fits.
 */
export function twentyOneCardValue(card: Card): number {
  const rank = rankOf(card);
  if (rank === "A") return 1;
  if (rank === "T" || rank === "J" || rank === "Q" || rank === "K") return 10;
  return Number(rank);
}

/** The total of a hand. `soft` is true when an ace counts as 11. */
export interface TwentyOneHandValue {
  total: number;
  soft: boolean;
}

/** The best total of the cards: an ace counts as 11 if that is not a bust. */
export function twentyOneHandValue(cards: readonly Card[]): TwentyOneHandValue {
  const hard = cards.reduce((sum, card) => sum + twentyOneCardValue(card), 0);
  const hasAce = cards.some((card) => rankOf(card) === "A");
  const soft = hasAce && hard + 10 <= TWENTY_ONE;
  return { total: soft ? hard + 10 : hard, soft };
}

/** True for an ace with a ten-point card. A split hand is checked elsewhere. */
export function isTwentyOneNatural(cards: readonly Card[]): boolean {
  return cards.length === 2 && twentyOneHandValue(cards).total === TWENTY_ONE;
}
