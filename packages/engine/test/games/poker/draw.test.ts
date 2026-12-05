import { describe, expect, it } from "vitest";
import {
  IllegalActionError,
  poker,
  type Card,
  type PokerLegal,
  type PokerState,
} from "../../../src/index.ts";
import {
  allCards,
  allChips,
  cards,
  eventsOf,
  nets,
  newHand,
  play,
  stacks,
  withCards,
  type HandSetup,
} from "./support.ts";

// No-Limit Five-Card Draw. The blinds are 50 and 100 and seat 0 has the
// button, so seat 1 is the small blind and seat 2 is the big blind.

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
const draw: PokerLegal = { type: "draw", max: 5 };

function drawGame(stacks: (number | null)[]): HandSetup {
  return { variant: "five-card-draw", stacks };
}

function legal(state: PokerState) {
  return poker.legalActions(state, state.turn!);
}

const three = drawGame([1000, 1000, 1000]);
// Three seats pay 100 each. Then seat 1 is the first to change cards.
const toDraw = ["call", "call", "check"];

// Seat 0 has a pair of aces, seat 1 a pair of kings, seat 2 nothing.
const holes = {
  0: "AS AD 9C 6H 3D",
  1: "KS KD 8C 5H 2D",
  2: "QS JD 7C 4H 2C",
};

/** A hand at the start of the draw, with known cards. */
function atDraw(next = "") {
  const start = withCards(newHand(three).state, holes, next);
  return play(start, ...toDraw).state;
}

describe("Five-Card Draw: deal and first round", () => {
  it("deals five cards to each seat and no board", () => {
    const { state, events } = newHand(three);
    expect(eventsOf(events, "dealt")).toEqual([
      { type: "dealt", seats: [1, 2, 0], count: 5 },
    ]);
    for (const seat of state.seats) expect(seat!.cards).toHaveLength(5);
    expect(state.deck).toHaveLength(37);
    expect(state.board).toEqual([]);
    expect(state.phase).toBe("beforeDraw");
    expect(new Set(allCards(state)).size).toBe(52);
  });

  it("seats two to six players", () => {
    const start = (count: number) => newHand(drawGame(Array(count).fill(1000)));
    expect(start(6).state.deck).toHaveLength(22);
    expect(start(2).state.deck).toHaveLength(42);
    expect(() => start(7)).toThrow("2 to 6");
  });

  it("has blinds and no limit, as Hold'em has", () => {
    const { state } = newHand(three);
    expect(stacks(state)).toEqual([1000, 950, 900]);
    expect(state.turn).toBe(0);
    expect(legal(state)).toEqual([fold, call(100), raise(200, 1000)]);
    const raised = play(state, "raise 300").state;
    expect(legal(raised)).toEqual([fold, call(250), raise(500, 1000)]);
  });

  it("gives the pot to the last seat when all others fold before the draw", () => {
    const { state, events } = play(
      newHand(three).state,
      "raise 300",
      "fold",
      "fold",
    );
    expect(state.phase).toBe("finished");
    expect(nets(state)).toEqual([150, -50, -100]);
    expect(eventsOf(events, "drew")).toEqual([]);
    expect(eventsOf(events, "showed")).toEqual([]);
  });
});

