import { createHash } from "node:crypto";
import {
  checkPokerTableOptions,
  nextPokerButton,
  poker,
  POKER_MAX_SEATS,
  POKER_MIN_SEATS,
  pokerBot,
  type PokerTypes,
  type PokerVariant,
} from "@charbarg/engine";
import { POKER_HAND_END, pokerHandEndMs } from "@charbarg/protocol";
import type { HostedGame, SeatedPlayer, TableSettings } from "./registry.ts";

/**
 * What one chip is worth, in the smallest unit of the site currency.
 * This is the one place that says so.
 *
 * One chip is one whole unit of the currency: one euro, one yen. With
 * euros that is 100 of the smallest unit. So a table with a buy-in of
 * 100 euros gives 100 chips, and blinds of 1 and 2 are one and two
 * euros. At a table with no buy-in the chips are play chips, worth 0.
 */
export function pokerChipValue(
  currency: { decimals: number },
  stake: number,
): number {
  return stake === 0 ? 0 : 10 ** currency.decimals;
}

/**
 * At a table with no buy-in the chips are play chips, worth nothing.
 * Each player gets this many big blinds.
 */
export const POKER_PLAY_CHIPS_BIG_BLINDS = 100;

/** What a poker table keeps from hand to hand. Nothing of it is secret. */
export interface PokerCarry {
  /** The seat that had the dealer button in the last hand. */
  button: number;
  /** Who got cards in the last hand. See `playerKey`. */
  played: string[];
}

/**
 * Where the search for the first button of a table starts. It is drawn
 * by chance from the secret seed of the first hand, through a hash, so
 * it tells nothing about the cards. The same seed gives the same seat.
 */
function firstButton(seed: string, seats: number): number {
  const drawn = createHash("sha256").update(`first button\n${seed}`).digest();
  return drawn.readUInt32BE(0) % seats;
}

/** A name for a player that is the same from hand to hand. */
const playerKey = (seat: SeatedPlayer, tableSeat: number): string =>
  seat.userId ?? `bot at seat ${tableSeat}`;

/**
 * The settings of a poker table: the variant, and the blinds that the
 * host chose. Throws if they are not valid.
 */
function tableOptions({ variant, options }: TableSettings) {
  for (const key of Object.keys(options)) {
    if (key !== "smallBlind" && key !== "bigBlind") {
      throw new Error(`unknown poker option: ${key}`);
    }
  }
  return checkPokerTableOptions({ ...options, variant });
}

/**
 * Poker at a table. One game of the engine is one hand. The table keeps
 * the chips of each seat. This piece gives each hand its setup: who gets
 * cards, the button, and who must post a blind because they are new.
 */
export function hostPoker(
  scene: { boardCardMs: number; showdownMs: number } = POKER_HAND_END,
): HostedGame<PokerTypes, PokerCarry> {
  return { ...hostedHand, finish: (input) => finishHand(input, scene) };
}

type Poker = HostedGame<PokerTypes, PokerCarry>;

const hostedHand: Omit<Poker, "finish"> = {
  id: "poker",
  game: poker,
  bot: pokerBot,
  mode: "hands",
  seats: (variant) => ({
    min: POKER_MIN_SEATS,
    max: POKER_MAX_SEATS[variant as PokerVariant] ?? poker.maxSeats,
  }),

  chips: {
    buyIn(table) {
      const { bigBlind } = tableOptions(table);
      // Play chips: no money moves.
      if (!table.chipValue) return POKER_PLAY_CHIPS_BIG_BLINDS * bigBlind;
      const chips = table.stake / table.chipValue;
      if (!Number.isInteger(chips)) {
        throw new Error(
          "the buy-in must be a whole number of chips: " +
            "one chip is one whole unit of the currency",
        );
      }
      if (chips < bigBlind) {
        throw new Error("the buy-in must be at least the big blind");
      }
      return chips;
    },
    moneyPerChip: pokerChipValue,
  },

  start({ seats, carry, seed, ...table }) {
    const dealtIn = seats.map((seat) => seat !== null);
    return {
      step: poker.create({
        seatCount: seats.length,
        options: {
          ...tableOptions(table),
          seats: seats.map(
            (seat, index) =>
              seat && {
                stack: seat.chips ?? 0,
                // A player who was not in the last hand of this table
                // posts a big blind. In the first hand nobody does.
                postsBigBlind:
                  carry !== null &&
                  !carry.played.includes(playerKey(seat, index)),
              },
          ),
          // The button moves on to the next seat that gets cards. The
          // first button of a table is drawn by chance.
          button: nextPokerButton(
            carry?.button ?? firstButton(seed, seats.length),
            dealtIn,
          ),
        },
        seed,
      }),
      // One game seat per table seat, with holes for seats with no cards.
      seatMap: seats.map((_, index) => index),
    };
  },
};

/** What a hand that was played to its end leaves at the table. */
function finishHand(
  { state, result, events, seats }: Parameters<NonNullable<Poker["finish"]>>[0],
  scene: { boardCardMs: number; showdownMs: number },
): ReturnType<NonNullable<Poker["finish"]>> {
  {
    // After the hand, the cards that were shown are face up for all.
    const view = poker.view(state, "spectator");
    const pots = result.pots.map((pot) => ({
      amount: pot.amount,
      winners: pot.winners.map((winner) => ({
        seat: winner.seat,
        amount: winner.amount,
        // The hand that won, or `null` if the cards were not shown.
        hand: view.seats[winner.seat]?.hand ?? null,
      })),
    }));
    const showdown = pots.some((pot) =>
      pot.winners.some((winner) => winner.hand !== null),
    );
    // After an all-in the rest of the board comes in the last step. The
    // page turns those cards one by one before it shows who won.
    const boardCards = events.reduce(
      (count, event) =>
        event.type === "boardDealt" ? count + event.cards.length : count,
      0,
    );
    return {
      showMs: pokerHandEndMs({ boardCards, showdown }, scene),
      carry: {
        button: state.button,
        played: seats.flatMap((seat, index) =>
          seat ? [playerKey(seat, index)] : [],
        ),
      },
      chips: result.seats.map((seat) => seat?.stack ?? null),
      summary: {
        pot: pots.reduce((sum, pot) => sum + pot.amount, 0),
        // With no showdown, the last player in the hand took the pot.
        showdown,
        pots,
      },
    };
  }
}

/** Poker with the waits of the real site. */
export const hostedPoker = hostPoker();
