import { describe, expect, it } from "vitest";
import {
  createRng,
  poker,
  pokerBot,
  pokerWinChance,
  seedRng,
  type PokerAction,
  type PokerState,
  type PokerView,
} from "../../../src/index.ts";
import { newHand, play, withCards } from "./support.ts";

// The bot uses random numbers. Each test asks it many times, each time
// with other random numbers, and looks at all its answers.
const TRIES = 100;

function answers(view: PokerView): PokerAction[] {
  return Array.from({ length: TRIES }, (_, i) =>
    pokerBot(view, createRng(seedRng(`bot-${i}`))),
  );
}

function count(actions: PokerAction[], ...types: PokerAction["type"][]) {
  return actions.filter((action) => types.includes(action.type)).length;
}

/** The view of the seat in turn. */
function viewInTurn(state: PokerState) {
  return poker.view(state, state.turn!);
}

/**
 * Two seats with 10000 chips each and blinds of 50 and 100. Seat 0 has the
 * button and the small blind, and acts first before the flop.
 */
function headsUp(hole0: string, hole1: string, board = "") {
  const { state } = newHand({ stacks: [10000, 10000] });
  return withCards(state, { 0: hole0, 1: hole1 }, board);
}

describe("Poker bot: how it judges a hand", () => {
  const rng = () => createRng(seedRng("chance"));

  it("gives a pair of aces a high chance and a weak hand a low one", () => {
    const aces = pokerWinChance(viewInTurn(headsUp("AS AD", "KC QC")), rng());
    const weak = pokerWinChance(viewInTurn(headsUp("7C 2D", "KC QC")), rng());
    expect(aces).toBeGreaterThan(0.7);
    expect(weak).toBeLessThan(0.5);
  });

  it("knows a hand that cannot lose", () => {
    const start = headsUp("AS KS", "7C 2D", "QS JS TS 3D 4C");
    const river = play(start, "call", "check", ...Array(4).fill("check"));
    expect(river.state.phase).toBe("river");
    expect(pokerWinChance(poker.view(river.state, 0), rng())).toBe(1);
  });

  it("does not look at the cards of the other seat", () => {
    const a = viewInTurn(headsUp("JS TD", "AC AH"));
    const b = viewInTurn(headsUp("JS TD", "3C 2H"));
    expect(pokerWinChance(a, rng())).toBe(pokerWinChance(b, rng()));
  });
});

describe("Poker bot: a strong hand", () => {
  it("raises with a pair of aces before the flop", () => {
    const actions = answers(viewInTurn(headsUp("AS AD", "KC QC")));
    expect(count(actions, "raise")).toBeGreaterThan(TRIES * 0.9);
    expect(count(actions, "fold")).toBe(0);
  });

  it("never folds a pair of aces, also for all its chips", () => {
    const state = play(headsUp("KC QC", "AS AD"), "raise 10000").state;
    const actions = answers(viewInTurn(state));
    expect(count(actions, "call")).toBe(TRIES);
  });

  it("bets three of a kind when it is checked to", () => {
    const start = headsUp("7C 2D", "AD AH", "AS KD 8C");
    const flop = play(start, "call", "check").state;
    expect(flop.turn).toBe(1);
    const actions = answers(viewInTurn(flop));
    expect(count(actions, "bet")).toBeGreaterThan(TRIES * 0.9);
  });

  it("never folds the best hand on the river, at any price", () => {
    const start = headsUp("AS KS", "7C 2D", "QS JS TS 3D 4C");
    const river = play(start, "call", "check", ...Array(4).fill("check")).state;
    const actions = answers(viewInTurn(play(river, "bet 9900").state));
    expect(count(actions, "call")).toBe(TRIES);
  });

  it("raises a bet with the best hand when it can", () => {
    const start = headsUp("AS KS", "7C 2D", "QS JS TS 3D 4C");
    const river = play(start, "call", "check", ...Array(4).fill("check")).state;
    const view = viewInTurn(play(river, "bet 400").state);
    const actions = answers(view);
    expect(count(actions, "raise")).toBe(TRIES);
  });
});

