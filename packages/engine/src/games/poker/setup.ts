import type { Seat } from "../../core/game.ts";
import {
  POKER_MAX_SEATS,
  POKER_MAX_STACK,
  POKER_MIN_SEATS,
  POKER_VARIANTS,
  type PokerOptions,
  type PokerSeatSetup,
  type PokerTableOptions,
  type PokerVariant,
} from "./types.ts";

function isChips(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= POKER_MAX_STACK
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Check the settings of a table. The server calls it when a table is
 * opened, with data that may come from a browser. It returns the settings
 * with nothing else in them. Throws an `Error` if they are not valid.
 */
export function checkPokerTableOptions(options: unknown): PokerTableOptions {
  if (!isRecord(options)) throw new Error("poker options must be an object");
  const { variant, smallBlind, bigBlind } = options;
  if (!(POKER_VARIANTS as readonly unknown[]).includes(variant)) {
    throw new Error(`unknown poker variant: ${String(variant)}`);
  }
  if (!isChips(smallBlind) || !isChips(bigBlind)) {
    throw new Error("the blinds must be whole numbers of chips, 1 or more");
  }
  if (smallBlind > bigBlind) {
    throw new Error("the small blind cannot be more than the big blind");
  }
  return { variant: variant as PokerVariant, smallBlind, bigBlind };
}

function checkSeat(seat: unknown, index: number): PokerSeatSetup | null {
  if (seat === null) return null;
  if (!isRecord(seat) || !isChips(seat.stack)) {
    throw new Error(`seat ${index} needs a stack of 1 chip or more`);
  }
  return { stack: seat.stack, postsBigBlind: seat.postsBigBlind === true };
}

/** Check the setup of one hand. Throws an `Error` if it is not valid. */
export function checkPokerOptions(
  seatCount: number,
  options: unknown,
): PokerOptions {
  const table = checkPokerTableOptions(options);
  const maxSeats = POKER_MAX_SEATS[table.variant];
  if (
    !Number.isInteger(seatCount) ||
    seatCount < POKER_MIN_SEATS ||
    seatCount > maxSeats
  ) {
    throw new Error(
      `${table.variant} needs ${POKER_MIN_SEATS} to ${maxSeats} seats, got ${seatCount}`,
    );
  }
  const { seats, button } = options as Record<string, unknown>;
  if (!Array.isArray(seats) || seats.length !== seatCount) {
    throw new Error(`the setup must have one entry for each of the seats`);
  }
  const checked = seats.map(checkSeat);
  if (checked.filter((seat) => seat !== null).length < 2) {
    throw new Error("a hand needs 2 or more seats with chips");
  }
  if (typeof button !== "number" || !checked[button]) {
    throw new Error("the button must be on a seat that gets cards");
  }
  return { ...table, seats: checked, button };
}

/**
 * The seat that gets the button in the next hand: the first seat after
 * `button`, in play order, that gets cards. `dealtIn` has one entry per
 * seat of the table and says if the seat gets cards in the next hand.
 */
export function nextPokerButton(
  button: Seat,
  dealtIn: readonly boolean[],
): Seat {
  for (let i = 1; i <= dealtIn.length; i++) {
    const seat = (button + i) % dealtIn.length;
    if (dealtIn[seat]) return seat;
  }
  throw new Error("no seat gets cards");
}