describe("Five-Card Draw: the draw", () => {
  it("starts when the first round is over, with the first seat after the button", () => {
    const state = atDraw();
    expect(state.phase).toBe("draw");
    expect(poker.seatsToAct(state)).toEqual([1]);
    expect(legal(state)).toEqual([draw]);
    expect(poker.legalActions(state, 0)).toEqual([]);
    expect(poker.view(state, 1).legalActions).toEqual([draw]);
  });

  it("gives a seat as many new cards as it throws away", () => {
    const { state, events } = play(atDraw("TC TD TH"), "draw 8C 5H 2D");
    // The new cards come from the top of the deck, after the cards kept.
    expect(state.seats[1]!.cards).toEqual(cards("KS KD TC TD TH"));
    expect(state.seats[1]!.drew).toBe(3);
    expect(state.muck).toEqual(cards("8C 5H 2D"));
    expect(state.deck).toHaveLength(34);
    expect(new Set(allCards(state)).size).toBe(52);
    // The others learn how many cards, and not which.
    expect(events).toEqual([{ type: "drew", seat: 1, count: 3 }]);
    expect(state.turn).toBe(2);
    expect(state.phase).toBe("draw");
  });

  it("lets a seat keep all its cards, or change all five", () => {
    const pat = play(atDraw(), "draw").state;
    expect(pat.seats[1]!.cards).toEqual(cards(holes[1]));
    expect(pat.seats[1]!.drew).toBe(0);
    const all = play(atDraw("TC TD TH TS 9D"), `draw ${holes[1]}`).state;
    expect(all.seats[1]!.cards).toEqual(cards("TC TD TH TS 9D"));
    expect(all.seats[1]!.drew).toBe(5);
  });

  it("goes around the table once, and skips seats that folded", () => {
    const start = withCards(newHand(drawGame([1000, 1000, 1000, 1000])).state, {
      ...holes,
      3: "9S 9D 8H 5C 3S",
    });
    // Seat 3 calls, seat 0 folds, seat 1 calls, seat 2 checks.
    const state = play(start, "call", "fold", "call", "check").state;
    const order: number[] = [];
    let next = state;
    while (next.phase === "draw") {
      order.push(next.turn!);
      next = play(next, "draw").state;
    }
    expect(order).toEqual([1, 2, 3]);
    expect(next.phase).toBe("afterDraw");
    expect(next.seats[0]!.drew).toBeNull();
  });

  const refused: [string, unknown][] = [
    ["a card the seat does not hold", { type: "draw", discard: ["AS"] }],
    ["a card twice", { type: "draw", discard: ["KS", "KS"] }],
    ["a card of the deck", { type: "draw", discard: ["KS", "TC"] }],
    ["something that is no card", { type: "draw", discard: ["XX"] }],
    ["a list with a hole", { type: "draw", discard: [null] }],
    ["one card that is not in a list", { type: "draw", discard: "KS" }],
    ["a draw with no list", { type: "draw" }],
    ["a fold", { type: "fold" }],
    ["a check", { type: "check" }],
    ["a bet", { type: "bet", amount: 100 }],
  ];

  it.each(refused)("refuses %s in the draw", (_, given) => {
    const state = atDraw("TC TD TH");
    expect(() => poker.apply(state, 1, given as never)).toThrow(
      IllegalActionError,
    );
  });

  it("refuses a draw out of turn, and in a betting round", () => {
    const state = atDraw();
    const pat = { type: "draw" as const, discard: [] as Card[] };
    expect(() => poker.apply(state, 2, pat)).toThrow(IllegalActionError);
    const before = newHand(three).state;
    expect(() => poker.apply(before, 0, pat)).toThrow(IllegalActionError);
    const after = play(state, "draw", "draw", "draw").state;
    expect(after.phase).toBe("afterDraw");
    expect(() => poker.apply(after, after.turn!, pat)).toThrow(
      IllegalActionError,
    );
  });

  it("refuses a draw in Hold'em", () => {
    const { state } = newHand({ stacks: [1000, 1000, 1000] });
    expect(() => poker.apply(state, 0, { type: "draw", discard: [] })).toThrow(
      IllegalActionError,
    );
  });

  it("keeps the cards of a seat that ran out of time", () => {
    const state = atDraw();
    expect(poker.defaultAction(state, 1)).toEqual({
      type: "draw",
      discard: [],
    });
    expect(() => poker.defaultAction(state, 2)).toThrow(IllegalActionError);
  });

  it("names the viewer's own hand before and after the draw", () => {
    // Five cards make a hand from the first moment.
    const start = withCards(newHand(three).state, holes);
    expect(poker.view(start, 1).hand).toMatchObject({
      category: "pair",
      cards: cards("KD KS 8C 5H 2D"),
    });
    const state = play(atDraw("TC TD TH"), "draw 8C 5H 2D").state;
    expect(poker.view(state, 1).hand).toMatchObject({
      category: "full-house",
      cards: cards("TC TD TH KD KS"),
    });
    // The others get their own hand, and nothing about the hand of seat 1.
    expect(poker.view(state, 0).hand!.category).toBe("pair");
    expect(poker.view(state, 0).seats[1]!.hand).toBeNull();
    expect(poker.view(state, "spectator").hand).toBeNull();
  });

  it("shows a seat its new cards, and the others only how many it changed", () => {
    const state = play(atDraw("TC TD TH"), "draw 8C 5H 2D").state;
    expect(poker.view(state, 1).cards).toEqual(cards("KS KD TC TD TH"));
    for (const viewer of [0, 2, "spectator"] as const) {
      const view = poker.view(state, viewer);
      expect(view.seats[1]).toMatchObject({
        drew: 3,
        cardCount: 5,
        cards: null,
      });
      expect(view.seats[2]!.drew).toBeNull();
      const text = JSON.stringify(view);
      // Not the new cards, and not the cards thrown away.
      for (const card of cards("KS KD TC TD TH 8C 5H 2D")) {
        expect(text).not.toContain(card);
      }
    }
  });
});

