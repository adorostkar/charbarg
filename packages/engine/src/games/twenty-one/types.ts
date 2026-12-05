import type { Card } from "../../core/cards.ts";
import type { BaseView, GameTypes, Seat } from "../../core/game.ts";
import type { RngState } from "../../core/rng.ts";
import type { TwentyOneShoe } from "./shoe.ts";

/** How many seats a table has. The dealer has no seat. */
export const TWENTY_ONE_SEATS = 5;
/** The play chips of a new player, and of a player after a refill. */
export const TWENTY_ONE_STARTING_CHIPS = 1000;
export const TWENTY_ONE_MIN_BET = 10;
export const TWENTY_ONE_MAX_BET = 500;
/**
 * A bet is a multiple of this. It is even, so half a bet (insurance, and
 * the extra half that a Blackjack pays) is always a whole number of chips.
 */
export const TWENTY_ONE_BET_STEP = 10;
/** A seat can split until it has this many hands. */
export const TWENTY_ONE_MAX_HANDS = 4;
/** The dealer takes cards until the total is this or more. */
export const TWENTY_ONE_DEALER_STANDS_ON = 17;

/** 21 has no table settings yet. */
export type TwentyOneOptions = Record<string, never>;

/**
 * One game is one round.
 * - `bet`: every player bets or sits out. All of them act at the same time.
 * - `insurance`: the dealer shows an ace. Every player with a hand says yes
 *   or no to insurance. All of them act at the same time.
 * - `play`: the players play their hands, one hand at a time.
 * - `finished`: the dealer has played and every hand is paid.
 */
export type TwentyOnePhase = "bet" | "insurance" | "play" | "finished";

/**
 * How a hand ended.
 * - `blackjack`: an ace and a ten-point card as the first two cards. It
 *   pays 3 to 2.
 * - `win`: pays 1 to 1.
 * - `push`: the same total as the dealer. The bet goes back.
 * - `lose`: the dealer is closer to 21, or the dealer has a Blackjack.
 * - `bust`: the hand went over 21. The bet is lost, whatever the dealer has.
 */
export type TwentyOneOutcome = "blackjack" | "win" | "push" | "lose" | "bust";

export interface TwentyOneHand {
  cards: Card[];
  /** The chips on this hand. A double makes it twice the first bet. */
  bet: number;
  doubled: boolean;
  /** True if a split made this hand. Such a hand is never a Blackjack. */
  fromSplit: boolean;
  /** True when the hand takes no more cards. */
  done: boolean;
  /** `null` until the round is over. */
  outcome: TwentyOneOutcome | null;
  /** Chips won (above 0) or lost (below 0). It is 0 until the round is over. */
  net: number;
}

/** One player at the table. */
export interface TwentyOneSeat {
  /** The chips of the player that are not on the table. */
  stack: number;
  /** The first bet. `null`: not chosen yet. 0: the player sits out. */
  bet: number | null;
  /**
   * The insurance bet. `null`: not asked, or no answer yet. 0: the player
   * said no, or has too few chips for it.
   */
  insurance: number | null;
  /** One hand, or more after a split. Empty if the player sits out. */
  hands: TwentyOneHand[];
  /** Chips won or lost in this round. It is 0 until the round is over. */
  net: number;
  /** Free chips given at the end of the round to a player who ran out. */
  refill: number;
}

export interface TwentyOneDealer {
  /** The first card is face up. The second card is the hole card. */
  cards: Card[];
  /** True while the hole card is face down. */
  holeHidden: boolean;
}

/** The hand that must act: the seat and the place of the hand at that seat. */
export interface TwentyOneTurn {
  seat: Seat;
  hand: number;
}

/** The full truth of a round. */
export interface TwentyOneState {
  rng: RngState;
  phase: TwentyOnePhase;
  /** One entry per seat of the table. `null` for an empty seat. */
  seats: (TwentyOneSeat | null)[];
  dealer: TwentyOneDealer;
  /** Set in the `play` phase only. */
  turn: TwentyOneTurn | null;
  shoe: TwentyOneShoe;
}

export type TwentyOneAction =
  | { type: "bet"; amount: number }
  | { type: "sitOut" }
  | { type: "insurance"; take: boolean }
  | { type: "hit" }
  | { type: "stand" }
  | { type: "double" }
  | { type: "split" };

