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

/** A side that holds this many clubs has won the clubs for sure. */
export const CHARBARG_CLUBS_TO_WIN = 7;

/** The points of one side: its cards, its surs, and the clubs if it won them. */
function scoreSide(
  cards: readonly Card[],
  surs: number,
  wonClubs: (clubs: number) => boolean,
): CharbargHandScore {
  const count = (rank: string) =>
    cards.filter((card) => rankOf(card) === rank).length;
  const clubs = cards.filter((card) => suitOf(card) === "C").length;
  const score = {
    clubs,
    clubsPoints: wonClubs(clubs) ? CHARBARG_CLUBS_POINTS : 0,
    aces: count("A"),
    jacks: count("J"),
    tenOfDiamonds: cards.includes("TD") ? CHARBARG_TEN_OF_DIAMONDS_POINTS : 0,
    twoOfClubs: cards.includes("2C") ? CHARBARG_TWO_OF_CLUBS_POINTS : 0,
    surs,
    surPoints: surs * CHARBARG_SUR_POINTS,
  };
  const total =
    score.clubsPoints +
    score.aces * CHARBARG_ACE_POINTS +
    score.jacks * CHARBARG_JACK_POINTS +
    score.tenOfDiamonds +
    score.twoOfClubs +
    score.surPoints;
  return { ...score, total };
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
  return captured.map((cards, side) =>
    scoreSide(cards, surs[side] ?? 0, () => side === clubsWinner),
  );
}

/**
 * The points one side has for sure in a hand that is still going on: the
 * cards it has won so far and the surs it holds now. The clubs count only
 * if the side already has 7 of them or more, because then no other side
 * can win them.
 */
export function charbargPointsSoFar(
  cards: readonly Card[],
  surs: number,
): CharbargHandScore {
  return scoreSide(cards, surs, (clubs) => clubs >= CHARBARG_CLUBS_TO_WIN);
}
