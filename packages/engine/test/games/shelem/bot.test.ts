import { describe, expect, it } from "vitest";
import {
  createRng,
  seedRng,
  shelem,
  shelemBidLimit,
  shelemBot,
  type Card,
  type Seat,
  type ShelemCall,
  type ShelemState,
} from "../../../src/index.ts";
import { biddingState, playState } from "./support.ts";

const rng = createRng(seedRng("any"));

function botMove(state: ShelemState, seat: Seat = state.turn!) {
  return shelemBot(shelem.view(state, seat), rng);
}

// No ace and no king, and no suit longer than 3 cards.
const WEAK: Card[] = [
  ...(["QS", "8S", "3S", "QH", "8H", "3H"] as const),
  ...(["JD", "7D", "2D", "JC", "7C", "2C"] as const),
];
// 5 spades with ace and king, an ace and a king. Good for a bid of 135.
const GOOD: Card[] = [
  ...(["AS", "KS", "9S", "8S", "7S", "AH"] as const),
  ...(["4H", "KD", "3D", "2D", "9C", "4C"] as const),
];
// 9 spades from the ace down, and the three other aces.
const HUGE: Card[] = [
  ...(["AS", "KS", "QS", "JS", "TS", "9S"] as const),
  ...(["8S", "7S", "6S", "AH", "AD", "AC"] as const),
];

/** Seat 0 is to call with this hand, after these calls. */
function callWith(hand: Card[], bidding: ShelemCall[] = []) {
  const state = biddingState({ hands: [hand, [], [], []], bidding });
  return botMove(state);
}

/** Seat 3 is to play its hand to a trick started by seats 0, 1 and 2. */
function lastToPlay(hand: Card[], ...trick: Card[]) {
  const state = playState({
    turn: 3,
    hands: [[], [], [], hand],
    trick: trick.map((card, seat) => ({ seat, card })),
  });
  return botMove(state);
}

describe("Shelem bot: bidding", () => {
  it("knows how high it may bid with a hand", () => {
    expect(shelemBidLimit(WEAK)).toBeNull();
    expect(shelemBidLimit(GOOD)).toBe(135);
    expect(shelemBidLimit(HUGE)).toBe("shelem");
  });

  it("passes with a weak hand", () => {
    expect(callWith(WEAK)).toEqual({ type: "pass" });
  });

  it("makes the lowest bid it may make with a good hand", () => {
    expect(callWith(GOOD)).toEqual({ type: "bid", bid: 90 });
    expect(callWith(GOOD, [{ seat: 3, bid: 100 }])).toEqual({
      type: "bid",
      bid: 105,
    });
  });

  it("passes when the bidding is above what its hand is good for", () => {
    expect(callWith(GOOD, [{ seat: 3, bid: 130 }])).toEqual({
      type: "bid",
      bid: 135,
    });
    expect(callWith(GOOD, [{ seat: 3, bid: 135 }])).toEqual({ type: "pass" });
    expect(callWith(GOOD, [{ seat: 3, bid: "shelem" }])).toEqual({
      type: "pass",
    });
  });

  it("does not bid against its partner", () => {
    const bidding: ShelemCall[] = [
      { seat: 2, bid: 90 },
      { seat: 3, bid: "pass" },
    ];
    expect(callWith(GOOD, bidding)).toEqual({ type: "pass" });
  });

  /**
   * Seat 3 deals. Seat 2 makes the last call with this hand: seats 0 and 1
   * passed. If it passes too, the cards are dealt again.
   */
  function lastCallWith(hand: Card[], redeals: number) {
    const state = biddingState({
      turn: 2,
      hands: [[], [], hand, []],
      bidding: [0, 1].map((seat) => ({ seat, bid: "pass" })),
      redeals,
    });
    return botMove(state);
  }

  it("passes with a weak hand also when that deals the cards again", () => {
    expect(lastCallWith(WEAK, 0)).toEqual({ type: "pass" });
    expect(lastCallWith(WEAK, 2)).toEqual({ type: "pass" });
    expect(lastCallWith(GOOD, 0)).toEqual({ type: "bid", bid: 90 });
  });

  it("makes the lowest bid before the dealer after 3 redeals, with any hand", () => {
    expect(lastCallWith(WEAK, 3)).toEqual({ type: "bid", bid: 90 });
    expect(lastCallWith(WEAK, 8)).toEqual({ type: "bid", bid: 90 });
    // The seats before it still pass with a weak hand.
    const second = biddingState({
      turn: 1,
      hands: [[], WEAK, [], []],
      bidding: [{ seat: 0, bid: "pass" }],
      redeals: 3,
    });
    expect(botMove(second)).toEqual({ type: "pass" });
    // The dealer is asked only after a bid. With a weak hand it passes.
    const dealer = biddingState({
      turn: 3,
      hands: [[], [], [], WEAK],
      bidding: [
        { seat: 0, bid: "pass" },
        { seat: 1, bid: "pass" },
        { seat: 2, bid: 90 },
      ],
      redeals: 3,
    });
    expect(botMove(dealer)).toEqual({ type: "pass" });
  });

  it("bids Shelem with a hand that wins nearly every trick", () => {
    expect(callWith(HUGE, [{ seat: 3, bid: 120 }])).toEqual({
      type: "bid",
      bid: "shelem",
    });
  });
});

