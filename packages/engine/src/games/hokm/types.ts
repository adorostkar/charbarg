import type { Card, Suit } from "../../core/cards.ts";
import type { BaseView, GameTypes, Seat } from "../../core/game.ts";
import type { RngState } from "../../core/rng.ts";
import type { Team } from "../../trick/teams.ts";
import type { TrickPlay } from "../../trick/trick.ts";

export const HOKM_SEATS = 4;
/** A hand ends as soon as one team has this many tricks. */
export const HOKM_TRICKS_TO_WIN = 7;
/** The match ends as soon as one team has this many points. */
export const HOKM_POINTS_TO_WIN = 7;

/**
 * How much the cards of Hokm can be shuffled. Hokm has no `barely` level:
 * the less the cards are shuffled, the more often the Hakem's side wins a
 * hand, and with `barely` that is too often.
 */
export const HOKM_SHUFFLE_LEVELS = ["full", "light"] as const;
export type HokmShuffleLevel = (typeof HOKM_SHUFFLE_LEVELS)[number];

/** Table settings. A setting that is left out gets its default. */
export interface HokmOptions {
  /**
   * How much the cards are shuffled before every deal of the match:
   * `full` (the default) or `light`. With less shuffling, hands have
   * longer suits.
   */
  shuffle?: HokmShuffleLevel;
}

/**
 * - `chooseTrump`: every seat has 5 cards and the Hakem must pick trump.
 * - `play`: every seat got 13 cards and tricks are played.
 * - `finished`: the match is over.
 */
export type HokmPhase = "chooseTrump" | "play" | "finished";

/** A trick that is over. The first play is the lead. */
export interface HokmTrick {
  plays: TrickPlay[];
  winner: Seat;
}

/** The full truth of a match. Seats 0 and 2 are team 0, 1 and 3 are team 1. */
export interface HokmState {
  rng: RngState;
  /**
   * How much the cards are shuffled before every deal: `light`. Left out
   * when the cards get a full shuffle.
   */
  shuffle?: "light";
  phase: HokmPhase;
  /** 1 for the first hand of the match. */
  handNumber: number;
  hakem: Seat;
  trump: Suit | null;
  /** The seat that must act, or `null` when the match is over. */
  turn: Seat | null;
  /**
   * The cards of each seat, in the order they were dealt. After a light
   * shuffle they are sorted by suit and rank.
   */
  hands: Card[][];
  /** Cards not dealt yet. Empty once trump is chosen. */
  stock: Card[];
  /** The trick on the table. */
  trick: TrickPlay[];
  /** The tricks of this hand that are over, oldest first. */
  completedTricks: HokmTrick[];
  /** Tricks won in this hand, per team. */
  tricksWon: [number, number];
  /** Match points, per team. */
  score: [number, number];
  /** Every finished hand of the match, oldest first. */
  history: HokmHandSummary[];
}

export type HokmAction =
  { type: "chooseTrump"; suit: Suit } | { type: "playCard"; card: Card };

/**
 * How a hand was won.
 * - `none`: the losers took at least one trick. 1 point.
 * - `kot`: the Hakem's team won 7 tricks to 0. 2 points.
 * - `hakemKot`: the other team won 7 tricks to 0. 3 points.
 */
export type HokmKot = "none" | "kot" | "hakemKot";

/** One finished hand, as a line on the score sheet. It holds no cards. */
export interface HokmHandSummary {
  handNumber: number;
  hakem: Seat;
  trump: Suit;
  /** Tricks won in this hand, per team. */
  tricksWon: [number, number];
  winner: Team;
  kot: HokmKot;
  /** Match points the winner got for this hand. */
  points: number;
  /** Match points per team after this hand. */
  score: [number, number];
}

/** One card dealt face up while the first Hakem is chosen. */
export interface HokmDraw {
  seat: Seat;
  card: Card;
}

export type HokmEvent =
  /** Cards were dealt face up until the first ace. That seat is the Hakem. */
  | { type: "hakemChosen"; hakem: Seat; draws: HokmDraw[] }
  | { type: "handStarted"; handNumber: number; hakem: Seat }
  /** Every seat got `count` cards, starting with `firstSeat`. */
  | { type: "dealt"; firstSeat: Seat; count: number }
  | { type: "trumpChosen"; seat: Seat; suit: Suit }
  | { type: "cardPlayed"; seat: Seat; card: Card }
  | {
      type: "trickWon";
      seat: Seat;
      team: Team;
      plays: TrickPlay[];
      tricksWon: [number, number];
    }
  | ({ type: "handEnded" } & HokmHandSummary)
  | { type: "matchEnded"; winner: Team; score: [number, number] };

export interface HokmView extends BaseView<HokmAction> {
  /**
   * How much the cards are shuffled before every deal: `light`. Left out
   * when the cards get a full shuffle.
   */
  shuffle?: "light";
  phase: HokmPhase;
  handNumber: number;
  hakem: Seat;
  trump: Suit | null;
  turn: Seat | null;
  /**
   * The viewer's own cards, in the order dealt, or sorted by suit and rank
   * after a light shuffle. Empty for a spectator.
   */
  hand: Card[];
  /** How many cards each seat holds. */
  cardCounts: number[];
  trick: TrickPlay[];
  completedTricks: HokmTrick[];
  tricksWon: [number, number];
  score: [number, number];
  /** Every finished hand of the match, oldest first. */
  history: HokmHandSummary[];
  result: HokmResult | null;
}

export interface HokmResult {
  winner: Team;
  score: [number, number];
}

export interface HokmTypes extends GameTypes {
  options: HokmOptions;
  state: HokmState;
  action: HokmAction;
  legal: HokmAction;
  event: HokmEvent;
  view: HokmView;
  result: HokmResult;
}
