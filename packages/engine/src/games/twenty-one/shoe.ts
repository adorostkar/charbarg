import { isCard, standardDeck, type Card } from "../../core/cards.ts";
import type { Rng } from "../../core/rng.ts";
import { shuffle } from "../../core/shuffle.ts";

/** How many decks of 52 cards are in the shoe. */
export const TWENTY_ONE_DECKS = 6;
export const TWENTY_ONE_SHOE_SIZE = TWENTY_ONE_DECKS * 52;
/**
 * The cut card. A round that starts with fewer cards than this in the shoe
 * gets a new shuffle of all the cards first. This is a quarter of the shoe.
 */
export const TWENTY_ONE_CUT = TWENTY_ONE_SHOE_SIZE / 4;

/**
 * The shoe goes from one round to the next. It holds hidden cards, so it
 * must never be sent to a browser.
 */
export interface TwentyOneShoe {
  /** The cards still to be dealt. The first card is dealt next. */
  cards: Card[];
  /** The cards of the rounds played since the last shuffle. */
  discards: Card[];
}

/** All the cards of the shoe, not shuffled. */
export function twentyOneShoeCards(): Card[] {
  return Array.from({ length: TWENTY_ONE_DECKS }, standardDeck).flat();
}

/** A new shoe: all the cards, shuffled. */
export function newTwentyOneShoe(rng: Rng): TwentyOneShoe {
  return { cards: shuffle(twentyOneShoeCards(), rng), discards: [] };
}

/** True if the shoe holds each of the 52 cards once per deck, and no more. */
export function isWholeTwentyOneShoe(shoe: TwentyOneShoe): boolean {
  if (!Array.isArray(shoe?.cards) || !Array.isArray(shoe?.discards)) {
    return false;
  }
  const all = [...shoe.cards, ...shoe.discards];
  if (all.length !== TWENTY_ONE_SHOE_SIZE || !all.every(isCard)) return false;
  const counts = new Map<Card, number>();
  for (const card of all) counts.set(card, (counts.get(card) ?? 0) + 1);
  return [...counts.values()].every((count) => count === TWENTY_ONE_DECKS);
}

/**
 * Take the next card out of the shoe. If the shoe is empty, the discards
 * are shuffled first and become the new shoe. `shuffled` tells if that
 * happened. This changes the shoe that is passed in.
 */
export function drawFromTwentyOneShoe(
  shoe: TwentyOneShoe,
  rng: Rng,
): { card: Card; shuffled: boolean } {
  const shuffled = shoe.cards.length === 0;
  if (shuffled) {
    shoe.cards = shuffle(shoe.discards, rng);
    shoe.discards = [];
  }
  const card = shoe.cards.shift();
  if (!card) throw new Error("the shoe has no cards left");
  return { card, shuffled };
}
