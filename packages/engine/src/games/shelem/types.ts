import type { Card, Suit } from "../../core/cards.ts";
import type { BaseView, GameTypes, Seat } from "../../core/game.ts";
import type { RngState } from "../../core/rng.ts";
import type { Team } from "../../trick/teams.ts";
import type { TrickPlay } from "../../trick/trick.ts";
import type { ShelemBid, ShelemOptions, ShelemRules } from "./scoring.ts";

export const SHELEM_SEATS = 4;
/** Every seat gets this many cards. */
export const SHELEM_HAND_SIZE = 12;
/** The cards left after the deal. They lie face down. */
export const SHELEM_WIDOW_SIZE = 4;
export const SHELEM_MIN_BID = 90;
export const SHELEM_BID_STEP = 5;
/**
 * When the three seats after the dealer all pass, the cards are dealt
 * again. People may pass as often as they like. After this many redeals of
 * one hand, the bot and the default action no longer pass as the third of
 * these seats: they make the lowest bid. So seats that nobody plays for
 * cannot pass for ever.
 */
export const SHELEM_REDEAL_LIMIT = 3;

/**
 * - `bidding`: the seats bid for the right to be the declarer.
 * - `discard`: the declarer holds 16 cards and must put 4 down.
 * - `play`: tricks are played.
 * - `finished`: the match is over.
 */
export type ShelemPhase = "bidding" | "discard" | "play" | "finished";

/** One call in the bidding: a bid or a pass. */
export interface ShelemCall {
  seat: Seat;
  bid: ShelemBid | "pass";
}

/** A trick that is over. The first play is the lead. */
export interface ShelemTrick {
  plays: TrickPlay[];
  winner: Seat;
  /** What the trick is worth: its cards and 5 for the trick. */
  points: number;
}

/** One finished hand, as a line on the score sheet. It holds no cards. */
export interface ShelemHandSummary {
  handNumber: number;
  dealer: Seat;
  /** How many times the cards were dealt again because nobody bid. */
  redeals: number;
  declarer: Seat;
  bid: ShelemBid;
  trump: Suit;
  /** The points each team made in the hand. Together they are 165. */
  made: [number, number];
  /** True if the declarer's team made its bid. */
  success: boolean;
  /** The points each team scored for the hand. */
  points: [number, number];
  /** The score of the match after the hand. */
  score: [number, number];
}

/** The full truth of a match. Seats 0 and 2 are team 0, 1 and 3 are team 1. */
export interface ShelemState {
  rng: RngState;
  options: ShelemRules;
  phase: ShelemPhase;
  /** 1 for the first hand of the match. */
  handNumber: number;
  dealer: Seat;
  /**
   * How many times the cards of this hand were dealt again because the
   * three seats after the dealer passed. 0 for a hand that was dealt once.
   */
  redeals: number;
  /** The seat that must act, or `null` when the match is over. */
  turn: Seat | null;
  /**
   * The cards of each seat, in the order they were dealt. After a light
   * shuffle they are sorted by suit and rank. When the declarer takes up
   * the widow, its cards go to the end of the declarer's hand.
   */
  hands: Card[][];
  /**
   * The 4 cards no seat got. Empty once the declarer takes them up. In a
   * Blind Shelem they stay here, face down, for the whole hand.
   */
  widow: Card[];
  /** The 4 cards the declarer put down. Only the declarer knows them. */
  discard: Card[];
  /**
   * Every call of the bidding, oldest first. The list is empty again after
   * a redeal: the bidding starts anew.
   */
  bidding: ShelemCall[];
  /** The seat that won the bidding, or `null` during the bidding. */
  declarer: Seat | null;
  /** The bid of the declarer, or `null` during the bidding. */
  bid: ShelemBid | null;
  /** The suit of the first card the declarer leads. `null` before that. */
  trump: Suit | null;
  /** The trick on the table. */
  trick: TrickPlay[];
  /** The tricks of this hand that are over, oldest first. */
  completedTricks: ShelemTrick[];
  /** Tricks won in this hand, per team. */
  tricksWon: [number, number];
  /** Points won in tricks in this hand, per team. */
  trickPoints: [number, number];
  /** The score of the match, per team. */
  score: [number, number];
  /** Every finished hand of the match, oldest first. */
  history: ShelemHandSummary[];
}

