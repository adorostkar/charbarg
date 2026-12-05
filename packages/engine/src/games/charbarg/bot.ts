import { rankOf, suitOf, type Card } from "../../core/cards.ts";
import type { Bot, Seat } from "../../core/game.ts";
import { charbargNumber } from "./capture.ts";
import { charbargCardPoints } from "./charbarg.ts";
import { CHARBARG_SUR_POINTS } from "./scoring.ts";
import {
  CHARBARG_SUR_LIMIT,
  type CharbargAction,
  type CharbargTypes,
  type CharbargView,
} from "./types.ts";

/** What a card is worth to the side that wins it. A club helps to win the 7. */
function worth(card: Card): number {
  return charbargCardPoints(card) + (suitOf(card) === "C" ? 0.5 : 0);
}

/**
 * True if one card that is not a jack can take all of these table cards.
 * That is a lone king, a lone queen, or number cards that add up to 10 or
 * less.
 */
function canBeCleared(table: readonly Card[]): boolean {
  if (table.length === 0) return false;
  const [only] = table;
  if (table.length === 1 && (rankOf(only!) === "K" || rankOf(only!) === "Q")) {
    return true;
  }
  let sum = 0;
  for (const card of table) {
    const number = charbargNumber(card);
    if (number === null) return false;
    sum += number;
  }
  return sum <= 10;
}

/** How good an action looks. Higher is better. */
function valueOf(
  view: CharbargView,
  seat: Seat,
  { card, capture }: CharbargAction,
): number {
  const lastRound = view.stockCount === 0;
  const canSur = (side: number) =>
    !lastRound && view.score[side]! < CHARBARG_SUR_LIMIT;
  const isJack = rankOf(card) === "J";
  let value = 0;
  let left: Card[];

  if (capture.length > 0) {
    left = view.table.filter((other) => !capture.includes(other));
    value += [card, ...capture].reduce((sum, c) => sum + worth(c), 0);
    // A bigger capture leaves less for the others.
    value += capture.length * 0.1;
    if (left.length === 0 && !isJack && canSur(view.sides[seat]!)) {
      value += CHARBARG_SUR_POINTS;
    }
    // A jack is best kept for a table that is worth it.
    if (isJack && view.hand.length > 1) value -= 1.5;
    // The last capture of the hand also wins what is left on the table.
    if (lastRound) value += 0.5;
  } else {
    left = [...view.table, card];
    // The card may go to another player. A jack on the table is a waste.
    value -= worth(card) + (isJack ? 2 : 0);
    // A high number card is harder for the others to use.
    value += (charbargNumber(card) ?? 10) * 0.01;
  }

  // Do not leave a table that the next player can clear for a sur.
  const next = (seat + 1) % view.sides.length;
  if (canSur(view.sides[next]!) && canBeCleared(left)) value -= 2;
  return value;
}

/**
 * A simple Charbarg bot. It takes the capture that is worth the most, and
 * a sur when it can. It keeps a jack for a table with points on it. When
 * it cannot capture, it puts down a card with no points. It tries not to
 * leave a table that the next player can clear.
 */
export const charbargBot: Bot<CharbargTypes> = (view) => {
  if (view.viewer === "spectator") throw new Error("a spectator cannot act");
  const [first, ...rest] = view.legalActions;
  if (!first) throw new Error(`seat ${view.viewer} has nothing to do`);
  const seat = view.viewer;
  let best = first;
  let bestValue = valueOf(view, seat, first);
  for (const action of rest) {
    const value = valueOf(view, seat, action);
    if (value > bestValue) {
      best = action;
      bestValue = value;
    }
  }
  return best;
};