/**
 * One entry in the list of legal actions. A bet is given as a range: any
 * `amount` from `min` to `max` that is a multiple of `step`. All other
 * entries are the action itself.
 */
export type TwentyOneLegal =
  | { type: "bet"; min: number; max: number; step: number }
  | Exclude<TwentyOneAction, { type: "bet" }>;

export interface TwentyOneSeatResult {
  /** The chips of the player after the round, with the refill. */
  stack: number;
  /** Chips won (above 0) or lost (below 0) in the round. */
  net: number;
  /** Free chips given because the player ran out. Mostly 0. */
  refill: number;
}

/** The outcome of a round. One entry per seat, `null` for an empty seat. */
export interface TwentyOneResult {
  seats: (TwentyOneSeatResult | null)[];
}

export type TwentyOneEvent =
  /**
   * The cards were shuffled. With `midRound`, the shoe ran out during a
   * round and only the discards were shuffled.
   */
  | { type: "shuffled"; midRound: boolean }
  | { type: "betPlaced"; seat: Seat; amount: number }
  | { type: "satOut"; seat: Seat }
  /** One card of the first deal. `null` is the dealer's face-down card. */
  | { type: "cardDealt"; to: Seat | "dealer"; card: Card | null }
  /** The answer to the insurance offer. An `amount` of 0 means no. */
  | { type: "insuranceChosen"; seat: Seat; amount: number }
  /** The dealer looked at the hole card to see if it makes a Blackjack. */
  | { type: "dealerPeeked"; blackjack: boolean }
  | { type: "hit"; seat: Seat; hand: number; card: Card }
  | { type: "stood"; seat: Seat; hand: number }
  /** The hand got one last card. `bet` is the new bet of the hand. */
  | { type: "doubled"; seat: Seat; hand: number; card: Card; bet: number }
  /**
   * The hand became two hands, at places `hand` and `hand + 1`. The first
   * new card went to the first of them and the second card to the other.
   */
  | { type: "split"; seat: Seat; hand: number; cards: [Card, Card] }
  | { type: "holeCardShown"; card: Card }
  | { type: "dealerDrew"; card: Card }
  | {
      type: "handSettled";
      seat: Seat;
      hand: number;
      outcome: TwentyOneOutcome;
      net: number;
    }
  | { type: "insuranceSettled"; seat: Seat; net: number }
  | { type: "refilled"; seat: Seat; amount: number }
  | { type: "roundEnded"; seats: (TwentyOneSeatResult | null)[] };

/** A hand with its total, so the screen does not have to add it up. */
export interface TwentyOneHandView extends TwentyOneHand {
  total: number;
  /** True when an ace counts as 11. */
  soft: boolean;
}

export interface TwentyOneSeatView extends Omit<TwentyOneSeat, "hands"> {
  hands: TwentyOneHandView[];
}

export interface TwentyOneDealerView {
  /** The cards that are face up. */
  cards: Card[];
  /** True while the dealer has a card that is face down. */
  holeHidden: boolean;
  /** The total of the cards that are face up. */
  total: number;
  soft: boolean;
}

/** Every hand is face up, so all viewers see the same table. */
export interface TwentyOneView extends BaseView<TwentyOneLegal> {
  phase: TwentyOnePhase;
  /** One entry per seat of the table. `null` for an empty seat. */
  seats: (TwentyOneSeatView | null)[];
  dealer: TwentyOneDealerView;
  turn: TwentyOneTurn | null;
  result: TwentyOneResult | null;
}

export interface TwentyOneTypes extends GameTypes {
  options: TwentyOneOptions;
  state: TwentyOneState;
  action: TwentyOneAction;
  legal: TwentyOneLegal;
  event: TwentyOneEvent;
  view: TwentyOneView;
  result: TwentyOneResult;
}

/** What the server gives to start a round at a table that goes on. */
export interface TwentyOneRoundSetup {
  /**
   * One entry per seat of the table: the chips of the player, or `null`
   * for an empty seat. A new player gets `TWENTY_ONE_STARTING_CHIPS`.
   */
  stacks: (number | null)[];
  /**
   * The shoe after the round before, from `twentyOneShoeAfterRound`. Give
   * `null` for the first round of a table.
   */
  shoe: TwentyOneShoe | null;
  /** The same seed and the same actions always give the same round. */
  seed: string;
}
