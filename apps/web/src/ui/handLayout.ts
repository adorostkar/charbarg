import { suitOf, type Card } from "@charbarg/engine";
import { createContext } from "react";

/*
 * Samples of a larger hand on the phone. They are for review only: the
 * site uses `row`, the hand as it is today. The sample pages under
 * /sample/hand choose another one. See "Samples of a larger hand" in
 * design/tilework/DESIGN.md.
 *
 * - `row`: one row, as today.
 * - `big`: one row with bigger cards and a bigger corner mark. The
 *   lifted card grows a little and gets more room.
 * - `fan`: the same cards in an arc, like a hand of cards.
 * - `rows`: two rows on the phone when the hand has more than 9 cards.
 */
export type HandLayout = "row" | "big" | "fan" | "rows";

/** How a sample page wants my hand to look. */
export interface HandSample {
  layout: HandLayout;
  /** The card that is lifted when the page opens, for a picture. */
  lift?: Card | null;
}

/** Without a sample page above it, a hand is the row of today. */
export const HandSampleContext = createContext<HandSample>({ layout: "row" });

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
