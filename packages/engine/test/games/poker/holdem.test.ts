import { describe, expect, it } from "vitest";
import {
  checkPokerTableOptions,
  cloneData,
  IllegalActionError,
  nextPokerButton,
  poker,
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
  optionsOf,
  play,
  stacks,
  withCards,
  type HandSetup,
} from "./support.ts";

// In all these tests the blinds are 50 and 100 and seat 0 has the button,
// unless the test says something else.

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

function legal(state: PokerState) {
  return poker.legalActions(state, state.turn!);
}

/** Start a hand and play the actions. */
function hand(setup: HandSetup, ...actions: string[]) {
  const start = newHand(setup);
  const played = play(start.state, ...actions);
  return { state: played.state, events: [...start.events, ...played.events] };
}

const three = { stacks: [1000, 1000, 1000] };
const deep = { stacks: [5000, 5000, 5000] };
// Three seats see the flop for 100 each. Seat 1 acts first after it.
const toFlop = ["call", "call", "check"];
const checkRound = ["check", "check", "check"];

describe("Hold'em: setup", () => {
  const table = { variant: "holdem", smallBlind: 50, bigBlind: 100 };
  const seats = [{ stack: 500 }, { stack: 500 }, null];

  const bad: [string, number, unknown, string][] = [
    [
      "only one seat",
      1,
      { ...table, seats: [{ stack: 5 }], button: 0 },
      "2 to 9",
    ],
    [
      "ten seats",
      10,
      { ...table, seats: Array(10).fill({ stack: 5 }), button: 0 },
      "2 to 9",
    ],
    [
      "a wrong number of seat entries",
      4,
      { ...table, seats, button: 0 },
      "entry",
    ],
    [
      "only one seat with chips",
      3,
      { ...table, seats: [{ stack: 500 }, null, null], button: 0 },
      "2 or more",
    ],
    [
      "a stack of zero",
      3,
      { ...table, seats: [{ stack: 500 }, { stack: 0 }, null], button: 0 },
      "seat 1",
    ],
    [
      "a stack that is not a whole number",
      3,
      { ...table, seats: [{ stack: 500 }, { stack: 10.5 }, null], button: 0 },
      "seat 1",
    ],
    [
      "the button on a seat with no cards",
      3,
      { ...table, seats, button: 2 },
      "button",
    ],
    ["the button on no seat", 3, { ...table, seats, button: 3 }, "button"],
    ["no button", 3, { ...table, seats }, "button"],
    [
      "an unknown variant",
      3,
      { ...table, variant: "stud", seats, button: 0 },
      "variant",
    ],
    [
      "a blind of zero",
      3,
      { ...table, smallBlind: 0, seats, button: 0 },
      "blinds",
    ],
    [
      "a blind that is no number",
      3,
      { ...table, bigBlind: "100", seats, button: 0 },
      "blinds",
    ],
    [
      "a small blind above the big blind",
      3,
      { ...table, smallBlind: 200, seats, button: 0 },
      "small blind",
    ],
    ["no options", 3, null, "object"],
  ];

  it.each(bad)("refuses %s", (_, seatCount, options, message) => {
    expect(() =>
      poker.create({ seatCount, options: options as never, seed: "s" }),
    ).toThrow(message);
  });

  it("checks the settings of a table and keeps only what it knows", () => {
    expect(checkPokerTableOptions({ ...table, extra: 1, seats })).toEqual(
      table,
    );
    expect(() => checkPokerTableOptions({ ...table, bigBlind: 0 })).toThrow();
    expect(() => checkPokerTableOptions("holdem")).toThrow("object");
  });

  it("allows a small blind as big as the big blind", () => {
    const { state } = newHand({ ...three, smallBlind: 100 });
    expect(stacks(state)).toEqual([1000, 900, 900]);
  });

  it("moves the button to the next seat that gets cards", () => {
    expect(nextPokerButton(0, [true, true, true])).toBe(1);
    expect(nextPokerButton(2, [true, true, true])).toBe(0);
    expect(nextPokerButton(0, [true, false, false, true])).toBe(3);
    // The old button seat may be empty now.
    expect(nextPokerButton(1, [true, false, true])).toBe(2);
    expect(nextPokerButton(0, [true, false])).toBe(0);
    expect(() => nextPokerButton(0, [false, false])).toThrow();
  });
});

