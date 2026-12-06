import { z } from "zod";

/** The games of the site. A server may host only some of them. */
export const GAME_IDS = [
  "hokm",
  "shelem",
  "spades",
  "twenty-one",
  "poker",
  "charbarg",
] as const;
export const GameId = z.enum(GAME_IDS);
export type GameId = z.infer<typeof GameId>;

export const POKER_VARIANTS = ["holdem", "omaha", "five-card-draw"] as const;
export type PokerVariant = (typeof POKER_VARIANTS)[number];

/** How many seats a table can have: from `min` to `max`. */
export interface SeatRange {
  min: number;
  max: number;
}

/** The table rules that depend on the game. */
export interface GameRules {
  /**
   * What the money field of a new table means.
   * - `match`: a stake per match.
   * - `buy-in`: what a player brings to the table.
   * - `none`: the game is for fun. The stake must be 0.
   */
  stake: "match" | "buy-in" | "none";
  /** May the host allow bots at this table? */
  bots: boolean;
  /**
   * May a person sit down while a game is in play? They join at the next
   * hand.
   */
  joinInPlay: boolean;
  /** The variants to choose from. Empty if the game has only one form. */
  variants: readonly string[];
  /**
   * How many seats a table of this game has. Where `min` and `max` are not
   * the same, the host chooses. A variant can have its own range: use
   * `seatRange`.
   */
  seats: SeatRange;
}

const FOUR: SeatRange = { min: 4, max: 4 };

export const GAME_RULES: Record<GameId, GameRules> = {
  hokm: {
    stake: "match",
    bots: true,
    joinInPlay: false,
    variants: [],
    seats: FOUR,
  },
  shelem: {
    stake: "match",
    bots: true,
    joinInPlay: false,
    variants: [],
    seats: FOUR,
  },
  spades: {
    stake: "match",
    bots: true,
    joinInPlay: false,
    variants: [],
    seats: FOUR,
  },
  // With 4 seats, Charbarg is played as two teams.
  charbarg: {
    stake: "match",
    bots: true,
    joinInPlay: false,
    variants: [],
    seats: { min: 2, max: 4 },
  },
  // A table of 21 always has 5 seats. One person is enough to play.
  "twenty-one": {
    stake: "none",
    bots: false,
    joinInPlay: true,
    variants: [],
    seats: { min: 5, max: 5 },
  },
  poker: {
    stake: "buy-in",
    bots: true,
    joinInPlay: true,
    variants: POKER_VARIANTS,
    seats: { min: 2, max: 9 },
  },
};

/** Five-Card Draw needs more cards per seat, so it has fewer seats. */
const FIVE_CARD_DRAW_MAX_SEATS = 6;

/** How many seats a table of this game and variant can have. */
export function seatRange(game: GameId, variant: string | null): SeatRange {
  const { seats } = GAME_RULES[game];
  return game === "poker" && variant === "five-card-draw"
    ? { min: seats.min, max: FIVE_CARD_DRAW_MAX_SEATS }
    : seats;
}

/**
 * The sides of a table: for each side, the seats of the table that play
 * together. Hokm, Shelem and Spades are played by two sides of two, and
 * so is Charbarg with 4 seats: the people who sit across from each
 * other are one side. `null` where every seat plays for itself.
 *
 * The seats count as they are when the match starts. Before that the
 * host can arrange them: see `swapSeats` and `shuffleSeats`.
 */
export function tableSides(game: GameId, seats: number): number[][] | null {
  const pairs =
    game === "hokm" ||
    game === "shelem" ||
    game === "spades" ||
    (game === "charbarg" && seats === 4);
  return pairs
    ? [
        [0, 2],
        [1, 3],
      ]
    : null;
}

/** The six quick reactions a player can send at a table. */
export const REACTIONS = [
  "nice-one",
  "well-played",
  "oof",
  "wow",
  "hurry-up",
  "lucky",
] as const;
export const Reaction = z.enum(REACTIONS);
export type Reaction = z.infer<typeof Reaction>;
