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

export function makeCard(rank: Rank, suit: Suit): Card {
  return `${rank}${suit}`;
}

export function rankOf(card: Card): Rank {
  return card[0] as Rank;
}

export function suitOf(card: Card): Suit {
  return card[1] as Suit;
}

/** The strength of a card when the ace is high: 2 for a two, 14 for an ace. */
export function aceHighValue(card: Card): number {
  return RANKS.indexOf(rankOf(card)) + 2;
}

/** True if the value is a card. Use it on data that comes from a browser. */
export function isCard(value: unknown): value is Card {
  return (
    typeof value === "string" &&
    value.length === 2 &&
    (RANKS as readonly string[]).includes(value[0]!) &&
    (SUITS as readonly string[]).includes(value[1]!)
  );
}

/** The 52 cards, in a fixed order. */
export function standardDeck(): Card[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => makeCard(rank, suit)));
}