describe("Hold'em: blinds and deal", () => {
  it("puts the small blind after the button and the big blind after that", () => {
    const { state, events } = newHand({
      stacks: [1000, 1000, 1000, 1000],
      button: 1,
    });
    expect(state.smallBlindSeat).toBe(2);
    expect(state.bigBlindSeat).toBe(3);
    expect(eventsOf(events, "blindPosted")).toEqual([
      {
        type: "blindPosted",
        seat: 2,
        blind: "small",
        amount: 50,
        allIn: false,
      },
      { type: "blindPosted", seat: 3, blind: "big", amount: 100, allIn: false },
    ]);
    expect(stacks(state)).toEqual([1000, 1000, 950, 900]);
    // The seat after the big blind acts first.
    expect(poker.seatsToAct(state)).toEqual([0]);
  });

  it("skips the seats that get no cards", () => {
    const { state } = newHand({
      stacks: [1000, null, 1000, null, 1000, null],
      button: 4,
    });
    expect(state.smallBlindSeat).toBe(0);
    expect(state.bigBlindSeat).toBe(2);
    expect(state.turn).toBe(4);
    expect(state.seats.map((entry) => entry?.cards.length)).toEqual([
      2,
      undefined,
      2,
      undefined,
      2,
      undefined,
    ]);
  });

  it("makes the button the small blind when only two seats play", () => {
    const { state } = newHand({ stacks: [1000, null, 1000], button: 2 });
    expect(state.smallBlindSeat).toBe(2);
    expect(state.bigBlindSeat).toBe(0);
    // The button acts first before the flop, and last after it.
    expect(state.turn).toBe(2);
    const flop = play(state, "call", "check").state;
    expect(flop.phase).toBe("flop");
    expect(flop.turn).toBe(0);
    expect(play(flop, "check").state.turn).toBe(2);
  });

  it("deals two cards to each seat from a full deck", () => {
    const { state, events } = newHand(three);
    expect(eventsOf(events, "dealt")).toEqual([
      { type: "dealt", seats: [1, 2, 0], count: 2 },
    ]);
    expect(state.deck).toHaveLength(46);
    expect(new Set(allCards(state)).size).toBe(52);
    expect(state.phase).toBe("preflop");
    expect(state.board).toEqual([]);
  });

  it("gives the same deal for the same seed, and another for another", () => {
    const deal = (seed: string) => newHand({ ...three, seed }).state;
    expect(deal("a")).toEqual(deal("a"));
    expect(deal("a").deck).not.toEqual(deal("b").deck);
  });

  it("lets a short stack post a blind for less, all-in", () => {
    const { state, events } = newHand({ stacks: [1000, 30, 60] });
    expect(eventsOf(events, "blindPosted")).toMatchObject([
      { seat: 1, amount: 30, allIn: true },
      { seat: 2, amount: 60, allIn: true },
    ]);
    // Seat 0 has nobody to bet against. All cards are dealt at once.
    expect(legal(state)).toEqual([fold, call(60)]);
  });

  it("plays the whole hand at once when the blinds put all chips in", () => {
    // Seat 0 is all-in with the small blind. Seat 1 has nobody to bet with.
    const { state, events } = newHand({ stacks: [30, 1000] });
    expect(state.phase).toBe("finished");
    expect(poker.seatsToAct(state)).toEqual([]);
    expect(eventsOf(events, "uncalledBetReturned")).toEqual([
      { type: "uncalledBetReturned", seat: 1, amount: 70 },
    ]);
    expect(state.board).toHaveLength(5);
    expect(allChips(state)).toBe(1030);
    expect(poker.result(state)!.pots).toMatchObject([{ amount: 60 }]);
  });

  it("makes a player who just sat down post a big blind", () => {
    const { state, events } = newHand({
      stacks: [1000, 1000, 1000, 1000, 1000],
      newPlayers: [4],
    });
    expect(eventsOf(events, "blindPosted")).toMatchObject([
      { seat: 1, blind: "small", amount: 50 },
      { seat: 2, blind: "big", amount: 100 },
      { seat: 4, blind: "post", amount: 100 },
    ]);
    // The posted chips are a bet. The seat may check or raise in its turn.
    const atNew = play(state, "call").state;
    expect(atNew.turn).toBe(4);
    expect(legal(atNew)).toEqual([fold, check, raise(200, 1000)]);
    // The round ends only after the big blind had its turn too.
    const flop = play(atNew, "check", "call", "call", "check").state;
    expect(flop.phase).toBe("flop");
    expect(stacks(flop)).toEqual([900, 900, 900, 900, 900]);
  });

  it("takes one big blind, not two blinds, from a new player in a blind seat", () => {
    const { state, events } = newHand({ ...three, newPlayers: [1, 2] });
    expect(eventsOf(events, "blindPosted")).toMatchObject([
      { seat: 1, blind: "post", amount: 100 },
      { seat: 2, blind: "big", amount: 100 },
    ]);
    expect(legal(play(state, "fold").state)).toEqual([
      fold,
      check,
      raise(200, 1000),
    ]);
  });
});

