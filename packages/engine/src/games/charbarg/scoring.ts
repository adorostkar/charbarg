import { rankOf, suitOf, type Card } from "../../core/cards.ts";

/** The side with the most clubs gets these points. */
export const CHARBARG_CLUBS_POINTS = 7;
export const CHARBARG_TEN_OF_DIAMONDS_POINTS = 3;
export const CHARBARG_TWO_OF_CLUBS_POINTS = 2;
export const CHARBARG_ACE_POINTS = 1;
export const CHARBARG_JACK_POINTS = 1;
export const CHARBARG_SUR_POINTS = 5;

/** The points of one side in one hand, item by item. */
export interface CharbargHandScore {
  /** How many clubs the side captured. */
  clubs: number;
  /** 7 for the side that wins the clubs, 0 for the others. */
  clubsPoints: number;
  /** How many aces the side captured. Each is 1 point. */
  aces: number;
  /** How many jacks the side captured. Each is 1 point. */
  jacks: number;
  /** 3 if the side has the ten of diamonds, 0 if not. */
  tenOfDiamonds: number;
  /** 2 if the side has the two of clubs, 0 if not. */
  twoOfClubs: number;
  /** How many surs the side has at the end of the hand. */
  surs: number;
  /** 5 for each sur. */
  surPoints: number;
  /** All the points of the side in this hand. */
  total: number;
}

/**
 * The side that gets the points for the clubs. `clubs` holds the number of
 * clubs of each side.
 *
 * With two sides, one of them always has 7 clubs or more. With three
 * sides, the side with the most clubs wins. If two sides are level for
 * the most, the third side wins, even though it has the fewest clubs.
 */
export function charbargClubsWinner(clubs: readonly number[]): number {
  const most = Math.max(...clubs);
  const leaders = clubs.flatMap((count, side) =>
    count === most ? [side] : [],
  );
  if (leaders.length === 1) return leaders[0]!;
  const others = clubs.flatMap((count, side) => (count === most ? [] : [side]));
  if (others.length !== 1) throw new Error("the clubs have no winner");
  return others[0]!;
}

/**
 * The points of every side for one hand. `captured` holds the cards each
 * side won, and `surs` the surs each side has left.
 */
export function scoreCharbargHand(
  captured: readonly (readonly Card[])[],
  surs: readonly number[],
): CharbargHandScore[] {
  const clubs = captured.map(
    (cards) => cards.filter((card) => suitOf(card) === "C").length,
  );
  const clubsWinner = charbargClubsWinner(clubs);
  return captured.map((cards, side) => {
    const count = (rank: string) =>
      cards.filter((card) => rankOf(card) === rank).length;
    const score = {
      clubs: clubs[side]!,
      clubsPoints: side === clubsWinner ? CHARBARG_CLUBS_POINTS : 0,
      aces: count("A"),
      jacks: count("J"),
      tenOfDiamonds: cards.includes("TD") ? CHARBARG_TEN_OF_DIAMONDS_POINTS : 0,
      twoOfClubs: cards.includes("2C") ? CHARBARG_TWO_OF_CLUBS_POINTS : 0,
      surs: surs[side] ?? 0,
      surPoints: (surs[side] ?? 0) * CHARBARG_SUR_POINTS,
    };
    const total =
      score.clubsPoints +
      score.aces * CHARBARG_ACE_POINTS +
      score.jacks * CHARBARG_JACK_POINTS +
      score.tenOfDiamonds +
      score.twoOfClubs +
      score.surPoints;
    return { ...score, total };
  });
}