describe("Poker bot: a weak hand", () => {
  it("never folds when it can check", () => {
    const start = headsUp("AS AD", "7C 2D", "KS QD 9C");
    const flop = play(start, "call", "check").state;
    const actions = answers(viewInTurn(flop));
    expect(count(actions, "fold")).toBe(0);
    // It checks most of the time, and bluffs once in a while.
    expect(count(actions, "check")).toBeGreaterThan(TRIES * 0.75);
  });

  it("folds to a bet of all the chips", () => {
    const state = play(headsUp("AS AD", "7C 2D"), "raise 10000").state;
    expect(count(answers(viewInTurn(state)), "fold")).toBe(TRIES);
  });

  it("folds a hand with nothing to a big bet on the river", () => {
    const start = headsUp("7C 2D", "AS KS", "QS JS TS 3D 4C");
    const river = play(start, "call", "check", ...Array(4).fill("check")).state;
    const view = viewInTurn(play(river, "bet 1000").state);
    expect(count(answers(view), "fold")).toBe(TRIES);
  });

  it("does not put all its chips in with nothing", () => {
    const before = viewInTurn(headsUp("7C 2D", "AS AD"));
    const start = headsUp("AS AD", "7C 2D", "KS QD 9C");
    const after = viewInTurn(play(start, "call", "check").state);
    for (const view of [before, after]) {
      const stack = view.seats[view.viewer as number]!.stack;
      for (const action of answers(view)) {
        if (action.type !== "bet" && action.type !== "raise") continue;
        // A bluff is about the size of the pot, far from the whole stack.
        expect(action.amount).toBeLessThan(stack / 10);
      }
    }
  });
});

describe("Poker bot: a fair hand", () => {
  it("calls a small bet with top pair", () => {
    const start = headsUp("AS 9D", "KC QC", "AD 7C 2H");
    const flop = play(start, "call", "check", "bet 100").state;
    expect(flop.turn).toBe(0);
    const actions = answers(viewInTurn(flop));
    expect(count(actions, "fold")).toBe(0);
  });

  it("is more careful when many seats are in the hand", () => {
    // Ten-seven is a call with two seats, but not as the first of nine.
    const two = newHand({ stacks: [10000, 10000] }).state;
    const nine = newHand({ stacks: Array(9).fill(10000) }).state;
    const hole = (state: PokerState) =>
      viewInTurn(
        withCards(
          state,
          Object.fromEntries(
            state.seats.map((_, seat) => [
              seat,
              seat === state.turn ? "TS 7D" : "",
            ]),
          ),
        ),
      );
    expect(count(answers(hole(two)), "fold")).toBeLessThan(TRIES * 0.3);
    expect(count(answers(hole(nine)), "fold")).toBeGreaterThan(TRIES * 0.7);
  });
});

describe("Poker bot: its answers", () => {
  it("gives the same answer for the same random numbers", () => {
    const view = viewInTurn(headsUp("JS TD", "AC AH"));
    const rng = () => createRng(seedRng("same"));
    expect(pokerBot(view, rng())).toEqual(pokerBot(view, rng()));
  });

  it("refuses to act for a spectator or a seat with nothing to do", () => {
    const { state } = newHand({ stacks: [1000, 1000, null] });
    const rng = createRng(seedRng("refuse"));
    expect(() => pokerBot(poker.view(state, "spectator"), rng)).toThrow();
    expect(() => pokerBot(poker.view(state, 1), rng)).toThrow("nothing to do");
    expect(() => pokerBot(poker.view(state, 2), rng)).toThrow("nothing to do");
  });
});

describe("Poker bot: Omaha", () => {
  /** Two seats in Omaha, checked down to the river. Seat 1 acts first. */
  function river(hole0: string, hole1: string, board: string) {
    const { state } = newHand({ variant: "omaha", stacks: [10000, 10000] });
    const start = withCards(state, { 0: hole0, 1: hole1 }, board);
    return play(start, "call", "check", ...Array(4).fill("check")).state;
  }

  it("knows that a flush needs two hole cards", () => {
    // Four spades on the board. Seat 1 has the ace of spades and no other
    // spade: that is no flush in Omaha. Seat 0 bets the pot.
    const state = river("7D 6D 5C 4C", "AS 8D 3C 2H", "KS QS 9S 6S 2C");
    const view = viewInTurn(play(state, "check", "bet 200").state);
    expect(view.viewer).toBe(1);
    expect(pokerWinChance(view, createRng(seedRng("omaha")))).toBeLessThan(0.4);
    expect(count(answers(view), "fold")).toBe(TRIES);
  });

  it("never folds the best hand", () => {
    // Seat 1 has ace and jack of spades for the best flush there can be.
    const state = river("7D 6D 5C 4C", "AS JS 3C 2H", "KS QS 9S 6D 2C");
    const view = viewInTurn(play(state, "check", "bet 200").state);
    expect(pokerWinChance(view, createRng(seedRng("omaha")))).toBe(1);
    const actions = answers(view);
    expect(count(actions, "raise")).toBe(TRIES);
    // The raise stays inside the pot limit.
    for (const action of actions) {
      expect(action).toMatchObject({ type: "raise" });
      expect((action as { amount: number }).amount).toBeLessThanOrEqual(800);
    }
  });

  it("plays before the flop with four hole cards", () => {
    const { state } = newHand({ variant: "omaha", stacks: [10000, 10000] });
    const view = viewInTurn(
      withCards(state, { 0: "AS AD KS KD", 1: "7C 6D 3H 2S" }),
    );
    expect(view.cards).toHaveLength(4);
    expect(count(answers(view), "fold")).toBe(0);
  });
});
