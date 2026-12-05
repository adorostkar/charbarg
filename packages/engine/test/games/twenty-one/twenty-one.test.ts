import { describe, expect, it } from "vitest";
import {
  IllegalActionError,
  isWholeTwentyOneShoe,
  startTwentyOneRound,
  twentyOne,
  twentyOneShoeAfterRound,
  twentyOneShoeCards,
  type Card,
  type TwentyOneState,
  type Viewer,
} from "../../../src/index.ts";
import {
  act,
  allCards,
  dealOrder,
  dealt,
  eventsOf,
  netOf,
  playRound,
  shoeWith,
} from "./support.ts";

function newTable(seatCount = 3, seed = "seed") {
  return twentyOne.create({ seatCount, options: {}, seed });
}

/** After this, any try to change the data throws. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const outcomes = (state: TwentyOneState, seat = 0) =>
  state.seats[seat]!.hands.map((hand) => hand.outcome);

describe("21: a new table", () => {
  it("takes 1 to 5 seats", () => {
    expect(twentyOne.minSeats).toBe(1);
    expect(twentyOne.maxSeats).toBe(5);
    for (const seatCount of [1, 5]) {
      expect(newTable(seatCount).state.seats).toHaveLength(seatCount);
    }
    for (const seatCount of [0, 6, 2.5]) {
      expect(() => newTable(seatCount)).toThrow("1 to 5 seats");
    }
  });

  it("takes no options", () => {
    const bad = [
      { decks: 8 },
      { shoe: undefined },
      [],
      null,
      undefined,
      "none",
    ];
    for (const options of bad) {
      expect(() =>
        twentyOne.create({
          seatCount: 2,
          options: options as never,
          seed: "s",
        }),
      ).toThrow("no options");
    }
    expect(newTable(2).state.seats).toHaveLength(2);
  });

  it("gives every seat 1000 chips and shuffles a new shoe of 6 decks", () => {
    const { state, events } = newTable(3);
    expect(state.seats.map((player) => player!.stack)).toEqual([
      1000, 1000, 1000,
    ]);
    expect(events).toEqual([{ type: "shuffled", midRound: false }]);
    expect(state.shoe.cards).toHaveLength(312);
    expect(isWholeTwentyOneShoe(state.shoe)).toBe(true);
    expect(state.shoe.cards).not.toEqual(twentyOneShoeCards());
    expect(state.phase).toBe("bet");
    expect(state.dealer.cards).toEqual([]);
  });

  it("gives the same shoe for the same seed, and another for another", () => {
    const shoe = (seed: string) => newTable(3, seed).state.shoe.cards;
    expect(shoe("a")).toEqual(shoe("a"));
    expect(shoe("a")).not.toEqual(shoe("b"));
  });
});

describe("21: a round at a table that goes on", () => {
  const shoe = shoeWith(["AS", "KD"]);

  it("leaves an empty seat empty", () => {
    const { state } = startTwentyOneRound({
      stacks: [null, 250, null, 1000, null],
      shoe,
      seed: "s",
    });
    expect(state.seats.map((player) => player?.stack ?? null)).toEqual([
      null,
      250,
      null,
      1000,
      null,
    ]);
    expect(twentyOne.seatsToAct(state)).toEqual([1, 3]);
    expect(twentyOne.legalActions(state, 0)).toEqual([]);
    expect(() => twentyOne.apply(state, 0, { type: "sitOut" })).toThrow(
      IllegalActionError,
    );
  });

  it("refuses a setup that is not valid", () => {
    const start = (stacks: (number | null)[]) =>
      startTwentyOneRound({ stacks, shoe, seed: "s" });
    expect(() => start([])).toThrow("1 to 5 seats");
    expect(() => start([100, 100, 100, 100, 100, 100])).toThrow("1 to 5 seats");
    expect(() => start([null, null])).toThrow("needs a player");
    expect(() => start([100, 9])).toThrow("10 chips or more");
    expect(() => start([100, 0])).toThrow("10 chips or more");
    expect(() => start([100.5])).toThrow("10 chips or more");
    expect(() => start([Number.NaN])).toThrow("10 chips or more");
  });

  it("refuses a shoe that does not hold the right cards", () => {
    const start = (cards: Card[]) =>
      startTwentyOneRound({
        stacks: [100],
        shoe: { cards, discards: [] },
        seed: "s",
      });
    expect(() => start(shoe.cards.slice(1))).toThrow("right cards");
    expect(() => start([...shoe.cards, "AS"])).toThrow("right cards");
    expect(() => start(shoe.cards.map(() => "AS"))).toThrow("right cards");
  });

  it("goes on with the shoe it is given, and does not change the setup", () => {
    const setup = deepFreeze({
      stacks: [500, null],
      shoe: {
        cards: shoe.cards.slice(100),
        discards: shoe.cards.slice(0, 100),
      },
      seed: "s",
    });
    const { state, events } = startTwentyOneRound(setup);
    expect(events).toEqual([]);
    expect(state.shoe).toEqual(setup.shoe);
    expect(state.shoe).not.toBe(setup.shoe);
  });

  it("shuffles all the cards when fewer than 78 are left in the shoe", () => {
    const withLeft = (left: number) =>
      startTwentyOneRound({
        stacks: [500],
        shoe: {
          cards: shoe.cards.slice(312 - left),
          discards: shoe.cards.slice(0, 312 - left),
        },
        seed: "s",
      });
    const atCut = withLeft(78);
    expect(atCut.events).toEqual([]);
    expect(atCut.state.shoe.cards).toHaveLength(78);

    const belowCut = withLeft(77);
    expect(belowCut.events).toEqual([{ type: "shuffled", midRound: false }]);
    expect(belowCut.state.shoe.cards).toHaveLength(312);
    expect(belowCut.state.shoe.discards).toEqual([]);
    expect(isWholeTwentyOneShoe(belowCut.state.shoe)).toBe(true);
  });
});

describe("21: bets", () => {
  it("asks every player at the same time", () => {
    const { state } = newTable(3);
    expect(twentyOne.seatsToAct(state)).toEqual([0, 1, 2]);
    const afterOne = twentyOne.apply(state, 1, { type: "bet", amount: 50 });
    expect(afterOne.events).toEqual([
      { type: "betPlaced", seat: 1, amount: 50 },
    ]);
    expect(afterOne.state.phase).toBe("bet");
    expect(twentyOne.seatsToAct(afterOne.state)).toEqual([0, 2]);
    expect(afterOne.state.seats[1]).toMatchObject({ stack: 950, bet: 50 });
    // A seat cannot bet twice.
    expect(twentyOne.legalActions(afterOne.state, 1)).toEqual([]);
    expect(() =>
      twentyOne.apply(afterOne.state, 1, { type: "bet", amount: 50 }),
    ).toThrow(IllegalActionError);
  });

  it("takes bets from 10 to 500 in steps of 10", () => {
    const { state } = newTable(1);
    expect(twentyOne.legalActions(state, 0)).toEqual([
      { type: "bet", min: 10, max: 500, step: 10 },
      { type: "sitOut" },
    ]);
    for (const amount of [10, 20, 250, 500]) {
      const step = twentyOne.apply(state, 0, { type: "bet", amount });
      expect(step.state.seats[0]).toMatchObject({
        stack: 1000 - amount,
        bet: amount,
      });
    }
    const bad = [0, -10, 5, 15, 505, 510, 10.5, "10", null, Number.NaN];
    for (const amount of [...bad, Infinity, undefined]) {
      expect(
        () => twentyOne.apply(state, 0, { type: "bet", amount } as never),
        `bet of ${amount}`,
      ).toThrow(IllegalActionError);
    }
  });

  it("does not take a bet that is more than the player has", () => {
    const { state } = startTwentyOneRound({
      stacks: [75],
      shoe: null,
      seed: "s",
    });
    expect(twentyOne.legalActions(state, 0)[0]).toEqual({
      type: "bet",
      min: 10,
      max: 70,
      step: 10,
    });
    expect(() =>
      twentyOne.apply(state, 0, { type: "bet", amount: 80 }),
    ).toThrow(IllegalActionError);
    const all = twentyOne.apply(state, 0, { type: "bet", amount: 70 });
    expect(all.state.seats[0]).toMatchObject({ stack: 5, bet: 70 });
  });

  it("refuses data that is not an action", () => {
    const { state } = newTable(1);
    for (const action of [null, undefined, "bet", 10, {}, { type: "hit" }]) {
      expect(() => twentyOne.apply(state, 0, action as never)).toThrow(
        IllegalActionError,
      );
    }
    for (const seat of [1, -1, 0.5, "0"]) {
      expect(() =>
        twentyOne.apply(state, seat as never, { type: "sitOut" }),
      ).toThrow(IllegalActionError);
    }
  });

  it("deals when the last player has chosen", () => {
    const { state } = newTable(3);
    const two = act(state, { type: "bet", amount: 10 }, { type: "sitOut" });
    expect(two.state.phase).toBe("bet");
    expect(two.state.dealer.cards).toEqual([]);
    const all = act(two.state, { type: "bet", amount: 10 });
    expect(all.state.phase).not.toBe("bet");
    expect(all.state.dealer.cards).toHaveLength(2);
  });

  it("gives no cards to a player who sits out", () => {
    const start = startTwentyOneRound({
      stacks: [1000, 1000, 1000],
      shoe: shoeWith(["9S", "8D", "7C", "TH", "6S", "5D"]),
      seed: "s",
    });
    const { state, events } = act(
      start.state,
      { type: "bet", amount: 100 },
      { type: "sitOut" },
      { type: "bet", amount: 100 },
    );
    expect(events).toContainEqual({ type: "satOut", seat: 1 });
    expect(state.seats[1]).toMatchObject({ stack: 1000, bet: 0, hands: [] });
    expect(state.seats[0]!.hands[0]!.cards).toEqual(["9S", "TH"]);
    expect(state.seats[2]!.hands[0]!.cards).toEqual(["8D", "6S"]);
    expect(state.dealer.cards).toEqual(["7C", "5D"]);
    expect(twentyOne.legalActions(state, 1)).toEqual([]);

    const end = act(state, "stand", "stand");
    expect(twentyOne.result(end.state)!.seats[1]).toEqual({
      stack: 1000,
      net: 0,
      refill: 0,
    });
  });

  it("ends the round with no cards dealt when every player sits out", () => {
    const start = newTable(2);
    const { state, events } = act(
      start.state,
      { type: "sitOut" },
      { type: "sitOut" },
    );
    expect(state.phase).toBe("finished");
    expect(state.shoe).toEqual(start.state.shoe);
    expect(state.dealer.cards).toEqual([]);
    const seats = [
      { stack: 1000, net: 0, refill: 0 },
      { stack: 1000, net: 0, refill: 0 },
    ];
    expect(events.at(-1)).toEqual({ type: "roundEnded", seats });
    expect(twentyOne.result(state)).toEqual({ seats });
    expect(twentyOne.seatsToAct(state)).toEqual([]);
  });
});

describe("21: the deal", () => {
  it("deals one card to each player and the dealer, then a second one", () => {
    const { state, events } = dealt({
      players: [
        ["9S", "TH"],
        ["8D", "6S"],
      ],
      dealer: ["7C", "5D"],
    });
    expect(eventsOf(events, "cardDealt")).toEqual([
      { type: "cardDealt", to: 0, card: "9S" },
      { type: "cardDealt", to: 1, card: "8D" },
      { type: "cardDealt", to: "dealer", card: "7C" },
      { type: "cardDealt", to: 0, card: "TH" },
      { type: "cardDealt", to: 1, card: "6S" },
      // The hole card is face down, so the event does not name it.
      { type: "cardDealt", to: "dealer", card: null },
    ]);
    expect(state.dealer).toEqual({ cards: ["7C", "5D"], holeHidden: true });
    expect(state.shoe.cards).toHaveLength(306);
    expect(state.phase).toBe("play");
    expect(state.turn).toEqual({ seat: 0, hand: 0 });
    expect(twentyOne.seatsToAct(state)).toEqual([0]);
  });

  it("keeps all 312 cards in the game", () => {
    const { state } = playRound(
      { players: [["8S", "8D"]], dealer: ["7C", "9D"] },
      "split",
      "hit",
      "stand",
      "double",
    );
    expect(state.phase).toBe("finished");
    expect(allCards(state).sort()).toEqual(twentyOneShoeCards().sort());
  });
});

describe("21: the hands of the players", () => {
  it("lets a player hit until they stand", () => {
    const { state, events } = playRound(
      { players: [["5S", "3D"]], dealer: ["TC", "7D"], next: ["2H", "4C"] },
      "hit",
      "hit",
    );
    expect(eventsOf(events, "hit")).toEqual([
      { type: "hit", seat: 0, hand: 0, card: "2H" },
      { type: "hit", seat: 0, hand: 0, card: "4C" },
    ]);
    expect(state.seats[0]!.hands[0]).toMatchObject({
      cards: ["5S", "3D", "2H", "4C"],
      done: false,
    });
    expect(state.turn).toEqual({ seat: 0, hand: 0 });
    expect(twentyOne.legalActions(state, 0)).toEqual([
      { type: "hit" },
      { type: "stand" },
    ]);

    const end = act(state, "stand");
    expect(end.events[0]).toEqual({ type: "stood", seat: 0, hand: 0 });
    expect(end.state.phase).toBe("finished");
  });

  it("ends a hand that goes over 21, and the bet is lost", () => {
    const { state } = playRound(
      { players: [["TS", "6D"]], dealer: ["TC", "7D"], next: ["9H"] },
      "hit",
    );
    expect(state.phase).toBe("finished");
    expect(outcomes(state)).toEqual(["bust"]);
    expect(netOf(state)).toBe(-100);
  });

  it("ends a hand that reaches 21", () => {
    const { state } = dealt({
      players: [
        ["TS", "6D"],
        ["9S", "9D"],
      ],
      dealer: ["TC", "7D"],
      next: ["5H"],
    });
    const next = act(state, "hit");
    expect(next.state.seats[0]!.hands[0]!.done).toBe(true);
    expect(next.state.turn).toEqual({ seat: 1, hand: 0 });
  });

  it("goes round the table in seat order", () => {
    const { state } = dealt({
      players: [
        ["TS", "6D"],
        ["9S", "9D"],
        ["5C", "5H"],
      ],
      dealer: ["TC", "7D"],
    });
    expect(twentyOne.seatsToAct(state)).toEqual([0]);
    expect(twentyOne.legalActions(state, 1)).toEqual([]);
    expect(() => twentyOne.apply(state, 1, { type: "stand" })).toThrow(
      IllegalActionError,
    );
    const second = act(state, "stand");
    expect(twentyOne.seatsToAct(second.state)).toEqual([1]);
    const third = act(second.state, "stand");
    expect(twentyOne.seatsToAct(third.state)).toEqual([2]);
    expect(act(third.state, "stand").state.phase).toBe("finished");
  });

  it("does not take a bet or an insurance answer during the play", () => {
    const { state } = dealt({ players: [["TS", "6D"]], dealer: ["TC", "7D"] });
    for (const action of [
      { type: "bet", amount: 10 },
      { type: "sitOut" },
      { type: "insurance", take: false },
    ] as const) {
      expect(() => twentyOne.apply(state, 0, action)).toThrow(
        IllegalActionError,
      );
    }
  });
});

describe("21: double", () => {
  const deal = {
    players: [["6S", "5D"]] as [Card, Card][],
    dealer: ["TC", "7D"] as [Card, Card],
    next: ["9H"] as Card[],
  };

  it("doubles the bet for exactly one more card", () => {
    const start = dealt(deal);
    expect(twentyOne.legalActions(start.state, 0)).toContainEqual({
      type: "double",
    });
    const { state, events } = act(start.state, "double");
    expect(events[0]).toEqual({
      type: "doubled",
      seat: 0,
      hand: 0,
      card: "9H",
      bet: 200,
    });
    expect(state.seats[0]!.hands[0]).toMatchObject({
      cards: ["6S", "5D", "9H"],
      bet: 200,
      doubled: true,
      done: true,
    });
    // 20 against the dealer's 17 wins twice the first bet.
    expect(state.phase).toBe("finished");
    expect(netOf(state)).toBe(200);
    expect(state.seats[0]!.stack).toBe(1200);
  });

  it("loses twice the first bet when the hand loses", () => {
    const { state } = playRound({ ...deal, next: ["2H"] }, "double");
    expect(outcomes(state)).toEqual(["lose"]);
    expect(netOf(state)).toBe(-200);
    expect(state.seats[0]!.stack).toBe(800);
  });

  it("is allowed on the first two cards only", () => {
    const { state } = playRound({ ...deal, next: ["2H"] }, "hit");
    expect(twentyOne.legalActions(state, 0)).toEqual([
      { type: "hit" },
      { type: "stand" },
    ]);
    expect(() => twentyOne.apply(state, 0, { type: "double" })).toThrow(
      IllegalActionError,
    );
  });

  it("needs the chips for a second bet", () => {
    const { state } = dealt({ ...deal, stacks: [190], bets: [100] });
    expect(twentyOne.legalActions(state, 0)).toEqual([
      { type: "hit" },
      { type: "stand" },
    ]);
    const exact = dealt({ ...deal, stacks: [200], bets: [100] });
    expect(act(exact.state, "double").state.seats[0]!.stack).toBe(400);
  });
});

describe("21: split", () => {
  it("makes two hands of a pair, each with the same bet and a new card", () => {
    const start = dealt({
      players: [["8S", "8D"]],
      dealer: ["TC", "7D"],
      next: ["3H", "TS"],
    });
    expect(twentyOne.legalActions(start.state, 0)).toEqual([
      { type: "hit" },
      { type: "stand" },
      { type: "double" },
      { type: "split" },
    ]);
    const { state, events } = act(start.state, "split");
    expect(events).toEqual([
      { type: "split", seat: 0, hand: 0, cards: ["3H", "TS"] },
    ]);
    expect(state.seats[0]!.stack).toBe(800);
    expect(state.seats[0]!.hands).toMatchObject([
      { cards: ["8S", "3H"], bet: 100, fromSplit: true, done: false },
      { cards: ["8D", "TS"], bet: 100, fromSplit: true, done: false },
    ]);
    expect(state.turn).toEqual({ seat: 0, hand: 0 });
  });

  it("plays the hands one after the other and pays each on its own", () => {
    const { state, events } = playRound(
      {
        players: [["8S", "8D"]],
        dealer: ["TC", "7D"],
        next: ["3H", "TS", "9C"],
      },
      "split",
      "hit", // 8 + 3 + 9 = 20
      "stand",
      "hit", // 8 + 10 + 2 = 20: the rest of the test shoe starts with a two
    );
    expect(eventsOf(events, "hit").map((event) => event.hand)).toEqual([0, 1]);
    const afterFirst = playRound(
      { players: [["8S", "8D"]], dealer: ["TC", "7D"], next: ["3H", "TS"] },
      "split",
      "stand",
    );
    expect(afterFirst.state.turn).toEqual({ seat: 0, hand: 1 });
    expect(state.turn).toEqual({ seat: 0, hand: 1 });
    const end = act(state, "stand");
    // 20 beats 17 on both hands.
    expect(outcomes(end.state)).toEqual(["win", "win"]);
    expect(netOf(end.state)).toBe(200);
  });

  it("is allowed for two cards with the same points, also unlike tens", () => {
    const canSplit = (cards: [Card, Card]) =>
      twentyOne
        .legalActions(
          dealt({ players: [cards], dealer: ["9C", "7D"] }).state,
          0,
        )
        .some((action) => action.type === "split");
    expect(canSplit(["KS", "QD"])).toBe(true);
    expect(canSplit(["TS", "JD"])).toBe(true);
    expect(canSplit(["AS", "AD"])).toBe(true);
    expect(canSplit(["9S", "9D"])).toBe(true);
    expect(canSplit(["9S", "8D"])).toBe(false);
    expect(canSplit(["AS", "KD"])).toBe(false);
  });

  it("needs the chips for a second bet", () => {
    const { state } = dealt({
      players: [["8S", "8D"]],
      dealer: ["TC", "7D"],
      stacks: [150],
      bets: [100],
    });
    expect(twentyOne.legalActions(state, 0)).toEqual([
      { type: "hit" },
      { type: "stand" },
    ]);
    expect(() => twentyOne.apply(state, 0, { type: "split" })).toThrow(
      IllegalActionError,
    );
  });

  it("can be done again, up to 4 hands", () => {
    const { state } = playRound(
      {
        players: [["8S", "8D"]],
        dealer: ["TC", "7D"],
        next: ["8H", "8C", "8S", "2D", "8D", "3D"],
      },
      "split", // 8S-8H, 8D-8C
      "split", // 8S-8S, 8H-2D, 8D-8C
      "split", // 8S-8D, 8S-3D, 8H-2D, 8D-8C
    );
    const player = state.seats[0]!;
    expect(player.hands.map((hand) => hand.cards)).toEqual([
      ["8S", "8D"],
      ["8S", "3D"],
      ["8H", "2D"],
      ["8D", "8C"],
    ]);
    expect(player.stack).toBe(600);
    // The first hand is a pair again, but 4 hands is the most.
    expect(twentyOne.legalActions(state, 0)).toEqual([
      { type: "hit" },
      { type: "stand" },
      { type: "double" },
    ]);
  });

  it("lets a split hand double", () => {
    const { state } = playRound(
      {
        players: [["8S", "8D"]],
        dealer: ["TC", "7D"],
        next: ["3H", "TS", "TH"],
      },
      "split",
      "double", // 8 + 3 + 10 = 21
      "stand", // 18
    );
    expect(state.seats[0]!.hands.map((hand) => hand.bet)).toEqual([200, 100]);
    expect(outcomes(state)).toEqual(["win", "win"]);
    expect(netOf(state)).toBe(300);
  });

  it("gives split aces one card each and no more", () => {
    const { state } = playRound(
      {
        players: [
          ["AS", "AD"],
          ["TS", "9D"],
        ],
        dealer: ["9C", "7D"],
        next: ["AH", "5C"],
      },
      "split",
    );
    expect(state.seats[0]!.hands).toMatchObject([
      { cards: ["AS", "AH"], done: true },
      { cards: ["AD", "5C"], done: true },
    ]);
    // The turn is at the next seat: the aces cannot hit or split again.
    expect(state.turn).toEqual({ seat: 1, hand: 0 });
    expect(twentyOne.legalActions(state, 0)).toEqual([]);
  });

  it("pays 21 after a split 1 to 1: it is not a Blackjack", () => {
    const { state } = playRound(
      {
        players: [["AS", "AD"]],
        dealer: ["9C", "8D"],
        next: ["KH", "QC"],
      },
      "split",
    );
    expect(state.phase).toBe("finished");
    expect(outcomes(state)).toEqual(["win", "win"]);
    expect(netOf(state)).toBe(200);

    const tens = playRound(
      { players: [["KS", "QD"]], dealer: ["9C", "8D"], next: ["AH", "5C"] },
      "split",
    );
    // The first hand has 21 and is done. It is not a Blackjack.
    expect(tens.state.turn).toEqual({ seat: 0, hand: 1 });
    expect(outcomes(act(tens.state, "stand").state)).toEqual(["win", "lose"]);
  });
});

describe("21: Blackjack", () => {
  it("pays 3 to 2 and is not played", () => {
    const { state } = dealt({
      players: [
        ["AS", "KD"],
        ["TS", "9D"],
      ],
      dealer: ["9C", "8D"],
      bets: [50, 100],
    });
    expect(state.seats[0]!.hands[0]!.done).toBe(true);
    expect(twentyOne.legalActions(state, 0)).toEqual([]);
    expect(state.turn).toEqual({ seat: 1, hand: 0 });

    const end = act(state, "stand");
    expect(outcomes(end.state)).toEqual(["blackjack"]);
    expect(netOf(end.state)).toBe(75);
    expect(end.state.seats[0]!.stack).toBe(1075);
  });

  it("beats a dealer 21 made with three cards", () => {
    const { state } = playRound(
      {
        players: [
          ["AS", "KD"],
          ["TS", "9D"],
        ],
        dealer: ["6C", "5D"],
        next: ["TH"],
      },
      "stand",
    );
    expect(state.dealer.cards).toEqual(["6C", "5D", "TH"]);
    expect(outcomes(state, 0)).toEqual(["blackjack"]);
    expect(outcomes(state, 1)).toEqual(["lose"]);
  });

  it("ends the round at once when it is the only hand", () => {
    const { state, events } = dealt({
      players: [["AS", "KD"]],
      dealer: ["6C", "5D"],
    });
    expect(state.phase).toBe("finished");
    // The dealer shows the hole card but takes no card.
    expect(eventsOf(events, "holeCardShown")).toEqual([
      { type: "holeCardShown", card: "5D" },
    ]);
    expect(state.dealer.cards).toEqual(["6C", "5D"]);
    expect(netOf(state)).toBe(150);
  });
});

describe("21: the dealer", () => {
  const dealerPlays = (dealer: [Card, Card], next: Card[] = []) =>
    playRound({ players: [["TS", "8D"]], dealer, next }, "stand");

  it("shows the hole card after the last hand", () => {
    const start = dealt({ players: [["TS", "8D"]], dealer: ["9C", "8H"] });
    expect(start.state.dealer.holeHidden).toBe(true);
    const { state, events } = act(start.state, "stand");
    expect(events[1]).toEqual({ type: "holeCardShown", card: "8H" });
    expect(state.dealer.holeHidden).toBe(false);
  });

  it("takes cards on 16 or less", () => {
    const { state, events } = dealerPlays(["9C", "2H"], ["3S", "2D", "4C"]);
    expect(eventsOf(events, "dealerDrew").map((event) => event.card)).toEqual([
      "3S",
      "2D",
      "4C",
    ]);
    // 9 + 2 + 3 + 2 = 16, then the four makes 20.
    expect(state.dealer.cards).toEqual(["9C", "2H", "3S", "2D", "4C"]);
    expect(outcomes(state)).toEqual(["lose"]);
  });

  it("stands on 17 or more", () => {
    for (const dealer of [
      ["TC", "7H"],
      ["9C", "9H"],
      ["TC", "QH"],
    ] as [Card, Card][]) {
      const { state, events } = dealerPlays(dealer);
      expect(eventsOf(events, "dealerDrew")).toEqual([]);
      expect(state.dealer.cards).toEqual(dealer);
    }
  });

  it("stands on a soft 17", () => {
    const { state, events } = dealerPlays(["6C", "AH"]);
    expect(eventsOf(events, "dealerDrew")).toEqual([]);
    expect(state.dealer.cards).toEqual(["6C", "AH"]);
    expect(outcomes(state)).toEqual(["win"]);
  });

  it("takes a card on a soft 16, and goes on if the ace then counts 1", () => {
    const { state } = dealerPlays(["5C", "AH"], ["9S", "4D"]);
    // Soft 16, then 15 with the nine, then 19 with the four.
    expect(state.dealer.cards).toEqual(["5C", "AH", "9S", "4D"]);
    expect(outcomes(state)).toEqual(["lose"]);
  });

  it("goes bust above 21, and then every hand left wins", () => {
    const { state } = dealerPlays(["TC", "6H"], ["KS"]);
    expect(state.dealer.cards).toEqual(["TC", "6H", "KS"]);
    expect(outcomes(state)).toEqual(["win"]);
    expect(netOf(state)).toBe(100);
  });

  it("takes no card when every hand is bust", () => {
    const { state, events } = playRound(
      {
        players: [
          ["TS", "6D"],
          ["TH", "5D"],
        ],
        dealer: ["9C", "2H"],
        next: ["KS", "KD"],
      },
      "hit",
      "hit",
    );
    expect(state.phase).toBe("finished");
    expect(eventsOf(events, "holeCardShown")).toHaveLength(1);
    expect(eventsOf(events, "dealerDrew")).toEqual([]);
    expect(state.dealer).toEqual({ cards: ["9C", "2H"], holeHidden: false });
    expect(netOf(state, 0)).toBe(-100);
    expect(netOf(state, 1)).toBe(-100);
  });

  it("takes cards when one hand is bust and another is not", () => {
    const { state } = playRound(
      {
        players: [
          ["TS", "6D"],
          ["TH", "8D"],
        ],
        dealer: ["9C", "2H"],
        next: ["KS", "8C"],
      },
      "hit",
      "stand",
    );
    expect(state.dealer.cards).toEqual(["9C", "2H", "8C"]);
    expect(outcomes(state, 0)).toEqual(["bust"]);
    expect(outcomes(state, 1)).toEqual(["lose"]);
  });
});

describe("21: the payout", () => {
  const stand = (player: [Card, Card], dealer: [Card, Card], next?: Card[]) =>
    playRound({ players: [player], dealer, next, bets: [60] }, "stand").state;

  it("pays a win 1 to 1", () => {
    const state = stand(["TS", "9D"], ["TC", "8H"]);
    expect(outcomes(state)).toEqual(["win"]);
    expect(state.seats[0]).toMatchObject({ stack: 1060, net: 60 });
  });

  it("takes the bet of a hand that loses", () => {
    const state = stand(["TS", "7D"], ["TC", "8H"]);
    expect(outcomes(state)).toEqual(["lose"]);
    expect(state.seats[0]).toMatchObject({ stack: 940, net: -60 });
  });

  it("gives the bet back on a push", () => {
    const state = stand(["TS", "8D"], ["TC", "8H"]);
    expect(outcomes(state)).toEqual(["push"]);
    expect(state.seats[0]).toMatchObject({ stack: 1000, net: 0 });
  });

  it("takes the bet of a bust hand even when the dealer goes bust too", () => {
    const { state } = playRound(
      {
        players: [
          ["TS", "6D"],
          ["TH", "8D"],
        ],
        dealer: ["TC", "6H"],
        next: ["KS", "KD"],
      },
      "hit",
      "stand",
    );
    expect(state.dealer.cards).toEqual(["TC", "6H", "KD"]);
    expect(outcomes(state, 0)).toEqual(["bust"]);
    expect(netOf(state, 0)).toBe(-100);
    expect(outcomes(state, 1)).toEqual(["win"]);
  });

  it("reports each hand, then the round, in the events", () => {
    const { events } = playRound(
      {
        players: [
          ["TS", "9D"],
          ["TH", "7D"],
        ],
        dealer: ["TC", "8H"],
        bets: [60, 40],
      },
      "stand",
      "stand",
    );
    expect(events.slice(-3)).toEqual([
      { type: "handSettled", seat: 0, hand: 0, outcome: "win", net: 60 },
      { type: "handSettled", seat: 1, hand: 0, outcome: "lose", net: -40 },
      {
        type: "roundEnded",
        seats: [
          { stack: 1060, net: 60, refill: 0 },
          { stack: 960, net: -40, refill: 0 },
        ],
      },
    ]);
  });

  it("gives a free refill to a player who has too few chips to bet", () => {
    const { state, events } = playRound(
      {
        players: [["TS", "7D"]],
        dealer: ["TC", "8H"],
        stacks: [105],
        bets: [100],
      },
      "stand",
    );
    expect(events).toContainEqual({ type: "refilled", seat: 0, amount: 995 });
    expect(twentyOne.result(state)).toEqual({
      seats: [{ stack: 1000, net: -100, refill: 995 }],
    });
  });

  it("gives no refill to a player who can still make the smallest bet", () => {
    const { state } = playRound(
      {
        players: [["TS", "7D"]],
        dealer: ["TC", "8H"],
        stacks: [110],
        bets: [100],
      },
      "stand",
    );
    expect(twentyOne.result(state)).toEqual({
      seats: [{ stack: 10, net: -100, refill: 0 }],
    });
  });
});

describe("21: the dealer's Blackjack and insurance", () => {
  it("ends the round at once when the dealer shows a ten and has an ace", () => {
    const { state, events } = dealt({
      players: [
        ["TS", "9D"],
        ["AS", "KD"],
      ],
      dealer: ["KC", "AH"],
    });
    expect(events).toContainEqual({ type: "dealerPeeked", blackjack: true });
    expect(events).toContainEqual({ type: "holeCardShown", card: "AH" });
    expect(state.phase).toBe("finished");
    expect(twentyOne.seatsToAct(state)).toEqual([]);
    // A Blackjack against a Blackjack is a push. Every other hand loses.
    expect(outcomes(state, 0)).toEqual(["lose"]);
    expect(outcomes(state, 1)).toEqual(["push"]);
    expect(netOf(state, 0)).toBe(-100);
    expect(netOf(state, 1)).toBe(0);
  });

  it("goes on when the dealer shows a ten and has no ace under it", () => {
    const { state, events } = dealt({
      players: [["TS", "9D"]],
      dealer: ["KC", "9H"],
    });
    expect(events.at(-1)).toEqual({ type: "dealerPeeked", blackjack: false });
    expect(state.phase).toBe("play");
    expect(state.dealer.holeHidden).toBe(true);
  });

  it("does not peek when the dealer shows a card from 2 to 9", () => {
    const { events } = dealt({ players: [["TS", "9D"]], dealer: ["9C", "AH"] });
    expect(eventsOf(events, "dealerPeeked")).toEqual([]);
  });

  it("offers insurance to all players when the dealer shows an ace", () => {
    const { state, events } = dealt({
      players: [
        ["TS", "9D"],
        ["AS", "KD"],
      ],
      dealer: ["AC", "9H"],
    });
    expect(state.phase).toBe("insurance");
    expect(eventsOf(events, "dealerPeeked")).toEqual([]);
    expect(twentyOne.seatsToAct(state)).toEqual([0, 1]);
    for (const seat of [0, 1]) {
      expect(twentyOne.legalActions(state, seat)).toEqual([
        { type: "insurance", take: true },
        { type: "insurance", take: false },
      ]);
      expect(() => twentyOne.apply(state, seat, { type: "stand" })).toThrow(
        IllegalActionError,
      );
      for (const take of ["yes", 1, null, undefined]) {
        expect(() =>
          twentyOne.apply(state, seat, { type: "insurance", take } as never),
        ).toThrow(IllegalActionError);
      }
    }
  });

  it("costs half the bet, and waits for every player", () => {
    const start = dealt({
      players: [
        ["TS", "9D"],
        ["TH", "8D"],
      ],
      dealer: ["AC", "9H"],
      bets: [100, 50],
    });
    const first = twentyOne.apply(start.state, 1, {
      type: "insurance",
      take: true,
    });
    expect(first.events).toEqual([
      { type: "insuranceChosen", seat: 1, amount: 25 },
    ]);
    expect(first.state.seats[1]).toMatchObject({ stack: 925, insurance: 25 });
    expect(first.state.phase).toBe("insurance");
    expect(twentyOne.seatsToAct(first.state)).toEqual([0]);
    expect(twentyOne.legalActions(first.state, 1)).toEqual([]);

    const second = twentyOne.apply(first.state, 0, {
      type: "insurance",
      take: false,
    });
    expect(second.events).toEqual([
      { type: "insuranceChosen", seat: 0, amount: 0 },
      { type: "dealerPeeked", blackjack: false },
    ]);
    expect(second.state.seats[0]).toMatchObject({ stack: 900, insurance: 0 });
    expect(second.state.phase).toBe("play");
    expect(second.state.turn).toEqual({ seat: 0, hand: 0 });
  });

  it("loses the insurance when the dealer has no Blackjack", () => {
    const { state, events } = playRound(
      { players: [["TS", "9D"]], dealer: ["AC", "7H"] },
      { type: "insurance", take: true },
      "stand",
    );
    // 19 beats the dealer's soft 18: +100. The insurance of 50 is lost.
    expect(events).toContainEqual({
      type: "insuranceSettled",
      seat: 0,
      net: -50,
    });
    expect(outcomes(state)).toEqual(["win"]);
    expect(netOf(state)).toBe(50);
    expect(state.seats[0]!.stack).toBe(1050);
  });

  it("pays the insurance 2 to 1 when the dealer has a Blackjack", () => {
    const { state, events } = playRound(
      {
        players: [
          ["TS", "9D"],
          ["TH", "8D"],
        ],
        dealer: ["AC", "KH"],
      },
      { type: "insurance", take: true },
      { type: "insurance", take: false },
    );
    expect(events).toContainEqual({ type: "dealerPeeked", blackjack: true });
    expect(events).toContainEqual({
      type: "insuranceSettled",
      seat: 0,
      net: 100,
    });
    expect(eventsOf(events, "insuranceSettled")).toHaveLength(1);
    expect(state.phase).toBe("finished");
    // Seat 0 loses 100 on the hand and wins 100 on the insurance.
    expect(netOf(state, 0)).toBe(0);
    expect(state.seats[0]!.stack).toBe(1000);
    expect(netOf(state, 1)).toBe(-100);
  });

  it("gives even money to a Blackjack with insurance", () => {
    const withBlackjack = (dealer: [Card, Card]) =>
      playRound(
        { players: [["AS", "KD"]], dealer },
        { type: "insurance", take: true },
      ).state;
    // The dealer has it too: a push, and the insurance pays 100.
    expect(netOf(withBlackjack(["AC", "KH"]))).toBe(100);
    // The dealer has none: the Blackjack pays 150, the insurance loses 50.
    expect(netOf(withBlackjack(["AC", "7H"]))).toBe(100);
  });

  it("does not ask a player who has too few chips for it", () => {
    const { state } = dealt({
      players: [
        ["TS", "9D"],
        ["TH", "8D"],
      ],
      dealer: ["AC", "7H"],
      stacks: [140, 1000],
      bets: [100, 100],
    });
    expect(state.phase).toBe("insurance");
    expect(twentyOne.seatsToAct(state)).toEqual([1]);
    expect(state.seats[0]!.insurance).toBe(0);
    expect(twentyOne.legalActions(state, 0)).toEqual([]);
  });

  it("skips the offer when no player has the chips for it", () => {
    const { state, events } = dealt({
      players: [["TS", "9D"]],
      dealer: ["AC", "KH"],
      stacks: [100],
      bets: [100],
    });
    expect(events).toContainEqual({ type: "dealerPeeked", blackjack: true });
    expect(state.phase).toBe("finished");
    expect(twentyOne.result(state)).toEqual({
      seats: [{ stack: 1000, net: -100, refill: 1000 }],
    });
  });

  it("does not ask a player who sits out", () => {
    const start = startTwentyOneRound({
      stacks: [1000, 1000],
      shoe: shoeWith(
        dealOrder({ players: [["TS", "9D"]], dealer: ["AC", "7H"] }),
      ),
      seed: "s",
    });
    const { state } = act(
      start.state,
      { type: "sitOut" },
      { type: "bet", amount: 100 },
    );
    expect(state.phase).toBe("insurance");
    expect(twentyOne.seatsToAct(state)).toEqual([1]);
    expect(twentyOne.legalActions(state, 0)).toEqual([]);
  });
});

describe("21: the shoe from round to round", () => {
  it("gives the shoe only when the round is over", () => {
    const { state } = dealt({ players: [["TS", "9D"]], dealer: ["9C", "7H"] });
    expect(twentyOne.result(state)).toBeNull();
    expect(() => twentyOneShoeAfterRound(state)).toThrow("not over");
  });

  it("puts the cards of the round on the discards", () => {
    const { state } = playRound(
      {
        players: [
          ["TS", "6D"],
          ["8S", "8D"],
        ],
        dealer: ["9C", "7H"],
        next: ["4H", "2S", "3D"],
      },
      "hit",
      "stand",
      "split",
      "stand",
      "stand",
    );
    const shoe = twentyOneShoeAfterRound(state);
    expect([...shoe.discards].sort()).toEqual(
      // The dealer has 16 and takes the next card of the test shoe, a two.
      ["TS", "6D", "4H", "8S", "2S", "8D", "3D", "9C", "7H", "2C"].sort(),
    );
    expect(shoe.cards).toEqual(state.shoe.cards);
    expect(shoe.cards).toHaveLength(302);
    expect(isWholeTwentyOneShoe(shoe)).toBe(true);
  });

  it("deals the next round from where the last round stopped", () => {
    const first = playRound(
      { players: [["TS", "9D"]], dealer: ["9C", "8H"] },
      "stand",
    );
    const shoe = twentyOneShoeAfterRound(first.state);
    const second = startTwentyOneRound({
      stacks: [twentyOne.result(first.state)!.seats[0]!.stack, 1000],
      shoe,
      seed: "next",
    });
    expect(second.events).toEqual([]);
    const { state } = act(
      second.state,
      { type: "bet", amount: 10 },
      { type: "bet", amount: 10 },
    );
    const [a, b, c, d, e, f] = shoe.cards;
    expect(state.seats[0]!.hands[0]!.cards).toEqual([a, d]);
    expect(state.seats[1]!.hands[0]!.cards).toEqual([b, e]);
    expect(state.dealer.cards).toEqual([c, f]);
    expect(state.shoe.discards).toEqual(shoe.discards);
    expect(state.seats[0]!.stack).toBe(1090);
  });

  it("shuffles the discards when the shoe runs out during a round", () => {
    const whole = shoeWith(
      dealOrder({
        players: [["2S", "3D"]],
        dealer: ["9C", "7H"],
        next: ["4S", "5D"],
      }),
    );
    const start = startTwentyOneRound({
      stacks: [1000],
      shoe: {
        cards: whole.cards.slice(0, 78),
        discards: whole.cards.slice(78),
      },
      seed: "s",
    });
    const betting: TwentyOneState = {
      ...start.state,
      // Only the six cards of the test are left in the shoe.
      shoe: {
        cards: whole.cards.slice(0, 6),
        discards: whole.cards.slice(6),
      },
    };
    const { state, events } = act(
      betting,
      { type: "bet", amount: 10 },
      "hit",
      "hit",
    );
    expect(state.seats[0]!.hands[0]!.cards).toEqual(["2S", "3D", "4S", "5D"]);
    expect(state.shoe).toEqual({ cards: [], discards: whole.cards.slice(6) });
    expect(events).not.toContainEqual({ type: "shuffled", midRound: true });

    // One more card: the shoe is empty, so the discards come back.
    const next = act(state, "hit");
    expect(next.events[0]).toEqual({ type: "shuffled", midRound: true });
    expect(next.events[1]).toMatchObject({ type: "hit", seat: 0, hand: 0 });
    expect(next.state.shoe.discards).toEqual([]);
    expect(next.state.shoe.cards).not.toEqual(whole.cards.slice(7));
    expect(allCards(next.state).sort()).toEqual(twentyOneShoeCards().sort());
    // The shuffle used the random source, and saved where it stopped.
    expect(next.state.rng).not.toEqual(state.rng);
    expect(act(state, "hit").state).toEqual(next.state);
  });
});

describe("21: a seat that ran out of time", () => {
  it("sits out, says no to insurance, and stands", () => {
    const { state } = newTable(2);
    expect(twentyOne.defaultAction(state, 1)).toEqual({ type: "sitOut" });

    const insurance = dealt({ players: [["TS", "9D"]], dealer: ["AC", "7H"] });
    expect(twentyOne.defaultAction(insurance.state, 0)).toEqual({
      type: "insurance",
      take: false,
    });

    const play = dealt({ players: [["5S", "4D"]], dealer: ["9C", "7H"] });
    expect(twentyOne.defaultAction(play.state, 0)).toEqual({ type: "stand" });
  });

  it("has no default action for a seat with nothing to do", () => {
    const { state } = dealt({
      players: [
        ["5S", "4D"],
        ["5H", "4C"],
      ],
      dealer: ["9C", "7H"],
    });
    expect(() => twentyOne.defaultAction(state, 1)).toThrow(IllegalActionError);
    expect(() => twentyOne.defaultAction(state, 7)).toThrow(IllegalActionError);
    const end = act(state, "stand", "stand");
    expect(() => twentyOne.defaultAction(end.state, 0)).toThrow(
      IllegalActionError,
    );
    expect(() => twentyOne.apply(end.state, 0, { type: "stand" })).toThrow(
      "the round is over",
    );
  });
});

describe("21: views", () => {
  const { state } = playRound(
    {
      players: [
        ["AS", "6D"],
        ["8S", "8D"],
      ],
      dealer: ["9C", "7H"],
      next: ["5H"],
      bets: [100, 50],
      stacks: [1000, 700],
    },
    "hit",
  );

  it("shows every hand with its total, the bets and the chips", () => {
    const view = twentyOne.view(state, 0);
    expect(view.viewer).toBe(0);
    expect(view.phase).toBe("play");
    expect(view.turn).toEqual({ seat: 0, hand: 0 });
    expect(view.seats).toEqual([
      {
        stack: 900,
        bet: 100,
        insurance: null,
        net: 0,
        refill: 0,
        hands: [
          {
            cards: ["AS", "6D", "5H"],
            bet: 100,
            doubled: false,
            fromSplit: false,
            done: false,
            outcome: null,
            net: 0,
            total: 12,
            soft: false,
          },
        ],
      },
      {
        stack: 650,
        bet: 50,
        insurance: null,
        net: 0,
        refill: 0,
        hands: [
          {
            cards: ["8S", "8D"],
            bet: 50,
            doubled: false,
            fromSplit: false,
            done: false,
            outcome: null,
            net: 0,
            total: 16,
            soft: false,
          },
        ],
      },
    ]);
    expect(view.result).toBeNull();
  });

  it("shows the dealer's up card only, while the hole card is face down", () => {
    for (const viewer of [0, 1, "spectator"] as Viewer[]) {
      const view = twentyOne.view(state, viewer);
      expect(view.dealer).toEqual({
        cards: ["9C"],
        holeHidden: true,
        total: 9,
        soft: false,
      });
      expect(JSON.stringify(view)).not.toContain("7H");
      expect(view).not.toHaveProperty("shoe");
      expect(view).not.toHaveProperty("rng");
    }
  });

  it("shows the hole card once the dealer has turned it", () => {
    const end = act(state, "stand", "stand");
    const view = twentyOne.view(end.state, "spectator");
    expect(view.dealer).toEqual({
      cards: ["9C", "7H", "2C"],
      holeHidden: false,
      total: 18,
      soft: false,
    });
    expect(view.phase).toBe("finished");
    expect(view.result).toEqual(twentyOne.result(end.state));
    expect(view.seats[1]!.hands[0]).toMatchObject({
      outcome: "lose",
      net: -50,
    });
  });

  it("gives the legal actions to the seat that must act, and to no one else", () => {
    expect(twentyOne.view(state, 0).legalActions).toEqual([
      { type: "hit" },
      { type: "stand" },
    ]);
    expect(twentyOne.view(state, 1).legalActions).toEqual([]);
    expect(twentyOne.view(state, "spectator").legalActions).toEqual([]);
  });

  it("shows the same table to every viewer", () => {
    const strip = (viewer: Viewer) => ({
      ...twentyOne.view(state, viewer),
      viewer: null,
      legalActions: null,
    });
    expect(strip(0)).toEqual(strip("spectator"));
    expect(strip(1)).toEqual(strip("spectator"));
  });

  it("refuses a viewer that is not a seat of the table", () => {
    for (const viewer of [2, -1, 0.5, "0", "watcher"]) {
      expect(() => twentyOne.view(state, viewer as Viewer)).toThrow(
        "no such seat",
      );
    }
  });

  it("lets an empty seat look, with nothing to do", () => {
    const { state: withEmpty } = startTwentyOneRound({
      stacks: [null, 1000],
      shoe: null,
      seed: "s",
    });
    const view = twentyOne.view(withEmpty, 0);
    expect(view.seats[0]).toBeNull();
    expect(view.legalActions).toEqual([]);
  });

  it("is a copy: changing a view does not change the state", () => {
    const view = twentyOne.view(state, 0);
    view.seats[0]!.hands[0]!.cards.push("2C");
    view.dealer.cards.push("2D");
    expect(state.seats[0]!.hands[0]!.cards).toEqual(["AS", "6D", "5H"]);
    expect(state.dealer.cards).toEqual(["9C", "7H"]);
  });
});

describe("21: pure functions", () => {
  it("does not change the state it is given", () => {
    const start = deepFreeze(newTable(2).state);
    const bet = twentyOne.apply(start, 0, { type: "bet", amount: 100 });
    const deal = twentyOne.apply(deepFreeze(bet.state), 1, {
      type: "bet",
      amount: 100,
    });
    let state = deepFreeze(deal.state);
    while (twentyOne.result(state) === null) {
      const seat = twentyOne.seatsToAct(state)[0]!;
      const action = twentyOne.defaultAction(state, seat);
      twentyOne.view(state, seat);
      state = deepFreeze(twentyOne.apply(state, seat, action).state);
    }
    twentyOneShoeAfterRound(state);
    expect(state.phase).toBe("finished");
  });
});