describe("Hold'em: what a seat may do", () => {
  interface Case {
    name: string;
    setup: HandSetup;
    actions: string[];
    turn: number;
    legal: PokerLegal[];
  }

  // Seats 0, 1, 2 where 0 has the button and 1 and 2 are the blinds. After
  // the flop seat 2 has 150 chips left and goes all-in over a bet of 100.
  const shortRaise: Case["setup"] = { stacks: [1000, 1000, 250] };
  // Five seats. After the flop seat 2 has 125 chips and seat 4 has 200.
  const twoShortRaises: Case["setup"] = {
    stacks: [1000, 1000, 225, 1000, 300],
  };
  const fiveToFlop = ["call", "call", "call", "call", "check"];

  const cases: Case[] = [
    {
      name: "the first seat may fold, call the big blind or raise",
      setup: three,
      actions: [],
      turn: 0,
      legal: [fold, call(100), raise(200, 1000)],
    },
    {
      name: "the small blind pays only the rest of the bet",
      setup: three,
      actions: ["call"],
      turn: 1,
      legal: [fold, call(50), raise(200, 1000)],
    },
    {
      name: "the big blind may check or raise when nobody raised",
      setup: three,
      actions: ["call", "call"],
      turn: 2,
      legal: [fold, check, raise(200, 1000)],
    },
    {
      name: "a raise must be at least as big as the raise before it",
      setup: deep,
      actions: ["raise 300"],
      turn: 1,
      legal: [fold, call(250), raise(500, 5000)],
    },
    {
      name: "a bigger raise makes the next raise bigger too",
      setup: deep,
      actions: ["raise 300", "raise 700"],
      turn: 2,
      legal: [fold, call(600), raise(1100, 5000)],
    },
    {
      name: "a seat may raise again after a full raise",
      setup: deep,
      actions: ["raise 300", "raise 700", "fold"],
      turn: 0,
      legal: [fold, call(400), raise(1100, 5000)],
    },
    {
      name: "the first bet after the flop is at least one big blind",
      setup: three,
      actions: toFlop,
      turn: 1,
      legal: [fold, check, bet(100, 900)],
    },
    {
      name: "a raise over a bet is at least the size of the bet",
      setup: three,
      actions: [...toFlop, "bet 250"],
      turn: 2,
      legal: [fold, call(250), raise(500, 900)],
    },
    {
      name: "the size of a raise starts again on every street",
      setup: deep,
      actions: ["raise 1000", "call", "call"],
      turn: 1,
      legal: [fold, check, bet(100, 4000)],
    },
    {
      name: "a seat may go all-in for less than a full raise",
      setup: { stacks: [150, 1000, 1000] },
      actions: [],
      turn: 0,
      legal: [fold, call(100), raise(150, 150)],
    },
    {
      name: "a seat may go all-in for less than a full bet",
      setup: { stacks: [1000, 1000, 160] },
      actions: [...toFlop, "check"],
      turn: 2,
      legal: [fold, check, bet(60, 60)],
    },
    {
      name: "a seat with too few chips calls for less and cannot raise",
      setup: { stacks: [60, 1000, 1000] },
      actions: [],
      turn: 0,
      legal: [fold, call(60)],
    },
    {
      name: "a seat with just enough chips to call cannot raise",
      setup: { stacks: [100, 1000, 1000] },
      actions: [],
      turn: 0,
      legal: [fold, call(100)],
    },
    {
      name: "a seat cannot raise when all others are all-in",
      setup: { stacks: [1000, 500, 2000] },
      actions: ["fold", "raise 500"],
      turn: 2,
      legal: [fold, call(400)],
    },
    {
      name: "a seat that did not act yet may raise over a short all-in",
      setup: shortRaise,
      actions: [...toFlop, "bet 100", "raise 150"],
      turn: 0,
      // 150 to call. A full raise adds the 100 of the last full bet.
      legal: [fold, call(150), raise(250, 900)],
    },
    {
      name: "a short all-in does not let the seat that bet raise again",
      setup: shortRaise,
      actions: [...toFlop, "bet 100", "raise 150", "call"],
      turn: 1,
      legal: [fold, call(50)],
    },
    {
      name: "a short all-in before the flop does not open the betting again",
      setup: { stacks: [1000, 250, 1000, 1000] },
      // Seat 3 raises to 200. Seat 0 calls. Seat 1 is all-in for 250.
      actions: ["raise 200", "call", "raise 250", "fold"],
      turn: 3,
      legal: [fold, call(50)],
    },
    {
      name: "two short all-ins that add up to a full raise open it again",
      setup: twoShortRaises,
      // Seat 1 bets 100. Seat 2 is all-in for 125. Seat 3 calls. Seat 4
      // is all-in for 200. Seat 0 calls. Seat 1 now faces a raise of 100.
      actions: [
        ...fiveToFlop,
        "bet 100",
        "raise 125",
        "call",
        "raise 200",
        "call",
      ],
      turn: 1,
      legal: [fold, call(100), raise(300, 900)],
    },
    {
      name: "but not for a seat that faces less than a full raise",
      setup: twoShortRaises,
      // As above. Then seat 1 calls. Seat 3 faces a raise of only 75.
      actions: [
        ...fiveToFlop,
        "bet 100",
        "raise 125",
        "call",
        "raise 200",
        "call",
        "call",
      ],
      turn: 3,
      legal: [fold, call(75)],
    },
    {
      name: "the bet to call is a full big blind, also if the blind is short",
      setup: { stacks: [1000, 1000, 60] },
      actions: [],
      turn: 0,
      legal: [fold, call(100), raise(200, 1000)],
    },
    {
      name: "but no more than the seats that are left can match",
      setup: { stacks: [1000, 1000, 60] },
      actions: ["fold"],
      turn: 1,
      legal: [fold, call(10)],
    },
  ];

  it.each(cases)("$name", ({ setup, actions, turn, legal: expected }) => {
    const { state } = hand(setup, ...actions);
    expect(poker.seatsToAct(state)).toEqual([turn]);
    expect(legal(state)).toEqual(expected);
    // No other seat may do anything.
    state.seats.forEach((_, seat) => {
      if (seat !== turn) expect(poker.legalActions(state, seat)).toEqual([]);
    });
  });

  it("takes every amount in the range, and nothing outside it", () => {
    const { state } = hand(deep, "raise 300");
    for (const amount of [500, 501, 2500, 5000]) {
      const next = poker.apply(state, 1, { type: "raise", amount }).state;
      expect(next.seats[1]!.bet).toBe(amount);
      expect(next.seats[1]!.stack).toBe(5000 - amount);
    }
    for (const amount of [0, 300, 499, 5001, 600.5, NaN, Infinity, -500]) {
      expect(() => poker.apply(state, 1, { type: "raise", amount })).toThrow(
        IllegalActionError,
      );
    }
  });

  const refused: [string, number, unknown][] = [
    ["an action out of turn", 1, { type: "call" }],
    ["an action of a seat with no cards", 3, { type: "fold" }],
    ["a check when there is a bet to call", 0, { type: "check" }],
    ["a bet when there is a bet already", 0, { type: "bet", amount: 300 }],
    ["a raise with no amount", 0, { type: "raise" }],
    ["a raise with a text as amount", 0, { type: "raise", amount: "300" }],
    ["an unknown action", 0, { type: "draw" }],
    ["an action with no type", 0, {}],
    ["a text", 0, "fold"],
    ["nothing", 0, null],
  ];

  it.each(refused)("refuses %s", (_, seat, given) => {
    const { state } = newHand({ stacks: [1000, 1000, 1000, null] });
    expect(() => poker.apply(state, seat, given as never)).toThrow(
      IllegalActionError,
    );
  });

  it("refuses a call when the seat can check", () => {
    const { state } = hand(three, ...toFlop);
    expect(() => poker.apply(state, 1, { type: "call" })).toThrow(
      IllegalActionError,
    );
    expect(() => poker.apply(state, 1, { type: "raise", amount: 200 })).toThrow(
      IllegalActionError,
    );
  });

  it("refuses every action when the hand is over", () => {
    const { state } = hand(three, "fold", "fold");
    expect(state.phase).toBe("finished");
    expect(poker.seatsToAct(state)).toEqual([]);
    for (const seat of [0, 1, 2]) {
      expect(poker.legalActions(state, seat)).toEqual([]);
      expect(() => poker.apply(state, seat, { type: "fold" })).toThrow(
        IllegalActionError,
      );
      expect(() => poker.defaultAction(state, seat)).toThrow(
        IllegalActionError,
      );
    }
  });

  it("does not change the state it is given", () => {
    const { state } = newHand(three);
    const copy = cloneData(state);
    poker.apply(state, 0, { type: "raise", amount: 300 });
    poker.view(state, 0);
    expect(state).toEqual(copy);
  });

  it("checks for a seat that ran out of time, or folds if it cannot", () => {
    const { state } = newHand(three);
    expect(poker.defaultAction(state, 0)).toEqual({ type: "fold" });
    expect(() => poker.defaultAction(state, 1)).toThrow(IllegalActionError);
    const atBigBlind = play(state, "call", "call").state;
    expect(poker.defaultAction(atBigBlind, 2)).toEqual({ type: "check" });
  });
});

