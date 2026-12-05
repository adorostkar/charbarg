import { describe, expect, it } from "vitest";
import {
  IllegalActionError,
  poker,
  type PokerLegal,
  type PokerState,
} from "../../../src/index.ts";
import {
  allCards,
  cards,
  eventsOf,
  nets,
  newHand,
  play,
  withCards,
  type HandSetup,
} from "./support.ts";

// Pot-Limit Omaha. The blinds are 50 and 100 and seat 0 has the button,
// so seat 1 is the small blind and seat 2 is the big blind.

const fold: PokerLegal = { type: "fold" };
const check: PokerLegal = { type: "check" };
const call = (amount: number): PokerLegal => ({ type: "call", amount });
const bet = (min: number, max: number): PokerLegal => ({
  type: "bet",
  min,
  max,
});
const raise = (min: number, max: number): PokerLegal => ({
  type: "raise",
  min,
  max,
});

function omaha(stacks: (number | null)[]): HandSetup {
  return { variant: "omaha", stacks };
}

function legal(state: PokerState) {
  return poker.legalActions(state, state.turn!);
}

const deep = omaha([5000, 5000, 5000]);
const toFlop = ["call", "call", "check"];

describe("Omaha: deal", () => {
  it("deals four cards to each seat", () => {
    const { state, events } = newHand(deep);
    expect(eventsOf(events, "dealt")).toEqual([
      { type: "dealt", seats: [1, 2, 0], count: 4 },
    ]);
    for (const seat of state.seats) expect(seat!.cards).toHaveLength(4);
    expect(state.deck).toHaveLength(40);
    expect(new Set(allCards(state)).size).toBe(52);
    expect(poker.view(state, 1).cards).toEqual(state.seats[1]!.cards);
    expect(poker.view(state, 1).seats[0]).toMatchObject({
      cardCount: 4,
      cards: null,
    });
  });

  it("seats two to nine players", () => {
    const start = (count: number) => newHand(omaha(Array(count).fill(1000)));
    expect(start(9).state.deck).toHaveLength(52 - 36);
    expect(() => start(10)).toThrow("2 to 9");
  });
});

describe("Omaha: the pot limit", () => {
  interface Case {
    name: string;
    setup: HandSetup;
    actions: string[];
    legal: PokerLegal[];
  }

  const cases: Case[] = [
    {
      // The pot is 150. After a call of 100 it is 250: raise by 250 to 350.
      name: "the first seat may raise to three and a half big blinds",
      setup: deep,
      actions: [],
      legal: [fold, call(100), raise(200, 350)],
    },
    {
      // The pot is 500. After a call of 300 it is 800: raise to 350 + 800.
      name: "a raise of the pot over a raise of the pot",
      setup: deep,
      actions: ["raise 350"],
      legal: [fold, call(300), raise(600, 1150)],
    },
    {
      // The pot is 150. After a call of 50 it is 200: raise to 100 + 200.
      name: "the small blind counts its blind as part of the pot",
      setup: deep,
      actions: ["fold"],
      legal: [fold, call(50), raise(200, 300)],
    },
    {
      // The pot is 300 and there is nothing to call: raise to 100 + 300.
      name: "the big blind may raise the pot when nobody raised",
      setup: deep,
      actions: ["call", "call"],
      legal: [fold, check, raise(200, 400)],
    },
    {
      name: "the first bet after the flop is at most the pot",
      setup: deep,
      actions: toFlop,
      legal: [fold, check, bet(100, 300)],
    },
    {
      // The pot is 600. After a call of 300 it is 900: raise to 300 + 900.
      name: "a raise over a bet of the pot",
      setup: deep,
      actions: [...toFlop, "bet 300"],
      legal: [fold, call(300), raise(600, 1200)],
    },
    {
      // The pot is 300 + 300 + 1200. After a call of 1200 it is 3000:
      // raise to 1200 + 3000.
      name: "a third bet counts all the bets before it",
      setup: deep,
      actions: [...toFlop, "bet 300", "raise 1200"],
      legal: [fold, call(1200), raise(2100, 4200)],
    },
    {
      name: "the same after a call and a raise: every chip in the middle counts",
      setup: deep,
      // Seat 1 bets 300, seat 2 calls, seat 0 raises to 900. The pot is
      // 300 + 300 + 300 + 900. Seat 1 calls 600 and may raise by 2400.
      actions: [...toFlop, "bet 300", "call", "raise 900"],
      legal: [fold, call(600), raise(1500, 3300)],
    },
    {
      name: "a short stack can raise only to all its chips",
      setup: omaha([250, 5000, 5000]),
      actions: [],
      legal: [fold, call(100), raise(200, 250)],
    },
    {
      name: "a short stack may go all-in for less than a full raise",
      setup: omaha([150, 5000, 5000]),
      actions: [],
      legal: [fold, call(100), raise(150, 150)],
    },
    {
      // With two seats the button is the small blind: as for the small
      // blind above.
      name: "the button with two seats",
      setup: omaha([5000, 5000]),
      actions: [],
      legal: [fold, call(50), raise(200, 300)],
    },
    {
      // A bet that was not the full pot. The pot is 300 + 100, and 500
      // after the call: raise to 100 + 500.
      name: "a raise over a small bet",
      setup: deep,
      actions: [...toFlop, "bet 100"],
      legal: [fold, call(100), raise(200, 600)],
    },
  ];

  it.each(cases)("$name", ({ setup, actions, legal: expected }) => {
    const { state } = play(newHand(setup).state, ...actions);
    expect(legal(state)).toEqual(expected);
  });

  it("takes a raise of the pot and refuses one chip more", () => {
    const { state } = newHand(deep);
    expect(play(state, "raise 350").state.seats[0]!.bet).toBe(350);
    expect(() => play(state, "raise 351")).toThrow(IllegalActionError);
    expect(() => play(state, "raise 5000")).toThrow(IllegalActionError);
  });

  it("keeps the rules for a short all-in that Hold'em has", () => {
    // After the flop seat 2 has 150 chips and goes all-in over a bet of
    // 100. Seat 0 calls. Seat 1 bet first and may not raise again.
    const start = newHand(omaha([5000, 5000, 250])).state;
    const { state } = play(start, ...toFlop, "bet 100", "raise 150", "call");
    expect(state.turn).toBe(1);
    expect(legal(state)).toEqual([fold, call(50)]);
  });
});