export type ShelemAction =
  | { type: "bid"; bid: ShelemBid }
  | { type: "pass" }
  /** Put these 4 cards down. Only the declarer does this, once a hand. */
  | { type: "discard"; cards: Card[] }
  | { type: "playCard"; card: Card };

/**
 * One entry in the list of legal actions. It is the same as the action,
 * but for `discard`: there are too many sets of 4 cards to list. The entry
 * says to choose `count` different cards from `from`.
 */
export type ShelemLegal =
  | { type: "bid"; bid: ShelemBid }
  | { type: "pass" }
  | { type: "discard"; count: number; from: Card[] }
  | { type: "playCard"; card: Card };

export type ShelemEvent =
  | { type: "handStarted"; handNumber: number; dealer: Seat }
  /** Every seat got `count` cards, `firstSeat` first. `widow` cards are left. */
  | { type: "dealt"; firstSeat: Seat; count: number; widow: number }
  | { type: "bid"; seat: Seat; bid: ShelemBid }
  | { type: "passed"; seat: Seat }
  /**
   * The three seats after the dealer passed, so nobody bid. The dealer is
   * not asked: the cards are dealt again at once. A `dealt` event follows.
   * The hand number, the dealer and the score stay the same. `redeals`
   * counts the redeals of this hand, this one too: 1, 2, ...
   */
  | { type: "allPassed"; handNumber: number; dealer: Seat; redeals: number }
  | { type: "biddingEnded"; declarer: Seat; bid: ShelemBid }
  /** The declarer took up the widow. Nobody else sees the cards. */
  | { type: "widowTaken"; seat: Seat; count: number }
  /** The declarer put cards down, face down. */
  | { type: "discarded"; seat: Seat; count: number }
  | { type: "cardPlayed"; seat: Seat; card: Card }
  /** The first card of the declarer made this suit trump. */
  | { type: "trumpChosen"; seat: Seat; suit: Suit }
  | {
      type: "trickWon";
      seat: Seat;
      team: Team;
      plays: TrickPlay[];
      /** What this trick is worth. */
      points: number;
      tricksWon: [number, number];
      trickPoints: [number, number];
    }
  | ({ type: "handEnded" } & ShelemHandSummary)
  | { type: "matchEnded"; winner: Team; score: [number, number] };

export interface ShelemView extends BaseView<ShelemLegal> {
  options: ShelemRules;
  phase: ShelemPhase;
  handNumber: number;
  dealer: Seat;
  /**
   * How many times the cards of this hand were dealt again because the
   * three seats after the dealer passed. 0 for a hand that was dealt once.
   */
  redeals: number;
  turn: Seat | null;
  /**
   * The viewer's own cards, in the order dealt, or sorted by suit and rank
   * after a light shuffle. Empty for a spectator. In the `discard` phase
   * the last 4 cards of the declarer are the widow.
   */
  hand: Card[];
  /** How many cards each seat holds. */
  cardCounts: number[];
  /** How many cards lie in the widow: 4, or 0 once it is taken up. */
  widowCount: number;
  /** The cards the declarer put down. Empty for everyone but the declarer. */
  discard: Card[];
  /** How many cards the declarer put down: 0 or 4. */
  discardCount: number;
  /** Every call since the last deal, oldest first. */
  bidding: ShelemCall[];
  declarer: Seat | null;
  bid: ShelemBid | null;
  trump: Suit | null;
  trick: TrickPlay[];
  completedTricks: ShelemTrick[];
  tricksWon: [number, number];
  /** Points won in tricks so far. The cards put down are not counted yet. */
  trickPoints: [number, number];
  score: [number, number];
  /** Every finished hand of the match, oldest first. */
  history: ShelemHandSummary[];
  result: ShelemResult | null;
}

export interface ShelemResult {
  winner: Team;
  score: [number, number];
}

export interface ShelemTypes extends GameTypes {
  options: ShelemOptions;
  state: ShelemState;
  action: ShelemAction;
  legal: ShelemLegal;
  event: ShelemEvent;
  view: ShelemView;
  result: ShelemResult;
}
