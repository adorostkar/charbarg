import type { Seat } from "../../core/game.ts";
import { otherTeam, teamOf, type Team } from "../../trick/teams.ts";

/** The first team with this many points wins the match. */
export const SPADES_GOAL = 500;
/** A team with this score or less loses the match. */
export const SPADES_LOSING_SCORE = -200;
/** Each trick of a made bid is worth this much. A failed bid loses it. */
export const SPADES_TRICK_POINTS = 10;
/** A Nil bid wins or loses this much. */
export const SPADES_NIL_POINTS = 100;
/** A Blind Nil bid wins or loses this much. */
export const SPADES_BLIND_NIL_POINTS = 200;
/** A team that has this many bags loses points and gives the bags back. */
export const SPADES_BAG_LIMIT = 10;
export const SPADES_BAG_PENALTY = 100;
/** A team must be this far behind to bid Blind Nil. */
export const SPADES_BLIND_NIL_DEFICIT = 100;

/**
 * A bid is a number of tricks from 1 to 13, or one of the two bids to win
 * no trick at all. `blindNil` is a Nil bid made before looking at the cards.
 */
export type SpadesBid = number | "nil" | "blindNil";

export const isSpadesNil = (bid: SpadesBid | null) =>
  bid === "nil" || bid === "blindNil";

export interface SpadesHandScore {
  /** Bags each team took in this hand. */
  bagsTaken: [number, number];
  /** Points each team lost in this hand for having 10 bags. */
  bagPenalty: [number, number];
  /** Points each team scored for the hand. The bag penalty is in it. */
  points: [number, number];
  /** Bags each team has after the hand: 0 to 9. */
  bags: [number, number];
}

/**
 * The score of one hand.
 * - `bids` and `tricksWon`: one entry for each seat.
 * - `bags`: the bags each team had before the hand.
 *
 * The number bids of two partners are added up. The team gets 10 points
 * for each trick it bid, and 1 point for each trick more (a bag). If it
 * won fewer tricks, it loses 10 points for each trick it bid.
 *
 * A Nil is scored on its own. The tricks of a seat that bid Nil do not
 * help the bid of its partner. They are bags.
 */
export function scoreSpadesHand(hand: {
  bids: readonly SpadesBid[];
  tricksWon: readonly number[];
  bags: readonly [number, number];
}): SpadesHandScore {
  const score: SpadesHandScore = {
    bagsTaken: [0, 0],
    bagPenalty: [0, 0],
    points: [0, 0],
    bags: [0, 0],
  };
  for (const team of [0, 1] as const) {
    let points = 0;
    let bid = 0;
    let tricks = 0;
    let bagsTaken = 0;
    hand.bids.forEach((seatBid, seat) => {
      if (teamOf(seat) !== team) return;
      const won = hand.tricksWon[seat] ?? 0;
      if (typeof seatBid === "number") {
        bid += seatBid;
        tricks += won;
        return;
      }
      const stake =
        seatBid === "nil" ? SPADES_NIL_POINTS : SPADES_BLIND_NIL_POINTS;
      points += won === 0 ? stake : -stake;
      bagsTaken += won;
    });
    if (tricks >= bid) {
      points += SPADES_TRICK_POINTS * bid;
      bagsTaken += tricks - bid;
    } else {
      points -= SPADES_TRICK_POINTS * bid;
    }
    // Every bag is worth 1 point. Every 10th bag costs 100 points.
    const bags = hand.bags[team] + bagsTaken;
    const penalty = Math.floor(bags / SPADES_BAG_LIMIT) * SPADES_BAG_PENALTY;
    score.bagsTaken[team] = bagsTaken;
    score.bagPenalty[team] = penalty;
    score.points[team] = points + bagsTaken - penalty;
    score.bags[team] = bags % SPADES_BAG_LIMIT;
  }
  return score;
}

/**
 * The winner of the match, or `null` if play goes on. The match ends when a
 * team has 500 or more, or -200 or less. The team with the higher score
 * wins. If the scores are equal, play goes on.
 */
export function spadesMatchWinner(
  score: readonly [number, number],
): Team | null {
  const [a, b] = score;
  const isOver = score.some(
    (points) => points >= SPADES_GOAL || points <= SPADES_LOSING_SCORE,
  );
  if (!isOver || a === b) return null;
  return a > b ? 0 : 1;
}

/** True if the seat may bid Blind Nil: its team is 100 or more behind. */
export function canBidSpadesBlindNil(
  score: readonly [number, number],
  seat: Seat,
): boolean {
  const team = teamOf(seat);
  return score[otherTeam(team)] - score[team] >= SPADES_BLIND_NIL_DEFICIT;
}
