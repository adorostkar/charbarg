import type { Card } from "../../core/cards.ts";
import type { BaseView, GameTypes, Seat } from "../../core/game.ts";
import type { RngState } from "../../core/rng.ts";
import type { PokerHand } from "./hand.ts";
import type { PokerPot, PokerPotResult, PotShare } from "./pots.ts";

/**
 * - `holdem`: No-Limit Texas Hold'em. Two hole cards. A hand is the best
 *   five of the hole cards and the board.
 * - `omaha`: Pot-Limit Omaha. Four hole cards. A hand is exactly two hole
 *   cards and three cards of the board. A bet or a raise can be no more
 *   than the pot.
 * - `five-card-draw`: No-Limit Five-Card Draw. Five hole cards and no
 *   board. There is one betting round, then each seat may change cards,
 *   then a second betting round.
 */
export const POKER_VARIANTS = ["holdem", "omaha", "five-card-draw"] as const;
export type PokerVariant = (typeof POKER_VARIANTS)[number];

export const POKER_MIN_SEATS = 2;
/** The most seats a table of each variant can have. */
export const POKER_MAX_SEATS: Record<PokerVariant, number> = {
  holdem: 9,
  omaha: 9,
  "five-card-draw": 6,
};
/** The most cards a seat may change in the draw of Five-Card Draw. */
export const POKER_DRAW_MAX = 5;
/** The most chips one seat can bring to a hand. */
export const POKER_MAX_STACK = 1_000_000_000_000;

/**
 * What the owner of a table chooses. It is the same for every hand at the
 * table. All amounts in poker are whole numbers of chips.
 */
export interface PokerTableOptions {
  variant: PokerVariant;
  smallBlind: number;
  bigBlind: number;
}

/** One seat that gets cards in this hand. */
export interface PokerSeatSetup {
  /** The chips the seat brings to this hand. At least 1. */
  stack: number;
  /**
   * For a player who just sat down. The seat puts in one big blind before
   * the deal, even if it is not its turn to pay a blind. The chips count
   * as a bet of the seat, and the seat still gets its turn to raise.
   */
  postsBigBlind?: boolean;
}

/**
 * The setup of one hand. One game of the engine is one hand of poker. The
 * table, with its players, stacks and buy-ins, lives in the server: it
 * starts a new game for every hand, with the stacks of the hand before.
 */
export interface PokerOptions extends PokerTableOptions {
  /**
   * One entry per seat of the table. `null` is a seat that gets no cards:
   * it is empty, or its player sits out.
   */
  seats: (PokerSeatSetup | null)[];
  /** The seat with the dealer button. It must be a seat that gets cards. */
  button: Seat;
}

/**
 * The steps of a hand, and `finished` when the hand is over.
 *
 * Hold'em and Omaha have four betting rounds. The board has 0 cards in
 * `preflop`, 3 in `flop`, 4 in `turn` and 5 in `river`.
 *
 * Five-Card Draw has the betting round `beforeDraw`, then `draw`, where
 * each seat in turn changes cards, then the betting round `afterDraw`.
 */
export type PokerPhase =
  | "preflop"
  | "flop"
  | "turn"
  | "river"
  | "beforeDraw"
  | "draw"
  | "afterDraw"
  | "finished";

/** A seat in a hand. */
export interface PokerSeatState {
  /** The chips of the seat when the hand started. */
  startStack: number;
  /** The chips the seat still has in front of it. */
  stack: number;
  /** The chips the seat bet in this betting round. */
  bet: number;
  /**
   * All the chips the seat put in during this hand, with the bet of this
   * round. A bet that nobody called is taken off again.
   */
  committed: number;
  folded: boolean;
  /**
   * The bet to match right after the last action of the seat in this
   * round. `null` if the seat did not act in this round yet.
   */
  actedAt: number | null;
  /** The hole cards. Empty after a fold. */
  cards: Card[];
  /** True once the hole cards are face up for everyone. */
  shown: boolean;
  /**
   * How many cards the seat changed in the draw. `null` before its draw,
   * and always in a game with no draw.
   */
  drew: number | null;
}

/** The full truth of a hand. */
export interface PokerState {
  /** For the shuffle of the discards, if the deck runs out in the draw. */
  rng: RngState;
  variant: PokerVariant;
  smallBlind: number;
  bigBlind: number;
  button: Seat;
  smallBlindSeat: Seat;
  bigBlindSeat: Seat;
  phase: PokerPhase;
  /** The seat that must act, or `null` when the hand is over. */
  turn: Seat | null;
  /** One entry per seat of the table. `null` for a seat with no cards. */
  seats: (PokerSeatState | null)[];
  /** The cards face up in the middle. */
  board: Card[];
  /** The cards not dealt yet. The next card to deal is the first. */
  deck: Card[];
  /** The cards that seats folded or threw away in the draw, face down. */
  muck: Card[];
  /** The highest bet of this round. Every seat must match it to stay in. */
  currentBet: number;
  /** A raise must add at least this much to `currentBet`. */
  minRaise: number;
  /** The last seat that bet or raised in this round. */
  lastAggressor: Seat | null;
  result: PokerResult | null;
}

/**
 * One decision. The `amount` of a bet or a raise is the whole bet of the
 * seat for this round after the action ("raise to"), not the chips added.
 * To go all-in, bet or raise the highest amount allowed, or call.
 *
 * In the draw, `discard` holds the cards the seat throws away. The seat
 * gets as many new cards. An empty list keeps the hand as it is.
 */
