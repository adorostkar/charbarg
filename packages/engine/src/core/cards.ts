/** Clubs, diamonds, hearts, spades. */
export const SUITS = ["C", "D", "H", "S"] as const;
export type Suit = (typeof SUITS)[number];

/** From low to high, with the ace high. "T" is the ten. */
export const RANKS = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "T",
  "J",
  "Q",
  "K",
  "A",
] as const;
export type Rank = (typeof RANKS)[number];

/** A card is two letters: rank, then suit. "AS" is the ace of spades. */
export type Card = `${Rank}${Suit}`;
