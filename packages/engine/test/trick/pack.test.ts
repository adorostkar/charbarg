import { describe, expect, it } from "vitest";
import {
  createRng,
  cutPack,
  gatherPlayedHand,
  OVERHAND_PACKET_MAX,
  overhandPass,
  readShuffleLevel,
  seedRng,
  sortedCards,
  standardDeck,
  tablePack,
  turnDeal,
  type Card,
  type Rng,
} from "../../src/index.ts";

/** A random source that gives the same number every time. */
const always = (n: number): Rng => ({
  int: () => n,
  state: () => seedRng("stub"),
});

const DECK = standardDeck();

describe("shuffle levels", () => {
  it("reads a level, and takes a missing one as the full shuffle", () => {
    expect(readShuffleLevel(undefined)).toBe("full");
    expect(readShuffleLevel("full")).toBe("full");
    expect(readShuffleLevel("light")).toBe("light");
    expect(readShuffleLevel("barely")).toBe("barely");
  });

  it("refuses anything else", () => {
    for (const value of ["none", "Light", "", 1, true, null, {}, ["light"]]) {
      expect(() => readShuffleLevel(value)).toThrow("shuffle must be one of");
    }
  });
});

describe("cards in a fixed order", () => {
  it("sorts by suit, then from low to high", () => {
    expect(sortedCards(["AS", "2H", "TC", "2C", "KH", "9D", "AC"])).toEqual([
      ...["2C", "TC", "AC"],
      "9D",
      ...["2H", "KH"],
      "AS",
    ]);
    expect(sortedCards(standardDeck().reverse())).toEqual(standardDeck());
  });

  it("gives the same order for the same cards, however they came", () => {
    const hand: Card[] = ["7D", "QS", "3C", "KD"];
    const other: Card[] = ["KD", "3C", "QS", "7D"];
    expect(sortedCards(hand)).toEqual(sortedCards(other));
    // The list it is given stays as it is.
    expect(hand).toEqual(["7D", "QS", "3C", "KD"]);
  });
});

describe("the hand that nobody sees", () => {
  it("is played out and gathered trick by trick", () => {
    // Seat 0 leads. Spades are its longest suit, so they are trump.
    const hands: Card[][] = [
      ["AS", "KS"],
      ["2S", "3H"],
      ["QS", "4H"],
      ["5S", "6D"],
    ];
    // Seat 0 wins both tricks. The card nobody got goes under its stack.
    expect(gatherPlayedHand(hands, ["2C"])).toEqual([
      ...["AS", "2S", "QS", "5S"],
      ...["KS", "3H", "4H", "6D"],
      "2C",
    ]);
  });

  it("lets a seat win as cheaply as it can, and trump when it has no card", () => {
    // Hearts are trump. Seat 0 leads the king of hearts. Seat 1 wins with
    // the ace, and the others throw their lowest heart.
    // Seat 1 leads the king of clubs. Seat 2 has no club and trumps.
    // Seat 2 leads its diamond. Seat 3 plays higher, seat 0 trumps.
    const hands: Card[][] = [
      ["KH", "QH", "2C"],
      ["AH", "3H", "KC"],
      ["9H", "2H", "7D"],
      ["4H", "5C", "8D"],
    ];
    expect(gatherPlayedHand(hands, [])).toEqual([
      // The stack of seats 0 and 2, the side that led first.
      ...["KC", "9H", "5C", "2C"],
      ...["7D", "8D", "QH", "3H"],
      // The stack of seats 1 and 3.
      ...["KH", "AH", "2H", "4H"],
    ]);
  });

  it("leaves a trick that the partner is winning", () => {
    // Seat 2 holds the ace of spades, but the king of its partner wins.
    const hands: Card[][] = [
      ["KS", "2D"],
      ["3S", "3D"],
      ["AS", "2S"],
      ["4S", "4D"],
    ];
    expect(gatherPlayedHand(hands, []).slice(0, 4)).toEqual([
      ...["KS", "3S", "2S", "4S"],
    ]);
  });

  it("keeps every card, each one once", () => {
    const hands = [0, 1, 2, 3].map((seat) =>
      DECK.slice(seat * 12, seat * 12 + 12),
    );
    const pack = gatherPlayedHand(hands, DECK.slice(48));
    expect([...pack].sort()).toEqual([...DECK].sort());
    expect(hands[0]).toHaveLength(12);
  });
});

