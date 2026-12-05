import type { Card } from "../../core/cards.ts";
import type { BaseView, GameTypes, Seat } from "../../core/game.ts";
import type { RngState } from "../../core/rng.ts";
import type { Team } from "../../trick/teams.ts";
import type { TrickPlay } from "../../trick/trick.ts";
import type { SpadesBid, SpadesHandScore } from "./scoring.ts";

export const SPADES_SEATS = 4;
/** Every seat gets this many cards. */
export const SPADES_HAND_SIZE = 13;
/** The highest number of tricks a seat may bid. */
export const SPADES_MAX_BID = 13;

/** Spades has no table settings yet. */
export type SpadesOptions = Record<string, never>;

/**
 * - `bidding`: every seat makes one bid, in turn.
 * - `play`: tricks are played.
 * - `finished`: the match is over.
 */
export type SpadesPhase = "bidding" | "play" | "finished";

/** A trick that is over. The first play is the lead. */
export interface SpadesTrick {
  plays: TrickPlay[];
  winner: Seat;
}

/** One finished hand, as a line on the score sheet. It holds no cards. */
export interface SpadesHandSummary extends SpadesHandScore {
  handNumber: number;
  dealer: Seat;
  /** The bid of each seat. */
  bids: SpadesBid[];
  /** The tricks each seat won. */
  tricksWon: number[];
  /** The score of the match after the hand, per team. */
  score: [number, number];
}

/** The full truth of a match. Seats 0 and 2 are team 0, 1 and 3 are team 1. */
export interface SpadesState {
  rng: RngState;
  phase: SpadesPhase;
  /** 1 for the first hand of the match. */
  handNumber: number;
  dealer: Seat;
  /** The seat that must act, or `null` when the match is over. */
  turn: Seat | null;
  /** The cards of each seat, in the order they were dealt. */
  hands: Card[][];
  /**
   * For each seat: true if the seat has looked at its cards. A seat that
   * may bid Blind Nil gets its cards face down. It sees them when it
   * chooses to look, or after it bids Blind Nil.
   */
  looked: boolean[];
  /** The bid of each seat, or `null` if the seat has not bid yet. */
  bids: (SpadesBid | null)[];
  /** True once a spade is played in this hand. Then spades may be led. */
  spadesBroken: boolean;
  /** The trick on the table. */
  trick: TrickPlay[];
  /** The tricks of this hand that are over, oldest first. */
  completedTricks: SpadesTrick[];
  /** Tricks won in this hand, for each seat. */
  tricksWon: number[];
  /** The score of the match, per team. */
  score: [number, number];
  /** The bags each team has now: 0 to 9. */
  bags: [number, number];
  /** Every finished hand of the match, oldest first. */
  history: SpadesHandSummary[];
}

export type SpadesAction =
  /** Look at the cards. After this the seat cannot bid Blind Nil. */
  | { type: "look" }
  | { type: "bid"; bid: SpadesBid }
  | { type: "playCard"; card: Card };

export type SpadesEvent =
  | { type: "handStarted"; handNumber: number; dealer: Seat }
  /** Every seat got `count` cards, starting with `firstSeat`. */
  | { type: "dealt"; firstSeat: Seat; count: number }
  /** The seat looked at its cards and gave up the right to bid Blind Nil. */
  | { type: "looked"; seat: Seat }
  | { type: "bid"; seat: Seat; bid: SpadesBid }
  | { type: "cardPlayed"; seat: Seat; card: Card }
  /** The first spade of the hand was played. Spades may be led from now. */
  | { type: "spadesBroken"; seat: Seat }
  | {
      type: "trickWon";
      seat: Seat;
      team: Team;
      plays: TrickPlay[];
      /** Tricks won in this hand, for each seat. */
      tricksWon: number[];
    }
  | ({ type: "handEnded" } & SpadesHandSummary)
  | { type: "matchEnded"; winner: Team; score: [number, number] };

export interface SpadesView extends BaseView<SpadesAction> {
  phase: SpadesPhase;
  handNumber: number;
  dealer: Seat;
  turn: Seat | null;
  /**
   * The viewer's own cards, in the order dealt. Empty for a spectator, and
   * for a seat that has not looked at its cards yet.
   */
  hand: Card[];
  /** For each seat: true if the seat has looked at its cards. */
  looked: boolean[];
  /** How many cards each seat holds. */
  cardCounts: number[];
  /** The bid of each seat, or `null` if the seat has not bid yet. */
  bids: (SpadesBid | null)[];
  spadesBroken: boolean;
  trick: TrickPlay[];
  completedTricks: SpadesTrick[];
  /** Tricks won in this hand, for each seat. */
  tricksWon: number[];
  score: [number, number];
  /** The bags each team has now: 0 to 9. */
  bags: [number, number];
  /** Every finished hand of the match, oldest first. */
  history: SpadesHandSummary[];
  result: SpadesResult | null;
}

export interface SpadesResult {
  winner: Team;
  score: [number, number];
}

export interface SpadesTypes extends GameTypes {
  options: SpadesOptions;
  state: SpadesState;
  action: SpadesAction;
  legal: SpadesAction;
  event: SpadesEvent;
  view: SpadesView;
  result: SpadesResult;
}