export type PokerAction =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | { type: "bet"; amount: number }
  | { type: "raise"; amount: number }
  | { type: "draw"; discard: Card[] };

/** One thing a seat may do now. A bet or a raise is given as a range. */
export type PokerLegal =
  | { type: "fold" }
  | { type: "check" }
  /** `amount` is the chips the call adds. It is less for an all-in call. */
  | { type: "call"; amount: number }
  /** `min` and `max` are limits for the `amount` of the action. */
  | { type: "bet"; min: number; max: number }
  | { type: "raise"; min: number; max: number }
  /** The seat may throw away from 0 to `max` of its own cards. */
  | { type: "draw"; max: number };

/**
 * - `small` and `big`: the two blinds.
 * - `post`: the big blind of a player who just sat down.
 */
export type PokerBlind = "small" | "big" | "post";

export type PokerStreet = "flop" | "turn" | "river";

export type PokerEvent =
  | {
      type: "handStarted";
      variant: PokerVariant;
      button: Seat;
      smallBlindSeat: Seat;
      bigBlindSeat: Seat;
      /** The chips of each seat. `null` for a seat with no cards. */
      stacks: (number | null)[];
    }
  | {
      type: "blindPosted";
      seat: Seat;
      blind: PokerBlind;
      amount: number;
      allIn: boolean;
    }
  /** Each of the seats got `count` cards, face down. */
  | { type: "dealt"; seats: Seat[]; count: number }
  | {
      type: "acted";
      seat: Seat;
      action: "fold" | "check" | "call" | "bet" | "raise";
      /** The chips the action added. */
      added: number;
      /** The whole bet of the seat in this round after the action. */
      bet: number;
      allIn: boolean;
    }
  /** The part of a bet that nobody called went back to the seat. */
  | { type: "uncalledBetReturned"; seat: Seat; amount: number }
  /** A betting round ended. The bets went into the pots. */
  | { type: "betsCollected"; pots: PokerPot[] }
  | { type: "boardDealt"; street: PokerStreet; cards: Card[] }
  /** A seat changed `count` cards in the draw. The cards stay hidden. */
  | { type: "drew"; seat: Seat; count: number }
  /**
   * The deck ran out in the draw. The `count` cards that were folded or
   * thrown away before were shuffled and are the new deck.
   */
  | { type: "deckReshuffled"; count: number }
  /**
   * A seat turned its cards face up. `hand` is `null` if the board is not
   * complete yet. This happens when all bets are in before the river.
   */
  | { type: "showed"; seat: Seat; cards: Card[]; hand: PokerHand | null }
  /** A seat gave up its cards at the showdown without showing them. */
  | { type: "mucked"; seat: Seat }
  /** `pot` is 0 for the main pot, 1 for the first side pot, and so on. */
  | { type: "potWon"; pot: number; amount: number; winners: PotShare[] }
  | { type: "handEnded"; seats: (PokerSeatResult | null)[] };

/** What everyone may know about a seat. */
export interface PokerSeatView {
  stack: number;
  bet: number;
  committed: number;
  folded: boolean;
  /** True if the seat is still in the hand and has no chips left to bet. */
  allIn: boolean;
  /** How many hole cards the seat holds. 0 after a fold. */
  cardCount: number;
  /** The hole cards if they are face up for everyone, else `null`. */
  cards: Card[] | null;
  /** The hand that face-up cards make. `null` while it has under 5 cards. */
  hand: PokerHand | null;
  /** How many cards the seat changed in the draw. `null` before its draw. */
  drew: number | null;
}

export interface PokerView extends BaseView<PokerLegal> {
  variant: PokerVariant;
  smallBlind: number;
  bigBlind: number;
  phase: PokerPhase;
  button: Seat;
  smallBlindSeat: Seat;
  bigBlindSeat: Seat;
  turn: Seat | null;
  board: Card[];
  /** One entry per seat of the table. `null` for a seat with no cards. */
  seats: (PokerSeatView | null)[];
  /**
   * The chips of the betting rounds that are over, as the main pot and
   * the side pots, with the seats that can still win each one. The bets
   * of this round are not in here: see `bet` of each seat.
   */
  pots: PokerPot[];
  /** All chips in the middle: the pots and the bets of this round. */
  totalPot: number;
  currentBet: number;
  /** The viewer's own hole cards. Empty for a seat with no cards. */
  cards: Card[];
  /**
   * The best hand the viewer holds right now, from its own hole cards and
   * the board. Only the viewer itself gets it: it is not in the view of
   * any other seat. It is `null` while the viewer has fewer than five
   * cards to make a hand from (in Hold'em and Omaha: before the flop),
   * after a fold, and for a viewer with no cards.
   */
  hand: PokerHand | null;
  result: PokerResult | null;
}

/** How a hand ended for one seat. */
export interface PokerSeatResult {
  /** The chips of the seat after the hand. */
  stack: number;
  /** The chips won (above 0) or lost (below 0) in this hand. */
  net: number;
}

export interface PokerResult {
  /** One entry per seat of the table. `null` for a seat with no cards. */
  seats: (PokerSeatResult | null)[];
  /** The main pot first, then the side pots. */
  pots: PokerPotResult[];
}

export interface PokerTypes extends GameTypes {
  options: PokerOptions;
  state: PokerState;
  action: PokerAction;
  legal: PokerLegal;
  event: PokerEvent;
  view: PokerView;
  result: PokerResult;
}