describe("Hold'em: betting rounds", () => {
  it("deals the flop, the turn and the river after each round", () => {
    const { state, events } = hand(three, ...toFlop);
    expect(state.phase).toBe("flop");
    expect(state.board).toHaveLength(3);
    // The first seat after the button that is still in acts first.
    expect(state.turn).toBe(1);
    expect(eventsOf(events, "betsCollected")).toEqual([
      { type: "betsCollected", pots: [{ amount: 300, eligible: [0, 1, 2] }] },
    ]);
    expect(eventsOf(events, "boardDealt")).toEqual([
      { type: "boardDealt", street: "flop", cards: state.board },
    ]);

    const turn = play(state, ...checkRound).state;
    expect(turn.phase).toBe("turn");
    expect(turn.board).toHaveLength(4);
    expect(turn.turn).toBe(1);

    const river = play(turn, ...checkRound).state;
    expect(river.phase).toBe("river");
    expect(river.board).toHaveLength(5);
    expect(river.board.slice(0, 4)).toEqual(turn.board);

    const end = play(river, ...checkRound).state;
    expect(end.phase).toBe("finished");
    expect(new Set(allCards(end)).size).toBe(52);
  });

  it("starts each round with the first seat after the button that can act", () => {
    // Seat 1 folds before the flop. Seat 2 acts first after it.
    const { state } = hand(three, "call", "fold", "check");
    expect(state.phase).toBe("flop");
    expect(state.turn).toBe(2);
  });

  it("ends a round only when every bet is matched", () => {
    const { state } = hand(deep, ...toFlop, "bet 200", "raise 600", "call");
    // Seat 1 bet 200 and must still answer the raise.
    expect(state.phase).toBe("flop");
    expect(state.turn).toBe(1);
    expect(play(state, "call").state.phase).toBe("turn");
  });

  it("keeps the chips of the hand the same at every step", () => {
    let { state } = newHand(deep);
    const script = [
      "raise 300",
      "call",
      "call",
      "bet 400",
      "raise 1200",
      "fold",
      "call",
      "check",
      "bet 900",
      "call",
      "check",
      "check",
    ];
    for (const text of script) {
      expect(allChips(state)).toBe(15000);
      state = play(state, text).state;
    }
    expect(state.phase).toBe("finished");
    expect(allChips(state)).toBe(15000);
    expect(nets(state).reduce((sum, net) => sum! + net!, 0)).toBe(0);
  });

  it("gives the pot to the last seat when all others fold", () => {
    const { state, events } = hand(three, "raise 300", "fold", "fold");
    expect(state.phase).toBe("finished");
    // Nobody called the raise. The part above the big blind goes back.
    expect(eventsOf(events, "uncalledBetReturned")).toEqual([
      { type: "uncalledBetReturned", seat: 0, amount: 200 },
    ]);
    expect(eventsOf(events, "potWon")).toEqual([
      {
        type: "potWon",
        pot: 0,
        amount: 250,
        winners: [{ seat: 0, amount: 250 }],
      },
    ]);
    expect(nets(state)).toEqual([150, -50, -100]);
    expect(stacks(state)).toEqual([1150, 950, 900]);
    // The winner does not have to show.
    expect(eventsOf(events, "showed")).toEqual([]);
    expect(poker.view(state, 1).seats[0]!.cards).toBeNull();
  });

  it("gives the blinds to the big blind when all fold to it", () => {
    const { state } = hand(three, "fold", "fold");
    expect(nets(state)).toEqual([0, -50, 50]);
  });

  it("gives back the part of an all-in that a short stack cannot call", () => {
    const { state, events } = hand(
      { stacks: [1000, 300] },
      "raise 1000",
      "call",
    );
    expect(eventsOf(events, "uncalledBetReturned")).toEqual([
      { type: "uncalledBetReturned", seat: 0, amount: 700 },
    ]);
    expect(eventsOf(events, "betsCollected")[0]!.pots).toEqual([
      { amount: 600, eligible: [0, 1] },
    ]);
    expect(state.phase).toBe("finished");
    expect(allChips(state)).toBe(1300);
  });

  it("ends the round when the big blind is all-in and has no option", () => {
    const { state } = hand({ stacks: [1000, 1000, 100] }, "call", "call");
    expect(state.phase).toBe("flop");
    expect(state.turn).toBe(1);
  });
});

