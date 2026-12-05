import {
  startTwentyOneRound,
  TWENTY_ONE_SEATS,
  TWENTY_ONE_STARTING_CHIPS,
  twentyOne,
  twentyOneShoeAfterRound,
  type TwentyOneShoe,
  type TwentyOneTypes,
} from "@charbarg/engine";
import type { HostedGame } from "./registry.ts";

/**
 * What a table of 21 keeps from round to round and never shows: the
 * shoe, with the cards that are not dealt yet.
 */
export interface TwentyOneCarry {
  shoe: TwentyOneShoe;
}

/**
 * 21 at a table. One game of the engine is one round. Friends sit at the
 * same table and each plays against the dealer, with play chips. The
 * table always has 5 seats, and one person is enough to play.
 */
export const hostedTwentyOne: HostedGame<TwentyOneTypes, TwentyOneCarry> = {
  id: "twenty-one",
  game: twentyOne,
  mode: "hands",
  seats: () => ({ min: TWENTY_ONE_SEATS, max: TWENTY_ONE_SEATS }),
  chips: { buyIn: () => TWENTY_ONE_STARTING_CHIPS },

  start({ seats, options, carry, seed }) {
    if (Object.keys(options).length > 0) throw new Error("21 has no options");
    return {
      step: startTwentyOneRound({
        stacks: seats.map((seat) => seat?.chips ?? null),
        shoe: carry?.shoe ?? null,
        seed,
      }),
      // One game seat per table seat, with holes for empty seats.
      seatMap: seats.map((_, index) => index),
    };
  },

  finish({ state, result }) {
    // After the round every card on the table is face up.
    const { dealer, seats } = twentyOne.view(state, "spectator");
    return {
      carry: { shoe: twentyOneShoeAfterRound(state) },
      chips: result.seats.map((seat) => seat?.stack ?? null),
      // A player who ran out got free chips. They are a new buy-in.
      given: result.seats.map((seat) => seat?.refill ?? null),
      summary: {
        dealer: { cards: dealer.cards, total: dealer.total },
        seats: seats.map(
          (seat) =>
            seat &&
            seat.hands.map(({ cards, total, bet, outcome, net }) => ({
              cards,
              total,
              bet,
              outcome,
              net,
            })),
        ),
      },
    };
  },
};