describe("Shelem bot: the widow", () => {
  it("puts down tens, fives and low cards, and keeps its long suit", () => {
    const hand: Card[] = [...GOOD, "TD", "5C", "2H", "6S"];
    const state = biddingState({
      phase: "discard",
      hands: [hand, [], [], []],
      widow: [],
      declarer: 0,
      bid: 100,
    });
    expect(botMove(state)).toEqual({
      type: "discard",
      cards: ["TD", "5C", "2D", "2H"],
    });
  });
});

// Spades are trump in all these tests, but in the first one.
describe("Shelem bot: play", () => {
  it("leads the top card of its longest suit to make it trump", () => {
    const state = playState({ trump: null, hands: [GOOD, [], [], []] });
    expect(botMove(state)).toEqual({ type: "playCard", card: "AS" });
  });

  it("leads a card that cannot be beaten in its suit", () => {
    const state = playState({ hands: [["7C", "AD", "3D"], [], [], []] });
    expect(botMove(state)).toEqual({ type: "playCard", card: "AD" });
  });

  it("knows the cards it put down are gone", () => {
    // The declarer put the ace of diamonds down, so the king is the top.
    const state = playState({
      hands: [["7C", "KD", "3D"], [], [], []],
      discard: ["AD", "2C", "3C", "4C"],
    });
    expect(botMove(state)).toEqual({ type: "playCard", card: "KD" });
  });

  it("leads low, and no points, when it has no top card", () => {
    const state = playState({ hands: [["QC", "5D", "6D", "9S"], [], [], []] });
    expect(botMove(state)).toEqual({ type: "playCard", card: "6D" });
  });

  it("wins a trick as cheaply as it can", () => {
    expect(lastToPlay(["AH", "JH", "3H"], "9H", "5H", "2H")).toEqual({
      type: "playCard",
      card: "JH",
    });
  });

  it("gives points to a trick its partner is winning", () => {
    // Seat 1 is the partner of seat 3 and wins with the king.
    expect(lastToPlay(["TH", "3H"], "9H", "KH", "2H")).toEqual({
      type: "playCard",
      card: "TH",
    });
    expect(lastToPlay(["2S", "9C", "5D"], "9H", "KH", "2H")).toEqual({
      type: "playCard",
      card: "5D",
    });
  });

  it("keeps points away from a trick the other team is winning", () => {
    expect(lastToPlay(["TH", "3H"], "KH", "9H", "2H")).toEqual({
      type: "playCard",
      card: "3H",
    });
    expect(lastToPlay(["5C", "TD", "9D"], "KH", "9H", "2H")).toEqual({
      type: "playCard",
      card: "9D",
    });
  });

  it("trumps a trick the other team is winning, with its lowest trump", () => {
    expect(lastToPlay(["QS", "2S", "4D"], "KH", "TH", "2H")).toEqual({
      type: "playCard",
      card: "2S",
    });
  });

  it("refuses to act for a spectator or a seat with nothing to do", () => {
    const state = playState({ hands: [["7C"], ["8C"], [], []] });
    expect(() => shelemBot(shelem.view(state, "spectator"), rng)).toThrow();
    expect(() => botMove(state, 1)).toThrow();
  });
});
