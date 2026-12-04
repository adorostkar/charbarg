import { describe, expect, it } from "vitest";
import {
  aceHighValue,
  createRng,
  isCard,
  rankOf,
  seedRng,
  shuffle,
  standardDeck,
  suitOf,
} from "../../src/index.ts";

describe("cards", () => {
  it("has 52 different cards in a standard deck", () => {
    const deck = standardDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck).size).toBe(52);
    expect(deck.every(isCard)).toBe(true);
  });

  it("reads rank and suit, with the ace high", () => {
    expect(rankOf("TD")).toBe("T");
    expect(suitOf("TD")).toBe("D");
    expect(aceHighValue("2C")).toBe(2);
    expect(aceHighValue("TD")).toBe(10);
    expect(aceHighValue("AS")).toBe(14);
  });

  it("tells cards from other values", () => {
    for (const bad of ["1S", "AX", "10S", "as", "", 7, null, ["AS"]]) {
      expect(isCard(bad)).toBe(false);
    }
  });
});

describe("shuffle", () => {
  it("keeps every card, gives a new order and leaves the input alone", () => {
    const deck = standardDeck();
    const shuffled = shuffle(deck, createRng(seedRng("a")));
    expect(shuffled).not.toEqual(deck);
    expect([...shuffled].sort()).toEqual([...deck].sort());
    expect(deck).toEqual(standardDeck());
  });

  it("gives the same order for the same seed and another for a new seed", () => {
    const order = (seed: string) =>
      shuffle(standardDeck(), createRng(seedRng(seed)));
    expect(order("a")).toEqual(order("a"));
    expect(order("a")).not.toEqual(order("b"));
  });

  it("puts every item in every place about equally often", () => {
    const rng = createRng(seedRng("fair"));
    const counts = [0, 1, 2].map(() => [0, 0, 0]);
    for (let i = 0; i < 30_000; i++) {
      shuffle([0, 1, 2], rng).forEach((item, place) => {
        counts[item]![place]! += 1;
      });
    }
    for (const count of counts.flat()) {
      expect(count).toBeGreaterThan(9_500);
      expect(count).toBeLessThan(10_500);
    }
  });
});
