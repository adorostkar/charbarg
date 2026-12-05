import { GAME_RULES, type TableInfo } from "@charbarg/protocol";
import { aceHighValue, suitOf, type Card, type Suit } from "@charbarg/engine";

/*
 * What the table screens of all games share: where a seat is drawn, the
 * order of a hand, the countdown of a turn.
 */

/** Where a seat is drawn on the cloth: south is the bottom, the viewer. */
export type Side = "s" | "e" | "n" | "w";

/**
 * The sides that hold a seat at a table with this many seats, in play
 * order from the viewer. The engine does not know left from right. Play
 * goes counter-clockwise, so the next seat is drawn to the right.
 * - 2 seats: bottom and top.
 * - 3 seats: bottom, right, left. The top stays empty.
 * - 4 seats: bottom, right, top, left.
 * A table of another size has its own layout and no sides.
 */
export function sidesFor(seatCount: number): readonly Side[] {
  if (seatCount === 2) return ["s", "n"];
  if (seatCount === 3) return ["s", "e", "w"];
  if (seatCount === 4) return ["s", "e", "n", "w"];
  return [];
}

/**
 * The side of a seat, seen from the seat `viewer`, at a table with
 * `seatCount` seats. `null` when the table has no sides.
 */
export function sideOf(
  seat: number,
  viewer: number,
  seatCount: number,
): Side | null {
  const sides = sidesFor(seatCount);
  if (sides.length === 0) return null;
  return sides[(((seat - viewer) % seatCount) + seatCount) % seatCount]!;
}

/**
 * The seat that is drawn at a side, seen from the seat `viewer`.
 * `null` for a side with no seat.
 */
export function seatAt(
  side: Side,
  viewer: number,
  seatCount: number,
): number | null {
  const index = sidesFor(seatCount).indexOf(side);
  return index === -1 ? null : (viewer + index) % seatCount;
}

/** A pair per team, turned so that "we" (team 0 or 1) comes first. */
export function weFirst(
  pair: readonly [number, number],
  we: 0 | 1,
): [number, number] {
  return we === 0 ? [pair[0], pair[1]] : [pair[1], pair[0]];
}

const SUIT_ORDER: readonly Suit[] = ["S", "H", "C", "D"];

/**
 * A hand as it is shown: by suit, black and red in turn, high cards
 * first. The engine gives the cards in the order they were dealt.
 */
export function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort(
    (a, b) =>
      SUIT_ORDER.indexOf(suitOf(a)) - SUIT_ORDER.indexOf(suitOf(b)) ||
      aceHighValue(b) - aceHighValue(a),
  );
}

/** The countdown shows only in these last seconds of a turn. */
export const COUNTDOWN_SECONDS = 8;

/** Whole seconds until a deadline. Never below zero. */
export function secondsLeft(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/**
 * A table of hands (poker, 21), not of matches. There a seat that is
 * given up becomes free and the player leaves with the chips: no bot
 * stands in, and no match ends.
 */
export function isHandsTable(table: Pick<TableInfo, "game">): boolean {
  return GAME_RULES[table.game].stake !== "match";
}

/**
 * Does the game play for a seat whose time ran out? With a turn timer it
 * does. At 21 every seat acts at once and has a time limit also with no
 * timer.
 */
export function turnsAreTimed(
  table: Pick<TableInfo, "game" | "turnSeconds">,
): boolean {
  return table.turnSeconds !== null || table.game === "twenty-one";
}