describe("Omaha: showdown", () => {
  const holes = { 0: "AS AD 7C 6C", 1: "3S 4S 5D 6D", 2: "KD QD 2D 2H" };

  function checkedDown(board: string, hole2 = holes[2]) {
    const hole = { ...holes, 2: hole2 };
    const start = withCards(newHand(deep).state, hole, board);
    return play(start, ...toFlop, ...Array(9).fill("check"));
  }

  it("needs two hole cards for a flush", () => {
    // Four spades on the board. In Hold'em the ace of spades would win.
    const { state, events } = checkedDown("KS QS 9S 8S 2C");
    const view = poker.view(state, "spectator");
    expect(view.seats[1]).toMatchObject({
      cards: cards("3S 4S 5D 6D"),
      hand: { category: "flush", cards: cards("KS QS 9S 4S 3S") },
    });
    expect(nets(state)).toEqual([-100, 200, -100]);
    // Seat 1 shows first. The others cannot beat a flush and muck.
    expect(eventsOf(events, "showed").map((event) => event.seat)).toEqual([1]);
    expect(eventsOf(events, "mucked").map((e) => e.seat)).toEqual([2, 0]);
  });

  it("names the viewer's own hand by the Omaha rule", () => {
    const start = withCards(newHand(deep).state, holes, "KS QS 9S 8S 2C");
    // Four cards and no board: no hand yet.
    expect(poker.view(start, 0).hand).toBeNull();
    const flop = play(start, ...toFlop).state;
    // Seat 0 has one spade: a pair of aces, not a flush.
    expect(poker.view(flop, 0).hand).toMatchObject({
      category: "pair",
      cards: cards("AD AS KS QS 9S"),
    });
    expect(poker.view(flop, 1).hand!.category).toBe("flush");
    expect(poker.view(flop, 1).seats[0]!.hand).toBeNull();
    expect(poker.view(flop, "spectator").hand).toBeNull();
  });

  it("does not let a seat play the board", () => {
    // The board is a straight to the ace. No seat here has two cards
    // that make a straight with three cards of the board.
    const { state } = checkedDown("AH KC QH JC TS", "KD 8D 2D 2H");
    const view = poker.view(state, "spectator");
    expect(view.seats[0]!.hand).toMatchObject({
      category: "three-of-a-kind",
      cards: cards("AD AH AS KC QH"),
    });
    expect(view.seats[1]!.hand!.category).toBe("high-card");
    expect(view.seats[2]!.hand).toMatchObject({
      category: "pair",
      cards: cards("KC KD AH QH 8D"),
    });
    expect(nets(state)).toEqual([200, -100, -100]);
  });

  it("turns four cards face up when all chips are in", () => {
    const start = withCards(
      newHand(omaha([1000, 1000])).state,
      { 0: "AS AD 7C 6C", 1: "KD QD 2D 2H" },
      "9S 8H 3C 4D JC",
    );
    // Seat 0 raises the pot, seat 1 raises the pot, and so on to all-in.
    const { state, events } = play(
      start,
      "raise 300",
      "raise 900",
      "raise 1000",
      "call",
    );
    expect(state.phase).toBe("finished");
    expect(eventsOf(events, "showed")[0]).toMatchObject({
      cards: cards("KD QD 2D 2H"),
      hand: null,
    });
    expect(nets(state)).toEqual([1000, -1000]);
  });
});