describe("Five-Card Draw: second round and showdown", () => {
  it("starts the second round with the first seat after the button", () => {
    const state = play(atDraw(), "draw", "draw", "draw").state;
    expect(state.phase).toBe("afterDraw");
    expect(state.turn).toBe(1);
    expect(legal(state)).toEqual([fold, check, bet(100, 900)]);
    const view = poker.view(state, 1);
    expect(view.pots).toEqual([{ amount: 300, eligible: [0, 1, 2] }]);
    expect(view.board).toEqual([]);
  });

  it("goes to the showdown after the second round", () => {
    const start = play(atDraw(), "draw", "draw", "draw").state;
    const { state, events } = play(
      start,
      "check",
      "check",
      "bet 200",
      "call",
      "fold",
    );
    expect(state.phase).toBe("finished");
    // Seat 0 bet last and shows first. Seat 1 cannot beat aces and mucks.
    const shows = events.filter(
      (event) => event.type === "showed" || event.type === "mucked",
    );
    expect(shows).toMatchObject([
      {
        type: "showed",
        seat: 0,
        cards: cards(holes[0]),
        hand: { category: "pair", cards: cards("AD AS 9C 6H 3D") },
      },
      { type: "mucked", seat: 1 },
    ]);
    expect(nets(state)).toEqual([400, -300, -100]);
    expect(poker.view(state, 2).seats[0]).toMatchObject({
      cards: cards(holes[0]),
      hand: { category: "pair" },
    });
    expect(poker.view(state, 2).seats[1]!.cards).toBeNull();
  });

  it("judges the hand a seat has after the draw", () => {
    // Seat 2 throws away three cards and makes a straight.
    const state = play(
      atDraw("TS 9H 8D"),
      "draw",
      "draw 7C 4H 2C",
      "draw",
    ).state;
    expect(state.seats[2]!.cards).toEqual(cards("QS JD TS 9H 8D"));
    const end = play(state, "check", "check", "check").state;
    expect(nets(end)).toEqual([-100, -100, 200]);
    const view = poker.view(end, "spectator");
    expect(view.seats[2]!.hand).toMatchObject({
      category: "straight",
      cards: cards("QS JD TS 9H 8D"),
    });
  });

  it("splits the pot between equal hands, the odd chip to the first after the button", () => {
    const start = withCards(
      newHand({ ...three, smallBlind: 5, bigBlind: 10 }).state,
      { 0: "9S 7D 5C 4H 2D", 1: "AS KD QC JH 9D", 2: "AD KH QS JC 9C" },
    );
    const { state } = play(
      start,
      "raise 25",
      "call",
      "call",
      "draw",
      "draw",
      "draw",
      "bet 10",
      "call",
      "fold",
    );
    expect(poker.result(state)!.pots).toEqual([
      {
        amount: 95,
        eligible: [1, 2],
        winners: [
          { seat: 1, amount: 48 },
          { seat: 2, amount: 47 },
        ],
      },
    ]);
  });

  it("lets all-in seats change cards, face down, and then shows the hands", () => {
    const start = withCards(newHand(drawGame([1000, 300, 500])).state, holes);
    const before = play(start, "raise 1000", "call", "call");
    expect(before.state.phase).toBe("draw");
    // Nobody shows before the draw, though no more bets can be made.
    expect(eventsOf(before.events, "showed")).toEqual([]);
    expect(before.state.turn).toBe(1);
    expect(before.state.seats[1]!.stack).toBe(0);

    const { state, events } = play(
      before.state,
      "draw 8C 5H 2D",
      "draw",
      "draw",
    );
    // There is no second betting round. The showdown comes at once.
    expect(state.phase).toBe("finished");
    expect(eventsOf(events, "acted")).toEqual([]);
    expect(eventsOf(events, "showed").length).toBeGreaterThan(0);
    expect(allChips(state)).toBe(1800);
    expect(poker.result(state)!.pots.map((pot) => pot.eligible)).toEqual([
      [0, 1, 2],
      [0, 2],
    ]);
  });
});

