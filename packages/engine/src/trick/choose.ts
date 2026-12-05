import {
  aceHighValue,
  makeCard,
  rankOf,
  RANKS,
  suitOf,
  type Card,
  type Suit,
} from "../core/cards.ts";
import type { Seat } from "../core/game.ts";
import { winningPlay, type TrickPlay } from "./trick.ts";

/** The card with the lowest cost. The first such card wins a tie. */
export function pickCard(
  cards: readonly Card[],
  cost: (card: Card) => number,
): Card {
  const [first, ...rest] = cards;
  if (!first) throw new Error("no cards to choose from");
  return rest.reduce(
    (best, card) => (cost(card) < cost(best) ? card : best),
    first,
  );
}

/** The lowest card. A trump counts as higher than any other card. */
export function lowestCard(cards: readonly Card[], trump: Suit | null): Card {
  return pickCard(
    cards,
    (card) => (suitOf(card) === trump ? 100 : 0) + aceHighValue(card),
  );
}

/**
 * True if no higher card of the same suit can still be played. `seen` holds
 * the cards that are known: the player's own hand and all cards played.
 */
export function isTopCard(card: Card, seen: ReadonlySet<Card>): boolean {
  return RANKS.slice(RANKS.indexOf(rankOf(card)) + 1).every((rank) =>
    seen.has(makeCard(rank, suitOf(card))),
  );
}

/** The cards that would win the trick so far if `seat` played them now. */
export function winningCards(
  cards: readonly Card[],
  plays: readonly TrickPlay[],
  seat: Seat,
  trump: Suit | null,
): Card[] {
  return cards.filter(
    (card) => winningPlay([...plays, { seat, card }], trump).seat === seat,
  );
}