describe("Hold'em: showdown", () => {
  // Seat 0 has aces, seat 1 has kings, seat 2 has nothing.
  const holes = { 0: "AS AD", 1: "KS KD", 2: "7C 2D" };
  const board = "QH 9C 5S 3D 8H";

  function dealt(setup: HandSetup, hole: Record<number, string>, run: string) {
    return withCards(newHand(setup).state, hole, run);
  }

  it("lets the first seat after the button show first when nobody bet", () => {
    const start = dealt(three, holes, board);
    const { state, events } = play(
      start,
      ...toFlop,
      ...checkRound,
      ...checkRound,
      ...checkRound,
    );
    const shows = events.filter(
      (event) => event.type === "showed" || event.type === "mucked",
    );
    expect(shows).toMatchObject([
      {
        type: "showed",
        seat: 1,
        cards: cards("KS KD"),
        hand: { category: "pair" },
      },
      // Seat 2 cannot beat the kings. It gives up its cards face down.
      { type: "mucked", seat: 2 },
      {
        type: "showed",
        seat: 0,
        cards: cards("AS AD"),
        hand: { category: "pair" },
      },
    ]);
    expect(eventsOf(events, "potWon")).toEqual([
      {
        type: "potWon",
        pot: 0,
        amount: 300,
        winners: [{ seat: 0, amount: 300 }],
      },
    ]);
    expect(nets(state)).toEqual([200, -100, -100]);
  });

  it("lets the last seat that bet or raised show first", () => {
    const start = dealt(three, holes, board);
    const { events } = play(
      start,
      ...toFlop,
      ...checkRound,
      ...checkRound,
      "check",
      "check",
      "bet 100",
      "call",
      "fold",
    );
    const shows = events.filter(
      (event) => event.type === "showed" || event.type === "mucked",
    );
    expect(shows).toMatchObject([
      { type: "showed", seat: 0 },
      { type: "mucked", seat: 1 },
    ]);
  });

  it("makes a seat show when it beats the hands shown before it", () => {
    // Seat 1 bets the river with kings and seat 0 calls with aces.
    const start = dealt(three, holes, board);
    const { state, events } = play(
      start,
      ...toFlop,
      ...checkRound,
      ...checkRound,
      "bet 100",
      "fold",
      "call",
    );
    expect(eventsOf(events, "showed").map((event) => event.seat)).toEqual([
      1, 0,
    ]);
    expect(eventsOf(events, "mucked")).toEqual([]);
    expect(nets(state)).toEqual([300, -200, -100]);
  });

  it("keeps a mucked hand hidden from the others, also after the hand", () => {
    const start = dealt(three, holes, board);
    const { state } = play(
      start,
      ...toFlop,
      ...checkRound,
      ...checkRound,
      ...checkRound,
    );
    for (const viewer of [0, 1, "spectator"] as const) {
      const view = poker.view(state, viewer);
      expect(view.seats[2]).toMatchObject({ cards: null, hand: null });
      expect(JSON.stringify(view)).not.toContain("7C");
    }
    // The seat still sees its own cards.
    expect(poker.view(state, 2).cards).toEqual(cards("7C 2D"));
  });

  it("names the hands that are shown", () => {
    const start = dealt(three, holes, board);
    const { state } = play(
      start,
      ...toFlop,
      ...checkRound,
      ...checkRound,
      ...checkRound,
    );
    const view = poker.view(state, "spectator");
    expect(view.seats[0]).toMatchObject({
      cards: cards("AS AD"),
      hand: { category: "pair", cards: cards("AD AS QH 9C 8H") },
    });
    expect(view.seats[1]!.hand!.cards).toEqual(cards("KD KS QH 9C 8H"));
  });

  it("splits the pot between equal hands, the odd chip to the first after the button", () => {
    // The board is a straight to the ace. Both seats play the board.
    const start = dealt(
      { ...three, smallBlind: 5, bigBlind: 10 },
      { 0: "7C 8D", 1: "2C 3D", 2: "2H 3S" },
      "AS KS QD JC TH",
    );
    const { state, events } = play(
      start,
      "raise 25",
      "call",
      "call",
      "bet 10",
      "call",
      "fold",
      "check",
      "check",
      "check",
      "check",
    );
    expect(eventsOf(events, "potWon")).toEqual([
      {
        type: "potWon",
        pot: 0,
        amount: 95,
        winners: [
          { seat: 1, amount: 48 },
          { seat: 2, amount: 47 },
        ],
      },
    ]);
    expect(nets(state)).toEqual([-25, 13, 12]);
    // Both show: the second hand is as good as the first.
    expect(eventsOf(events, "showed").map((event) => event.seat)).toEqual([
      1, 2,
    ]);
  });

  it("pays a side pot for each all-in of another size", () => {
    // The shorter the stack, the better the hand.
    const start = dealt(
      { stacks: [300, 100, 700, 2000] },
      { 0: "KS KD", 1: "AS AD", 2: "QS QD", 3: "3H 5D" },
      "2C 7D 9H JS 4C",
    );
    const { state, events } = play(start, "raise 2000", "call", "call", "call");
    expect(eventsOf(events, "uncalledBetReturned")).toEqual([
      { type: "uncalledBetReturned", seat: 3, amount: 1300 },
    ]);
    expect(eventsOf(events, "betsCollected")[0]!.pots).toEqual([
      { amount: 400, eligible: [0, 1, 2, 3] },
      { amount: 600, eligible: [0, 2, 3] },
      { amount: 800, eligible: [2, 3] },
    ]);
    expect(poker.result(state)!.pots).toEqual([
      {
        amount: 400,
        eligible: [0, 1, 2, 3],
        winners: [{ seat: 1, amount: 400 }],
      },
      { amount: 600, eligible: [0, 2, 3], winners: [{ seat: 0, amount: 600 }] },
      { amount: 800, eligible: [2, 3], winners: [{ seat: 2, amount: 800 }] },
    ]);
    expect(nets(state)).toEqual([300, 300, 100, -700]);
    expect(stacks(state)).toEqual([600, 400, 800, 1300]);
  });

  it("turns all hands face up when no more bets can be made", () => {
    const start = dealt(
      { stacks: [300, 100, 700, 2000] },
      { 0: "KS KD", 1: "AS AD", 2: "QS QD", 3: "3H 5D" },
      "2C 7D 9H JS 4C",
    );
    const { state, events } = play(start, "raise 2000", "call", "call", "call");
    const order = events
      .filter((event) => event.type === "showed" || event.type === "boardDealt")
      .map((event) =>
        event.type === "showed"
          ? `${event.seat}:${event.hand?.category ?? "no hand yet"}`
          : event.street,
      );
    expect(order).toEqual([
      // First the cards, with the board still to come.
      "1:no hand yet",
      "2:no hand yet",
      "3:no hand yet",
      "0:no hand yet",
      "flop",
      "turn",
      "river",
      // Then the showdown. Nobody can muck: the cards are face up already.
      "1:pair",
      "2:pair",
      "3:high-card",
      "0:pair",
    ]);
    expect(eventsOf(events, "mucked")).toEqual([]);
    expect(state.board).toEqual(cards("2C 7D 9H JS 4C"));
    expect(poker.view(state, "spectator").seats[3]).toMatchObject({
      cards: cards("3H 5D"),
      hand: { category: "high-card" },
    });
  });

  it("splits a side pot with an odd chip, and gives the main pot to another seat", () => {
    // Seat 1 is all-in for 100 with the best hand. Seats 2 and 3 tie.
    const start = dealt(
      { stacks: [1000, 100, 1000, 1000] },
      { 0: "7C 8D", 1: "TD 2C", 2: "AD 9C", 3: "AH 9D" },
      "AS KS QD JC 4H",
    );
    const { state, events } = play(
      start,
      "raise 205",
      "call",
      "call",
      "call",
      // The flop. Seat 1 is all-in and seat 0 folds.
      "bet 100",
      "call",
      "fold",
      "check",
      "check",
      "check",
      "check",
    );
    expect(poker.result(state)!.pots).toEqual([
      { amount: 400, eligible: [1, 2, 3], winners: [{ seat: 1, amount: 400 }] },
      {
        amount: 515,
        eligible: [2, 3],
        winners: [
          { seat: 2, amount: 258 },
          { seat: 3, amount: 257 },
        ],
      },
    ]);
    expect(nets(state)).toEqual([-205, 300, -47, -48]);
    // Seats 2 and 3 lose the main pot, but must show to win the side pot.
    expect(eventsOf(events, "showed").map((event) => event.seat)).toEqual([
      1, 2, 3,
    ]);
  });

  it("lets a seat muck when it can win neither the main pot nor a side pot", () => {
    // Seat 1 is all-in with the best hand. Seat 3 has the worst hand: it
    // loses the main pot to seat 1 and the side pot to seat 2.
    const start = dealt(
      { stacks: [1000, 100, 1000, 1000] },
      { 0: "7C 8D", 1: "TD 2C", 2: "AD 9C", 3: "6H 5D" },
      "AS KS QD JC 4H",
    );
    const { events } = play(
      start,
      "call",
      "fold",
      "call",
      "check",
      // The flop. Seats 2 and 3 make a side pot.
      "bet 100",
      "call",
      "check",
      "check",
      "check",
      "check",
    );
    const shows = events
      .filter((event) => event.type === "showed" || event.type === "mucked")
      .map((event) => `${event.type} ${event.seat}`);
    expect(shows).toEqual(["showed 1", "showed 2", "mucked 3"]);
  });
});

