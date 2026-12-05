import { describe, expect, it } from "vitest";
import {
  createRng,
  drawFromTwentyOneShoe,
  isWholeTwentyOneShoe,
  newTwentyOneShoe,
  seedRng,
  standardDeck,
  TWENTY_ONE_CUT,
  TWENTY_ONE_SHOE_SIZE,
  twentyOneShoeCards,
  type Card,
} from "../../../src/index.ts";

const rng = () => createRng(seedRng("shoe"));

describe("21: the shoe", () => {
  it("holds 6 decks: 312 cards, each card 6 times", () => {
    const cards = twentyOneShoeCards();
    expect(cards).toHaveLength(312);
    expect(TWENTY_ONE_SHOE_SIZE).toBe(312);
    for (const card of standardDeck()) {
      expect(cards.filter((c) => c === card)).toHaveLength(6);
    }
  });

  it("puts the cut card a quarter of the shoe from the end", () => {
    expect(TWENTY_ONE_CUT).toBe(78);
  });

  it("makes a new shoe that is whole, shuffled and has no discards", () => {
    const shoe = newTwentyOneShoe(rng());
    expect(isWholeTwentyOneShoe(shoe)).toBe(true);
    expect(shoe.discards).toEqual([]);
    expect(shoe.cards).not.toEqual(twentyOneShoeCards());
    expect(shoe.cards).toEqual(newTwentyOneShoe(rng()).cards);
    const other = newTwentyOneShoe(createRng(seedRng("another")));
    expect(shoe.cards).not.toEqual(other.cards);
  });

  it("sees a shoe that is not whole", () => {
    const whole = newTwentyOneShoe(rng());
    const [first, ...rest] = whole.cards;
    expect(isWholeTwentyOneShoe({ cards: rest, discards: [first!] })).toBe(
      true,
    );
    expect(isWholeTwentyOneShoe({ cards: rest, discards: [] })).toBe(false);
    expect(
      isWholeTwentyOneShoe({ cards: whole.cards, discards: [first!] }),
    ).toBe(false);
    // The right number of cards, but one card 7 times and another 5 times.
    const other = rest.find((card) => card !== first)!;
    const swapped = whole.cards.map((card, i) =>
      i === whole.cards.indexOf(other) ? first! : card,
    );
    expect(isWholeTwentyOneShoe({ cards: swapped, discards: [] })).toBe(false);
    const withJunk = [...rest, "XX" as Card];
    expect(isWholeTwentyOneShoe({ cards: withJunk, discards: [] })).toBe(false);
    expect(isWholeTwentyOneShoe(null as never)).toBe(false);
    expect(isWholeTwentyOneShoe({ cards: "AS" } as never)).toBe(false);
  });

  it("deals from the front of the shoe", () => {
    const shoe = { cards: ["AS", "KD", "2C"] as Card[], discards: [] };
    expect(drawFromTwentyOneShoe(shoe, rng())).toEqual({
      card: "AS",
      shuffled: false,
    });
    expect(shoe.cards).toEqual(["KD", "2C"]);
  });

  it("shuffles the discards into a new shoe when the shoe is empty", () => {
    const discards: Card[] = ["AS", "KD", "2C", "9H", "5S", "7D", "JC", "3H"];
    const shoe = { cards: [] as Card[], discards: [...discards] };
    const { card, shuffled } = drawFromTwentyOneShoe(shoe, rng());
    expect(shuffled).toBe(true);
    expect(shoe.discards).toEqual([]);
    expect([card, ...shoe.cards].sort()).toEqual([...discards].sort());
    expect([card, ...shoe.cards]).not.toEqual(discards);
  });

  it("throws when there is no card at all to deal", () => {
    expect(() =>
      drawFromTwentyOneShoe({ cards: [], discards: [] }, rng()),
    ).toThrow("no cards left");
  });
});
