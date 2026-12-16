import { suitOf, type Card } from "@charbarg/engine";
import { DEFAULT_PREFERENCES, type HandLayout } from "@charbarg/protocol";
import { createContext } from "react";

/*
 * How my hand lies when I play a card with two taps (Hokm, Shelem,
 * Spades). Each person chooses one of three layouts in the settings
 * (`Me.preferences.handLayout`), and the frame of a table gives it to
 * the hand with `HandLayoutContext`:
 *
 * - `big`: bigger cards in one flat row.
 * - `fan`: the same cards in an arc, like a hand of cards.
 * - `rows`: two rows on the phone when the hand has more than 9 cards.
 *   On desktop it is one row.
 *
 * See "My hand" in design/tilework/DESIGN.md.
 */

/** A hand with no table around it lies as a new person gets it. */
export const HandLayoutContext = createContext<HandLayout>(
  DEFAULT_PREFERENCES.handLayout,
);

/**
 * The card that is lifted when a sample page opens, for a picture of
 * that state. The site never sets it.
 */
export const HandLiftContext = createContext<Card | null>(null);

/** The most cards that lie in one row in the layout `rows`. */
export const ONE_ROW_MAX = 9;

/**
 * The rows of a hand in the layout `rows`: one row for 9 cards or
 * fewer, two rows for more.
 *
 * A hand is sorted by suit. The second row starts where a suit starts,
 * at the place nearest to the middle, so no suit is cut in two. When a
 * row would then be longer than 9 cards, the hand is cut in the middle.
 */
export function handRows(cards: readonly Card[]): Card[][] {
  const count = cards.length;
  if (count <= ONE_ROW_MAX) return [[...cards]];
  let cut = Math.ceil(count / 2);
  let best = Infinity;
  for (let at = 1; at < count; at++) {
    if (suitOf(cards[at - 1]!) === suitOf(cards[at]!)) continue;
    const off = Math.abs(at - count / 2);
    if (Math.max(at, count - at) <= ONE_ROW_MAX && off < best) {
      best = off;
      cut = at;
    }
  }
  return [cards.slice(0, cut), cards.slice(cut)];
}
