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
}

export const GAME_RULES: Record<GameId, GameRules> = {
  hokm: { stake: "match", bots: true, joinInPlay: false, variants: [] },
  shelem: { stake: "match", bots: true, joinInPlay: false, variants: [] },
  spades: { stake: "match", bots: true, joinInPlay: false, variants: [] },
  charbarg: { stake: "match", bots: true, joinInPlay: false, variants: [] },
  "twenty-one": { stake: "none", bots: false, joinInPlay: true, variants: [] },
  poker: {
    stake: "buy-in",
    bots: true,
    joinInPlay: true,
    variants: POKER_VARIANTS,
  },
};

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