describe("the hand shuffle and the cut", () => {
  const pack: Card[] = ["2C", "3C", "4C", "5C", "6C", "7C", "8C", "9C"];

  it("turns the order of the packets round, not the cards inside them", () => {
    // Every packet has 3 cards: 2-3-4, 5-6-7 and 8-9.
    expect(overhandPass(pack, always(2))).toEqual([
      ...["8C", "9C"],
      ...["5C", "6C", "7C"],
      ...["2C", "3C", "4C"],
    ]);
    // With packets of one card the whole pack is turned round.
    expect(overhandPass(pack, always(0))).toEqual([...pack].reverse());
  });

  it("takes packets of 1 to 9 cards", () => {
    const rng = createRng(seedRng("packets"));
    const sizes = new Set<number>();
    for (let i = 0; i < 200; i++) {
      // The last packet of a pass keeps its place at the top of the result.
      const result = overhandPass(DECK, rng);
      const start = DECK.indexOf(result[0]!);
      sizes.add(DECK.length - start);
      expect([...result].sort()).toEqual([...DECK].sort());
    }
    expect(Math.min(...sizes)).toBe(1);
    expect(Math.max(...sizes)).toBe(OVERHAND_PACKET_MAX);
  });

  it("cuts the pack at one place", () => {
    expect(cutPack(pack, always(3))).toEqual([
      ...["5C", "6C", "7C", "8C", "9C"],
      ...["2C", "3C", "4C"],
    ]);
    expect(cutPack(pack, always(0))).toEqual(pack);
  });

  it("can make every card the top card with a cut", () => {
    const rng = createRng(seedRng("cuts"));
    const tops = new Set<Card>();
    for (let i = 0; i < 2000; i++) tops.add(cutPack(DECK, rng)[0]!);
    expect(tops.size).toBe(52);
  });
});

describe("the seat that gets the first packet", () => {
  // Two rounds: 2 cards each, then 1 card each. Two cards are left.
  const pack: Card[] = [
    ...(["2C", "3C", "4C", "5C", "6C", "7C", "8C", "9C"] as const),
    ...(["2D", "3D", "4D", "5D"] as const),
    ...(["AS", "KS"] as const),
  ];

  it("leaves the pack as it is when the first seat gets it", () => {
    expect(turnDeal(pack, [2, 1], 0)).toEqual(pack);
  });

  it("moves the packets of every round by the same number of seats", () => {
    expect(turnDeal(pack, [2, 1], 1)).toEqual([
      // The first seat gets what the second seat would have got.
      ...["4C", "5C", "6C", "7C", "8C", "9C", "2C", "3C"],
      ...["3D", "4D", "5D", "2D"],
      ...["AS", "KS"],
    ]);
    expect(turnDeal(pack, [2, 1], 3).slice(0, 2)).toEqual(["8C", "9C"]);
  });

  it("gives every seat the same cards as before, only to another seat", () => {
    const hands = (cards: Card[]) =>
      [0, 1, 2, 3].map((seat) => [
        ...cards.slice(seat * 2, seat * 2 + 2),
        cards[8 + seat],
      ]);
    const before = hands(pack);
    for (const turn of [1, 2, 3]) {
      const after = hands(turnDeal(pack, [2, 1], turn));
      for (const seat of [0, 1, 2, 3]) {
        expect(after[seat]).toEqual(before[(seat + turn) % 4]);
      }
    }
  });
});

describe("a pack for a light deal", () => {
  const packOf = (seed: string, level: "light" | "barely") =>
    tablePack(createRng(seedRng(seed)), level, [4, 4, 4]);

  it("holds all 52 cards, each one once", () => {
    for (let i = 0; i < 50; i++) {
      for (const level of ["light", "barely"] as const) {
        expect([...packOf(`cards-${i}`, level)].sort()).toEqual(
          [...DECK].sort(),
        );
      }
    }
  });

  it("is the same for the same random numbers, and another for others", () => {
    expect(packOf("a", "light")).toEqual(packOf("a", "light"));
    expect(packOf("a", "light")).not.toEqual(packOf("b", "light"));
    expect(packOf("a", "light")).not.toEqual(packOf("a", "barely"));
  });

  it("has more cards of one suit next to each other than a shuffled pack", () => {
    const sameSuitPairs = (pack: Card[]) =>
      pack.filter((card, i) => i > 0 && pack[i - 1]![1] === card[1]).length;
    let light = 0;
    let barely = 0;
    for (let i = 0; i < 200; i++) {
      light += sameSuitPairs(packOf(`runs-${i}`, "light"));
      barely += sameSuitPairs(packOf(`runs-${i}`, "barely"));
    }
    // A pack with a full shuffle has 12 such pairs on average.
    expect(light / 200).toBeGreaterThan(18);
    expect(barely / 200).toBeGreaterThan(light / 200 + 5);
  });
});
