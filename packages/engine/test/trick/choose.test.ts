import { describe, expect, it } from "vitest";
import {
  aceHighValue,
  isTopCard,
  lowestCard,
  pickCard,
  winningCards,
  type Card,
  type TrickPlay,
} from "../../src/index.ts";

describe("choosing a card", () => {
  it("picks the card with the lowest cost, the first one on a tie", () => {
    const cards: Card[] = ["9H", "4C", "4D", "KS"];
    expect(pickCard(cards, aceHighValue)).toBe("4C");
    expect(pickCard(cards, (card) => -aceHighValue(card))).toBe("KS");
    expect(() => pickCard([], aceHighValue)).toThrow("no cards");
  });

  it("counts a trump as higher than any other card", () => {
    const cards: Card[] = ["2S", "KH", "7D"];
    expect(lowestCard(cards, "S")).toBe("7D");
    expect(lowestCard(cards, "D")).toBe("2S");
    expect(lowestCard(cards, null)).toBe("2S");
    expect(lowestCard(["QS", "3S"], "S")).toBe("3S");
  });

  it("knows a top card: all higher cards of its suit have been seen", () => {
    expect(isTopCard("AD", new Set())).toBe(true);
    expect(isTopCard("KD", new Set())).toBe(false);
    expect(isTopCard("KD", new Set<Card>(["AD"]))).toBe(true);
    expect(isTopCard("QD", new Set<Card>(["AD", "KH"]))).toBe(false);
    expect(isTopCard("QD", new Set<Card>(["AD", "KD"]))).toBe(true);
  });

  it("finds the cards that would win the trick so far", () => {
    const plays: TrickPlay[] = [
      { seat: 0, card: "TH" },
      { seat: 1, card: "QH" },
    ];
    const hand: Card[] = ["KH", "JH", "2S", "AD"];
    // Spades are trump: the king of hearts and the trump win.
    expect(winningCards(hand, plays, 2, "S")).toEqual(["KH", "2S"]);
    expect(winningCards(hand, plays, 2, null)).toEqual(["KH"]);
    // Any card wins a trick with no card in it yet.
    expect(winningCards(hand, [], 2, "S")).toEqual(hand);
  });
});
