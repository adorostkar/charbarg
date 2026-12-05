import type { Card } from "../../core/cards.ts";
import type { BaseView, GameTypes, Seat } from "../../core/game.ts";
import type { RngState } from "../../core/rng.ts";
import type { CharbargHandScore } from "./scoring.ts";

export const CHARBARG_MIN_SEATS = 2;
export const CHARBARG_MAX_SEATS = 4;
/** Every player gets this many cards in each round, and the table at first. */
export const CHARBARG_ROUND_CARDS = 4;
/** The match ends when a side has this many points or more at the end of a hand. */
export const CHARBARG_POINTS_TO_WIN = 62;
/** A side with this many points or more cannot make a sur. */
export const CHARBARG_SUR_LIMIT = 50;

/** Charbarg has no table settings yet. */
export type CharbargOptions = Record<string, never>;

/**
 * - `play`: the players play their cards, one card per turn.
 * - `finished`: the match is over.
 */
export type CharbargPhase = "play" | "finished";

/**
 * What a play did to the surs.
 * - `none`: the play was no sur.
 * - `scored`: the side of the player got a sur.
 * - `cancelled`: another side had a sur, and lost one. Nobody got one.
 */
export type CharbargSur = "none" | "scored" | "cancelled";

/**
 * The full truth of a match.
 *
 * A side is one player, or a team of two. With 2 or 3 players every seat
 * is its own side: seat `i` is side `i`. With 4 players, seats 0 and 2 are
 * side 0, and seats 1 and 3 are side 1.
 *
 * A hand is one deck played from the first card to the last. A round is a
 * part of a hand: every player gets 4 cards and plays them.
 */
export interface CharbargState {
  rng: RngState;
  phase: CharbargPhase;
  /** 1 for the first hand of the match. */
  handNumber: number;
  /** The dealer of this hand. The seat after the dealer plays first. */
  dealer: Seat;
  /** The seat that must act, or `null` when the match is over. */
  turn: Seat | null;
  /** The cards of each seat. */
  hands: Card[][];
  /** Cards not dealt yet. The round with an empty stock is the last one. */
  stock: Card[];
  /** The cards that lie face up on the table. */
  table: Card[];
  /** The cards each side won in this hand. */
  captured: Card[][];
  /** The surs each side has in this hand. At most one side has any. */
  surs: number[];
  /** The seat that made the last capture of this hand, or `null`. */
  lastCapturer: Seat | null;
  /**
   * True if this hand must be played to its last card: nobody may say
   * "per shodam" in it. That is so after a count in which the best sides
   * were level at 62 points or more. A game that was saved before this
   * rule came does not have the field. That means `false`.
   */
  mustPlayOut?: boolean;
  /** Match points per side, counted at the end of each hand. */
  score: number[];
  /** Every finished hand of the match, oldest first. */
  history: CharbargHandSummary[];
}

/**
 * Play one card. `capture` names the table cards it takes, in any order.
 * It is empty when the card captures nothing and stays on the table.
 *
 * With `perShodam`, the player also says "per shodam" ("I am full"): the
 * hand stops right after this card and the points are counted. A player
 * may say it only if their side then has 62 points or more for sure:
 * the match points, the cards the side has won in this hand, and the surs
 * it holds. The legal actions list a play a second time, with
 * `perShodam`, when the player may say it with that play.
 */
export interface CharbargAction {
  type: "play";
  card: Card;
  capture: Card[];
  perShodam?: true;
}

/** One finished hand, as a line on the score sheet. It holds no cards. */
export interface CharbargHandSummary {
  handNumber: number;
  dealer: Seat;
  /** The points of each side in this hand, item by item. */
  points: CharbargHandScore[];
  /** Match points per side after this hand. */
  score: number[];
  /**
   * The seat that stopped this hand with "per shodam". The field is there
   * only for such a hand. A hand that was stopped counts only the cards
   * won up to then, and the clubs only for a side with 7 of them or more.
   * It is always the last hand of the match.
   */
  stoppedBy?: Seat;
}

export type CharbargEvent =
  /** A new deck: 4 cards face up on the table. The players get theirs next. */
  | { type: "handStarted"; handNumber: number; dealer: Seat; table: Card[] }
  /** Every seat got `count` cards, starting with `firstSeat`. */
  | { type: "dealt"; firstSeat: Seat; count: number }
  /**
   * A card was played. `captured` is empty if the card stayed on the
   * table. `surs` are the surs of each side after the play.
   */
  | {
      type: "cardPlayed";
      seat: Seat;
      card: Card;
      captured: Card[];
      sur: CharbargSur;
      surs: number[];
    }
  /**
   * A seat said "per shodam" with the card it just played, and the points
   * were counted. `points` are the points each side has for sure in this
   * hand, and `score` the match points with them added. `winner` is the
   * side with the most. It may be another side than the one that said it.
   * If the best sides are level, `winner` is `null`: nothing is added to
   * the match points and the hand goes on.
   */
  | {
      type: "perShodam";
      seat: Seat;
      points: CharbargHandScore[];
      score: number[];
      winner: number | null;
    }
  /** At the end of a hand, the last seat that captured takes the table. */
  | { type: "tableTaken"; seat: Seat; cards: Card[] }
  | ({ type: "handEnded" } & CharbargHandSummary)
  | { type: "matchEnded"; winner: number; score: number[] };

export interface CharbargView extends BaseView<CharbargAction> {
  phase: CharbargPhase;
  handNumber: number;
  dealer: Seat;
  turn: Seat | null;
  /** The side of each seat. */
  sides: number[];
  /** The viewer's own cards. Empty for a spectator. */
  hand: Card[];
  /** How many cards each seat holds. */
  cardCounts: number[];
  table: Card[];
  /** How many cards are not dealt yet. 0 in the last round of a hand. */
  stockCount: number;
  /** How many cards each side won in this hand. The cards are face down. */
  capturedCounts: number[];
  /** The surs each side has in this hand. */
  surs: number[];
  lastCapturer: Seat | null;
  /**
   * There, and `true`, only if nobody may say "per shodam" in this hand:
   * it must be played to its last card.
   */
  mustPlayOut?: true;
  /** Match points per side, counted at the end of each hand. */
  score: number[];
  history: CharbargHandSummary[];
  result: CharbargResult | null;
}

export interface CharbargResult {
  /** The side that won. */
  winner: number;
  /** The seats of the side that won. */
  winnerSeats: Seat[];
  /** The final match points per side. */
  score: number[];
  /**
   * The seat that ended the match with "per shodam". The field is there
   * only if the match ended that way.
   */
  stoppedBy?: Seat;
}

export interface CharbargTypes extends GameTypes {
  options: CharbargOptions;
  state: CharbargState;
  action: CharbargAction;
  legal: CharbargAction;
  event: CharbargEvent;
  view: CharbargView;
  result: CharbargResult;
}
