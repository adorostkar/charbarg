import { describe, expect, it } from "vitest";
import {
  hokm,
  hokmBot,
  type Card,
  type HokmState,
  type Rng,
  type Seat,
} from "../../../src/index.ts";
import { playState } from "./support.ts";

const noRandom: Rng = { int: () => 0, state: () => [0, 0, 0, 0] };

function botMove(state: HokmState, seat: Seat = state.turn!) {
  return hokmBot(hokm.view(state, seat), noRandom);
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

// Spades are trump in all these tests.
describe("Hokm bot", () => {
  it("chooses its longest suit as trump", () => {
    const state = playState({
      phase: "chooseTrump",
      trump: null,
      hands: [["AC", "9H", "5H", "2H", "KD"], [], [], []],
    });
    expect(botMove(state)).toEqual({ type: "chooseTrump", suit: "H" });
  });

  it("leads a card that cannot be beaten in its suit", () => {
    const state = playState({ hands: [["7C", "AD", "3D"], [], [], []] });
    expect(botMove(state)).toEqual({ type: "playCard", card: "AD" });
  });

  it("knows a king is the top card once the ace is gone", () => {
    const state = playState({
      hands: [["7C", "KD", "3D"], [], [], []],
      completedTricks: [
        {
          winner: 0,
          plays: [
            { seat: 0, card: "AD" },
            { seat: 1, card: "4D" },
            { seat: 2, card: "5D" },
            { seat: 3, card: "6D" },
          ],
        },
      ],
    });
    expect(botMove(state)).toEqual({ type: "playCard", card: "KD" });
  });

  it("leads low when it has no top card", () => {
    const state = playState({ hands: [["QC", "4D", "9S"], [], [], []] });
    expect(botMove(state)).toEqual({ type: "playCard", card: "4D" });
  });

  it("wins a trick as cheaply as it can", () => {
    expect(lastToPlay(["AH", "JH", "3H"], "TH", "5H", "2H")).toEqual({
      type: "playCard",
      card: "JH",
    });
  });

  it("does not waste a high card on a trick its partner is winning", () => {
    // Seat 1 is the partner of seat 3 and wins with the king.
    expect(lastToPlay(["AH", "3H"], "TH", "KH", "2H")).toEqual({
      type: "playCard",
      card: "3H",
    });
  });

  it("does not trump a trick its partner is winning", () => {
    expect(lastToPlay(["2S", "9C", "4D"], "TH", "KH", "2H")).toEqual({
      type: "playCard",
      card: "4D",
    });
  });

  it("trumps a trick the other team is winning, with its lowest trump", () => {
    expect(lastToPlay(["QS", "2S", "4D"], "KH", "TH", "2H")).toEqual({
      type: "playCard",
      card: "2S",
    });
  });

  it("throws away its lowest card when it cannot win", () => {
    expect(lastToPlay(["QH", "3H"], "KH", "TH", "2H")).toEqual({
      type: "playCard",
      card: "3H",
    });
  });

  it("refuses to act for a spectator or a seat with nothing to do", () => {
    const state = playState({ hands: [["7C"], ["8C"], [], []] });
    expect(() => hokmBot(hokm.view(state, "spectator"), noRandom)).toThrow();
    expect(() => botMove(state, 1)).toThrow();
  });
});
