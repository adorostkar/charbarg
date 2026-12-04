import { describe, expect, it } from "vitest";
import {
  followSuitCards,
  nextSeat,
  partnerOf,
  teamOf,
  winningPlay,
  type Card,
  type TrickPlay,
} from "../../src/index.ts";

/** Plays by seats 0, 1, 2, ... in order. */
function plays(...cards: Card[]): TrickPlay[] {
  return cards.map((card, seat) => ({ seat, card }));
}

describe("following suit", () => {
  const hand: Card[] = ["AS", "3S", "KH", "2D"];

  it("allows any card on the lead", () => {
    expect(followSuitCards(hand, [])).toEqual(hand);
  });

  it("allows only the suit led when the hand has it", () => {
    expect(followSuitCards(hand, plays("5S"))).toEqual(["AS", "3S"]);
    expect(followSuitCards(hand, plays("5H", "AS"))).toEqual(["KH"]);
  });

  it("allows any card when the hand does not have the suit led", () => {
    expect(followSuitCards(hand, plays("5C"))).toEqual(hand);
  });
});

describe("trick winner", () => {
  it("is the highest card of the suit led when no trump is played", () => {
    expect(winningPlay(plays("9H", "KH", "AS", "2H"), "C").seat).toBe(1);
    expect(winningPlay(plays("9H", "AD", "AS", "AC"), null).seat).toBe(0);
  });

  it("is the highest trump when a trump is played", () => {
    expect(winningPlay(plays("AH", "2C", "KH", "QH"), "C").seat).toBe(1);
    expect(winningPlay(plays("AH", "2C", "KH", "9C"), "C").seat).toBe(3);
    expect(winningPlay(plays("5C", "AH", "TC", "AS"), "C").seat).toBe(2);
  });

  it("can be asked before the trick is full", () => {
    expect(winningPlay(plays("9H", "JH"), "S").seat).toBe(1);
    expect(() => winningPlay([], "S")).toThrow();
  });
});

describe("seats and teams", () => {
  it("goes round the table in seat order", () => {
    expect([0, 1, 2, 3].map((seat) => nextSeat(seat, 4))).toEqual([1, 2, 3, 0]);
  });

  it("puts partners across from each other", () => {
    expect([0, 1, 2, 3].map(teamOf)).toEqual([0, 1, 0, 1]);
    expect([0, 1, 2, 3].map(partnerOf)).toEqual([2, 3, 0, 1]);
  });
});