describe("Hold'em: what a viewer sees", () => {
  it("shows a seat its own cards and hides the cards of the others", () => {
    const { state } = newHand(three);
    const view = poker.view(state, 1);
    expect(view.viewer).toBe(1);
    expect(view.cards).toEqual(state.seats[1]!.cards);
    for (const seat of view.seats) {
      expect(seat).toMatchObject({ cardCount: 2, cards: null, hand: null });
    }
    const hidden = [
      ...state.deck,
      ...state.seats[0]!.cards,
      ...state.seats[2]!.cards,
    ];
    const text = JSON.stringify(view);
    for (const card of hidden) expect(text).not.toContain(card);
  });

  it("shows a spectator no hole cards at all", () => {
    const { state } = newHand(three);
    const view = poker.view(state, "spectator");
    expect(view.cards).toEqual([]);
    expect(view.legalActions).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/"[2-9TJQKA][CDHS]"/);
  });

  it("holds all that the screen needs in the middle of a round", () => {
    const { state } = hand(deep, ...toFlop, "bet 200", "fold");
    const view = poker.view(state, 0);
    expect(view).toMatchObject({
      variant: "holdem",
      smallBlind: 50,
      bigBlind: 100,
      phase: "flop",
      button: 0,
      smallBlindSeat: 1,
      bigBlindSeat: 2,
      turn: 0,
      board: state.board,
      // The pot of the first round. Seat 2 folded and cannot win it.
      pots: [{ amount: 300, eligible: [0, 1] }],
      totalPot: 500,
      currentBet: 200,
      legalActions: [fold, call(200), raise(400, 4900)],
      result: null,
    });
    expect(view.seats).toMatchObject([
      { stack: 4900, bet: 0, committed: 100, folded: false, allIn: false },
      { stack: 4700, bet: 200, committed: 300, folded: false, allIn: false },
      { stack: 4900, bet: 0, committed: 100, folded: true, cardCount: 0 },
    ]);
    // A seat that is not in turn gets no actions.
    expect(poker.view(state, 1).legalActions).toEqual([]);
  });

  it("shows the side pots and who can win each during the hand", () => {
    const { state } = hand({ stacks: [1000, 1000, 40] }, "call", "call");
    const view = poker.view(state, "spectator");
    expect(view.phase).toBe("flop");
    expect(view.pots).toEqual([
      { amount: 120, eligible: [0, 1, 2] },
      { amount: 120, eligible: [0, 1] },
    ]);
    expect(view.seats[2]).toMatchObject({ stack: 0, allIn: true });
  });

  it("gives the result with the new stacks when the hand is over", () => {
    const { state } = hand(three, "raise 300", "fold", "fold");
    const view = poker.view(state, 2);
    expect(view.phase).toBe("finished");
    expect(view.turn).toBeNull();
    expect(view.pots).toEqual([]);
    expect(view.totalPot).toBe(0);
    expect(view.result).toEqual(poker.result(state));
    expect(view.result!.seats).toEqual([
      { stack: 1150, net: 150 },
      { stack: 950, net: -50 },
      { stack: 900, net: -100 },
    ]);
    expect(poker.result(newHand(three).state)).toBeNull();
  });

  it("names the viewer's own hand from the flop on, for the viewer alone", () => {
    const start = withCards(
      newHand(three).state,
      { 0: "AS AD", 1: "KS KD", 2: "7C 2D" },
      "AH 7D 2C 7S 9H",
    );
    // Before the flop a seat has only two cards: no hand yet.
    expect(poker.view(start, 0).hand).toBeNull();

    const flop = play(start, ...toFlop).state;
    expect(poker.view(flop, 0).hand).toMatchObject({
      category: "three-of-a-kind",
      cards: cards("AD AH AS 7D 2C"),
    });
    expect(poker.view(flop, 1).hand!.category).toBe("pair");
    expect(poker.view(flop, 2).hand).toMatchObject({
      category: "two-pair",
      cards: cards("7C 7D 2C 2D AH"),
    });
    // The hand follows the board.
    const turn = play(flop, ...checkRound).state;
    expect(poker.view(turn, 0).hand!.category).toBe("full-house");
    expect(poker.view(turn, 2).hand!.cards).toEqual(cards("7C 7D 7S 2C 2D"));

    // No other viewer gets it: not as the viewer's hand, not at the seat.
    expect(poker.view(turn, "spectator").hand).toBeNull();
    for (const viewer of [1, 2, "spectator"] as const) {
      const view = poker.view(turn, viewer);
      expect(view.seats[0]!.hand).toBeNull();
      expect(JSON.stringify(view)).not.toContain("AS");
    }
    // After a fold the seat has no cards and no hand.
    const folded = play(turn, "bet 100", "fold").state;
    expect(poker.view(folded, 2).hand).toBeNull();
  });

  it("still names the viewer's own hand after it mucked", () => {
    const start = withCards(
      newHand(three).state,
      { 0: "AS AD", 1: "KS KD", 2: "7C 2D" },
      "QH 9C 5S 3D 8H",
    );
    const state = play(start, ...toFlop, ...Array(9).fill("check")).state;
    expect(state.seats[2]!.shown).toBe(false);
    expect(poker.view(state, 2).hand).toMatchObject({
      category: "high-card",
      cards: cards("QH 9C 8H 7C 5S"),
    });
    expect(poker.view(state, 0).seats[2]!.hand).toBeNull();
    expect(poker.view(state, 0).hand!.category).toBe("pair");
  });

  it("gives a seat with no cards the view of a watcher", () => {
    const { state } = newHand({ stacks: [1000, null, 1000, 1000] });
    const view = poker.view(state, 1);
    expect(view.viewer).toBe(1);
    expect(view.cards).toEqual([]);
    expect(view.hand).toBeNull();
    expect(view.legalActions).toEqual([]);
    expect(view.seats[1]).toBeNull();
  });

  it("refuses a viewer that is not a seat of the table", () => {
    const { state } = newHand(three);
    for (const viewer of [3, -1, 0.5, "0", null]) {
      expect(() => poker.view(state, viewer as never)).toThrow("no such seat");
    }
  });

  it("uses the options the test helper builds", () => {
    // A guard for the helper itself: seat 2 is new, seat 1 gets no cards.
    expect(
      optionsOf({ stacks: [10, null, 20], newPlayers: [2] }).seats,
    ).toEqual([
      { stack: 10, postsBigBlind: false },
      null,
      { stack: 20, postsBigBlind: true },
    ]);
  });
});
