import { rankOf, type Card } from "../../core/cards.ts";
import {
  readShuffleLevel,
  type LightShuffle,
  type ShuffleLevel,
} from "../../trick/pack.ts";
import { otherTeam, type Team } from "../../trick/teams.ts";

/** All points in one hand: 100 in cards, 12 tricks and the cards put down. */
export const SHELEM_HAND_POINTS = 165;
/** Every trick is worth this much, on top of its cards. */
export const SHELEM_TRICK_POINTS = 5;
/** A Shelem bid wins or loses this much, whatever the points made. */
export const SHELEM_SHELEM_POINTS = 2 * SHELEM_HAND_POINTS;
/** A Blind Shelem bid wins or loses this much. */
export const SHELEM_BLIND_SHELEM_POINTS = 4 * SHELEM_HAND_POINTS;
/** A failed bid costs double if the other team made this much. */
export const SHELEM_DOUBLE_AT = 85;
/** A failed bid costs triple if the other team made this much. */
export const SHELEM_TRIPLE_AT = 125;
/** A team with more than this scores nothing when it does not declare. */
export const SHELEM_SCORE_LOCK = 1000;
/** A team wins with more than this, or with a lead of this much. */
export const SHELEM_GOAL = 1165;

/**
 * A bid is a number of points, or one of the two special bids. With
 * `shelem` the declarer's team must win every trick. `blindShelem` is the
 * same, but the declarer does not take up the widow.
 */
export type ShelemBid = number | "shelem" | "blindShelem";

/** Table settings. A setting that is left out gets its default. */
export interface ShelemOptions {
  /** A made bid scores the bid, not the points made. Off by default. */
  strictMode?: boolean;
  /** A failed bid can cost triple. On by default. */
  triplePenalty?: boolean;
  /**
   * How much the cards are shuffled before every deal of the match:
   * `full` (the default), `light` or `barely`. With less shuffling, hands
   * have longer suits.
   */
  shuffle?: ShuffleLevel;
}

/** The table settings with every default filled in. */
export interface ShelemRules {
  strictMode: boolean;
  triplePenalty: boolean;
  /** `light` or `barely`. Left out when the cards get a full shuffle. */
  shuffle?: LightShuffle;
}

/** Check the table settings and fill in the defaults. */
export function shelemRules(options: unknown): ShelemRules {
  if (typeof options !== "object" || options === null) {
    throw new Error("Shelem options must be an object");
  }
  const rules: ShelemRules = { strictMode: false, triplePenalty: true };
  for (const [key, value] of Object.entries(options)) {
    if (key === "shuffle") {
      const level = readShuffleLevel(value);
      if (level !== "full") rules.shuffle = level;
      continue;
    }
    if (key !== "strictMode" && key !== "triplePenalty") {
      throw new Error(`unknown Shelem option: ${key}`);
    }
    if (value === undefined) continue;
    if (typeof value !== "boolean") {
      throw new Error(`Shelem option ${key} must be true or false`);
    }
    rules[key] = value;
  }
  return rules;
}

/** Ace 10, ten 10, five 5. All other cards are worth nothing. */
export function shelemCardPoints(card: Card): number {
  const rank = rankOf(card);
  return rank === "A" || rank === "T" ? 10 : rank === "5" ? 5 : 0;
}

export function shelemPointsIn(cards: readonly Card[]): number {
  return cards.reduce((sum, card) => sum + shelemCardPoints(card), 0);
}

export interface ShelemHandScore {
  /** True if the declarer's team made its bid. */
  success: boolean;
  /** The points each team scores for the hand. */
  points: [number, number];
}

/**
 * The score of one hand.
 * - `defenderPoints`: what the other team made. The declarer's team made
 *   the rest of the 165.
 * - `totals`: the score of the match before this hand.
 */
export function scoreShelemHand(hand: {
  declarerTeam: Team;
  bid: ShelemBid;
  defenderPoints: number;
  totals: readonly [number, number];
  rules: ShelemRules;
}): ShelemHandScore {
  const { declarerTeam, bid, defenderPoints, totals, rules } = hand;
  const defenders = otherTeam(declarerTeam);
  const declarerPoints = SHELEM_HAND_POINTS - defenderPoints;
  const points: [number, number] = [0, 0];
  let success: boolean;

  if (typeof bid === "number") {
    success = declarerPoints >= bid;
    const times =
      defenderPoints < SHELEM_DOUBLE_AT
        ? 1
        : defenderPoints < SHELEM_TRIPLE_AT || !rules.triplePenalty
          ? 2
          : 3;
    points[declarerTeam] = !success
      ? -bid * times
      : rules.strictMode
        ? bid
        : declarerPoints;
  } else {
    // Every trick has points, so no points means no trick.
    success = defenderPoints === 0;
    const stake =
      bid === "shelem" ? SHELEM_SHELEM_POINTS : SHELEM_BLIND_SHELEM_POINTS;
    points[declarerTeam] = success ? stake : -stake;
  }

  points[defenders] =
    totals[defenders] > SHELEM_SCORE_LOCK ? 0 : defenderPoints;
  return { success, points };
}

/**
 * The winner of the match, or `null` if play goes on. The match ends when a
 * team has more than 1165, or leads by 1165 or more. The team with the
 * higher score wins. If the scores are equal, play goes on.
 */
export function shelemMatchWinner(
  score: readonly [number, number],
): Team | null {
  const [a, b] = score;
  const crossedGoal = a > SHELEM_GOAL || b > SHELEM_GOAL;
  const leadReached = Math.abs(a - b) >= SHELEM_GOAL;
  if ((!crossedGoal && !leadReached) || a === b) return null;
  return a > b ? 0 : 1;
}
