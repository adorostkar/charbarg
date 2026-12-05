import { describe, expect, it } from "vitest";
import {
  createRng,
  seedRng,
  spades,
  spadesBot,
  spadesBotBid,
  type Card,
  type Seat,
  type SpadesState,
} from "../../../src/index.ts";
import { biddingState, playState } from "./support.ts";

const rng = createRng(seedRng("any"));

function botMove(state: SpadesState, seat: Seat = state.turn!) {
  return spadesBot(spades.view(state, seat), rng);
}

/** Seat 0 is to lead from this hand. */
function lead(hand: Card[], overrides: Partial<SpadesState> = {}) {
  return botMove(playState({ hands: [hand, [], [], []], ...overrides }));
}

/** Seat 3 is to play its hand to a trick started by seats 0, 1 and 2. */
function lastToPlay(
  hand: Card[],
  trick: Card[],
  overrides: Partial<SpadesState> = {},
) {
  const state = playState({
    turn: 3,
    hands: [[], [], [], hand],
    trick: trick.map((card, seat) => ({ seat, card })),
    ...overrides,
  });
  return botMove(state);
}

describe("Spades bot: bidding", () => {
  it("looks at its cards and does not bid Blind Nil", () => {
    const state = biddingState({
      score: [0, 100],
      looked: [false, true, false, true],
    });
    expect(botMove(state)).toEqual({ type: "look" });
  });

  it("bids the tricks its hand should win", () => {
    // Ace, king and 5 spades in all: 4. Two aces: 2. A king with a card: 0.5.
    // The half trick counts as one.
    const hand: Card[] = [
      ...(["AS", "KS", "9S", "8S", "7S", "AH", "4H"] as const),
      ...(["AD", "KC", "3C", "2C", "9D", "8D"] as const),
    ];
    expect(spadesBotBid(hand)).toBe(7);
    const state = biddingState({ hands: [hand, [], [], []] });
    expect(botMove(state)).toEqual({ type: "bid", bid: 7 });
  });

  it("bids 1 with a weak hand that could still win a trick", () => {
    // The jack of spades is too high for a Nil.
    const hand: Card[] = ["JS", "4S", "9H", "8H", "7D", "6D", "5C", "4C"];
    expect(spadesBotBid(hand)).toBe(1);
  });

  it("bids Nil with a hand of low cards and few low spades", () => {
    const hand: Card[] = ["TS", "4S", "9H", "8H", "7D", "6D", "5C", "4C"];
    expect(spadesBotBid(hand)).toBe("nil");
  });
});

describe("Spades bot: play for tricks", () => {
  it("leads a card that cannot be beaten in its suit", () => {
    expect(lead(["7C", "AD", "3D"])).toEqual({ type: "playCard", card: "AD" });
  });

  it("leads low when it has no top card", () => {
    expect(lead(["QC", "4D", "9S"])).toEqual({ type: "playCard", card: "4D" });
  });

  it("wins a trick as cheaply as it can", () => {
    expect(lastToPlay(["AH", "JH", "3H"], ["TH", "5H", "2H"])).toEqual({
      type: "playCard",
      card: "JH",
    });
  });

  it("does not waste a high card on a trick its partner is winning", () => {
    // Seat 1 is the partner of seat 3 and wins with the king.
    expect(lastToPlay(["AH", "3H"], ["TH", "KH", "2H"])).toEqual({
      type: "playCard",
      card: "3H",
    });
  });

  it("trumps a trick the other team is winning, with its lowest spade", () => {
    expect(lastToPlay(["QS", "2S", "4D"], ["KH", "TH", "2H"])).toEqual({
      type: "playCard",
      card: "2S",
    });
  });
});

describe("Spades bot: play to stay away from tricks", () => {
  // Seats 1 and 3 bid 3 and 3, and have won 6 tricks: the bid is made.
  const made = { tricksWon: [2, 3, 1, 3] };

  it("plays its highest card that does not win, once the bid is made", () => {
    expect(lastToPlay(["AH", "JH", "3H"], ["QH", "5H", "2H"], made)).toEqual({
      type: "playCard",
      card: "JH",
    });
  });

  it("leads its lowest card once the bid is made", () => {
    const state = playState({
      turn: 3,
      hands: [[], [], [], ["AD", "4D", "7C"]],
      ...made,
    });
    expect(botMove(state)).toEqual({ type: "playCard", card: "4D" });
  });

  it("plays under the winning card when it bid Nil", () => {
    const nil = { bids: [3, 3, 3, "nil" as const] };
    expect(lastToPlay(["AH", "JH", "3H"], ["QH", "5H", "2H"], nil)).toEqual({
      type: "playCard",
      card: "JH",
    });
  });

  it("throws its highest card away when it bid Nil and cannot follow", () => {
    const nil = { bids: [3, 3, 3, "nil" as const] };
    expect(lastToPlay(["AD", "9C", "3C"], ["QH", "5H", "2H"], nil)).toEqual({
      type: "playCard",
      card: "AD",
    });
  });

  it("takes the trick from a partner whose Nil is about to fail", () => {
    // Seat 1 bid Nil and is winning with the king. Seat 3 has the ace.
    // Seat 3 made its own bid of 3, so it wants no trick for itself.
    const partnerNil = {
      bids: [3, "nil" as const, 3, 3],
      tricksWon: [2, 0, 1, 3],
    };
    expect(lastToPlay(["AH", "3H"], ["TH", "KH", "2H"], partnerNil)).toEqual({
      type: "playCard",
      card: "AH",
    });
  });
});

describe("Spades bot", () => {
  it("refuses to act for a spectator or a seat with nothing to do", () => {
    const state = playState({ hands: [["7C"], ["8C"], [], []] });
    expect(() => spadesBot(spades.view(state, "spectator"), rng)).toThrow();
    expect(() => botMove(state, 1)).toThrow();
  });
});