describe("Five-Card Draw: when the deck runs out", () => {
  const six = drawGame(Array(6).fill(1000));
  // Before the draw: seat 3 calls, then seats 4, 5, 0 and 1. Seat 2 checks.
  const sixToDraw = ["call", "call", "call", "call", "call", "check"];

  /** Every seat in turn throws away all five cards. */
  function allChangeFive(start: PokerState) {
    let state = start;
    const events = [];
    const thrown: Record<number, Card[]> = {};
    while (state.phase === "draw") {
      const seat = state.turn!;
      thrown[seat] = state.seats[seat]!.cards;
      const step = poker.apply(state, seat, {
        type: "draw",
        discard: thrown[seat],
      });
      state = step.state;
      events.push(...step.events);
    }
    return { state, events, thrown };
  }

  it("shuffles the cards thrown away before and deals on from them", () => {
    const start = play(newHand(six).state, ...sixToDraw).state;
    expect(start.deck).toHaveLength(22);
    const { state, events, thrown } = allChangeFive(start);

    // Seats 1, 2, 3 and 4 use 20 cards. Seat 5 gets the last two, and
    // three more from the 20 cards that those four threw away.
    expect(events.map((event) => event.type)).toEqual([
      "drew",
      "drew",
      "drew",
      "drew",
      "deckReshuffled",
      "drew",
      "drew",
    ]);
    expect(eventsOf(events, "deckReshuffled")).toEqual([
      { type: "deckReshuffled", count: 20 },
    ]);
    const earlier = [1, 2, 3, 4].flatMap((seat) => thrown[seat]!);
    const lastThree = state.seats[5]!.cards.slice(2);
    for (const card of lastThree) expect(earlier).toContain(card);

    // No seat gets back a card that it threw away itself.
    for (const seat of [0, 1, 2, 3, 4, 5]) {
      for (const card of state.seats[seat]!.cards) {
        expect(thrown[seat]).not.toContain(card);
      }
    }
    expect(state.phase).toBe("afterDraw");
    expect(new Set(allCards(state)).size).toBe(52);
    expect(allCards(state)).toHaveLength(52);
    // 17 cards of the new deck were used: 3 by seat 5 and 5 by seat 0.
    expect(state.deck).toHaveLength(12);
    expect(state.muck).toHaveLength(10);
  });

  it("puts the cards of seats that folded into the new deck too", () => {
    // Seat 3 folds. Its five cards are the first in the muck.
    const start = play(
      newHand(six).state,
      "fold",
      "call",
      "call",
      "call",
      "call",
      "check",
    ).state;
    const folded = start.muck;
    expect(folded).toHaveLength(5);
    const { state, events } = allChangeFive(start);
    // Seats 1, 2 and 4 use 15 cards and seat 5 five more: 2 are left.
    // Seat 0 gets these and 3 of the 25 cards in the muck.
    expect(eventsOf(events, "deckReshuffled")).toEqual([
      { type: "deckReshuffled", count: 25 },
    ]);
    expect(state.deck).toHaveLength(22);
    expect([...state.deck, ...state.seats[0]!.cards]).toEqual(
      expect.arrayContaining(folded),
    );
    expect(new Set(allCards(state)).size).toBe(52);
  });

  it("makes the same new deck from the same seed", () => {
    const run = (seed: string) => {
      const start = play(newHand({ ...six, seed }).state, ...sixToDraw).state;
      return allChangeFive(start).state;
    };
    expect(run("a")).toEqual(run("a"));
    expect(run("a").deck).not.toEqual(run("b").deck);
  });

  it("hides the new deck from every viewer", () => {
    const start = play(newHand(six).state, ...sixToDraw).state;
    const { state } = allChangeFive(start);
    for (const viewer of [0, 3, "spectator"] as const) {
      const text = JSON.stringify(poker.view(state, viewer));
      for (const card of [...state.deck, ...state.muck]) {
        expect(text).not.toContain(card);
      }
      expect(text).not.toContain("rng");
    }
  });
});
