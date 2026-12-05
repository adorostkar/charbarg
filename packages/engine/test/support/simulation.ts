import { standardDeck, type Card } from "../../src/index.ts";

// Small tools for the simulation tests of the games.

export function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** After this, any try to change the data throws. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const DECK = new Set<unknown>(standardDeck());

export const isCardOfDeck = (value: unknown) => DECK.has(value);

/** Every card found anywhere inside the data. */
export function cardsIn(value: unknown, found: Card[] = []): Card[] {
  if (typeof value === "string") {
    if (DECK.has(value)) found.push(value as Card);
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) cardsIn(item, found);
  }
  return found;
}

export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** All 52 cards must be in the list, each one once. */
export function checkFullDeck(cards: readonly Card[]) {
  check(cards.length === 52, `${cards.length} cards in the game`);
  check(new Set(cards).size === 52, "a card is in the game twice");
  check(cards.every(isCardOfDeck), "something is not a card");
}
