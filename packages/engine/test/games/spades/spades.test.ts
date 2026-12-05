import { describe, expect, it } from "vitest";
import {
  IllegalActionError,
  spades,
  standardDeck,
  type Card,
  type Seat,
  type SpadesAction,
  type SpadesEvent,
  type SpadesState,
  type Viewer,
} from "../../../src/index.ts";
import {
  allCards,
  bid,
  biddingState,
  finishHand,
  play,
  playState,
} from "./support.ts";

function newMatch(seed = "seed") {
  return spades.create({ seatCount: 4, options: {}, seed });
}

function eventOf<T extends SpadesEvent["type"]>(
  events: SpadesEvent[],
  type: T,
) {
  const found = events.find((event) => event.type === type);
  expect(found, `event ${type}`).toBeDefined();
  return found as Extract<SpadesEvent, { type: T }>;
}

function refused(state: SpadesState, seat: Seat, action: unknown) {
  expect(() => spades.apply(state, seat, action as SpadesAction)).toThrow(
    IllegalActionError,
  );
}

const cardsOf = (state: SpadesState, seat: Seat) =>
  spades
    .legalActions(state, seat)
    .flatMap((action) => (action.type === "playCard" ? [action.card] : []));

const OPEN_BIDS = ["nil", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

describe("Spades: start of the match", () => {
  it("needs 4 seats and takes no options", () => {
    expect(() =>
      spades.create({ seatCount: 3, options: {}, seed: "s" }),
    ).toThrow("4 seats");
    expect(() =>
      spades.create({
        seatCount: 4,
        options: { goal: 300 } as never,
        seed: "s",
      }),
    ).toThrow("no options");
  });

  it("deals 13 cards to every seat", () => {
    const { state, events } = newMatch();
    expect(state.hands.map((hand) => hand.length)).toEqual([13, 13, 13, 13]);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
    expect(events).toEqual([
      { type: "handStarted", handNumber: 1, dealer: state.dealer },
      { type: "dealt", firstSeat: (state.dealer + 1) % 4, count: 13 },
    ]);
  });

  it("chooses the first dealer at random", () => {
    const dealers = new Set<Seat>();
    for (let i = 0; i < 40; i++) dealers.add(newMatch(`s-${i}`).state.dealer);
    expect(dealers.size).toBe(4);
  });

  it("lets the seat after the dealer bid first, with its cards face up", () => {
    const { state } = newMatch();
    const first = (state.dealer + 1) % 4;
    expect(state.phase).toBe("bidding");
    expect(state.looked).toEqual([true, true, true, true]);
    expect(spades.seatsToAct(state)).toEqual([first]);
    expect(spades.legalActions(state, state.dealer)).toEqual([]);
    expect(spades.view(state, first).hand).toEqual(state.hands[first]);
  });
});

describe("Spades: bidding", () => {
  it("lets a seat bid Nil or a number of tricks from 1 to 13", () => {
    expect(spades.legalActions(biddingState(), 0)).toEqual(
      OPEN_BIDS.map((amount) => ({ type: "bid", bid: amount })),
    );
  });

  it("takes one bid from every seat, in turn, high or low", () => {
    const { state, events } = bid(biddingState(), 5, 2, "nil");
    expect(events).toEqual([
      { type: "bid", seat: 0, bid: 5 },
      { type: "bid", seat: 1, bid: 2 },
      { type: "bid", seat: 2, bid: "nil" },
    ]);
    expect(state.bids).toEqual([5, 2, "nil", null]);
    expect(state.phase).toBe("bidding");
    expect(state.turn).toBe(3);
  });

  it("starts the play after the fourth bid: the seat after the dealer leads", () => {
    const start = biddingState({ dealer: 1, turn: 2 });
    const { state } = bid(start, 3, 4, 2, 3);
    expect(state.bids).toEqual([2, 3, 3, 4]);
    expect(state.phase).toBe("play");
    expect(state.turn).toBe(2);
    expect(cardsOf(state, 2)).toEqual(["AD", "KD"]);
  });

  it("refuses a bid that is not on the list", () => {
    const state = biddingState();
    for (const amount of [0, 14, -1, 1.5, "2", "pass", null]) {
      refused(state, 0, { type: "bid", bid: amount });
    }
    refused(state, 0, { type: "bid" });
    refused(state, 0, { type: "playCard", card: "AS" });
    refused(state, 0, 3);
    refused(state, 0, null);
  });

  it("refuses a bid from a seat that is not in turn, and a second bid", () => {
    const state = bid(biddingState(), 4).state;
    refused(state, 0, { type: "bid", bid: 5 });
    refused(state, 2, { type: "bid", bid: 5 });
  });
});

describe("Spades: Blind Nil", () => {
  // Team 0 is 100 behind. Its seats, 0 and 2, may bid Blind Nil.
  const behind = () => biddingState({ score: [50, 150] });

  it("is not on offer for a team that is less than 100 behind", () => {
    const state = biddingState({ score: [51, 150] });
    refused(state, 0, { type: "bid", bid: "blindNil" });
    refused(state, 0, { type: "look" });
  });

  it("deals the cards face down to a team that is 100 or more behind", () => {
    // Team 1 wins the last hand and gets 100 ahead. A new hand starts.
    const { state } = finishHand([3, 4, 2, 6], [2, 5, 1, 5]);
    expect(state.score).toEqual([-50, 100]);
    expect(state.handNumber).toBe(2);
    expect(state.looked).toEqual([false, true, false, true]);
  });

  it("hides the cards from a seat that has not looked yet", () => {
    const state = { ...behind(), looked: [false, true, false, true] };
    expect(spades.view(state, 0)).toMatchObject({
      hand: [],
      looked: [false, true, false, true],
      cardCounts: [2, 2, 2, 2],
    });
    expect(spades.view(state, 1).hand).toEqual(["AH", "KH"]);
    // Seat 2 is not in turn. It waits with its cards face down.
    expect(spades.view(state, 2).hand).toEqual([]);
    expect(spades.legalActions(state, 2)).toEqual([]);
  });

  it("lets such a seat bid Blind Nil or look at its cards", () => {
    const state = { ...behind(), looked: [false, true, false, true] };
    expect(spades.legalActions(state, 0)).toEqual([
      { type: "bid", bid: "blindNil" },
      { type: "look" },
    ]);
    refused(state, 0, { type: "bid", bid: 3 });
    refused(state, 0, { type: "bid", bid: "nil" });
  });

  it("shows the cards after a look, and then takes Blind Nil away", () => {
    const start = { ...behind(), looked: [false, true, false, true] };
    const { state, events } = spades.apply(start, 0, { type: "look" });
    expect(events).toEqual([{ type: "looked", seat: 0 }]);
    expect(state.looked).toEqual([true, true, false, true]);
    expect(state.turn).toBe(0);
    expect(spades.view(state, 0).hand).toEqual(["AS", "KS"]);
    expect(spades.legalActions(state, 0)).toEqual(
      OPEN_BIDS.map((amount) => ({ type: "bid", bid: amount })),
    );
    refused(state, 0, { type: "bid", bid: "blindNil" });
    refused(state, 0, { type: "look" });
  });

  it("shows the cards after a Blind Nil bid", () => {
    const start = { ...behind(), looked: [false, true, false, true] };
    const { state, events } = bid(start, "blindNil");
    expect(events).toEqual([{ type: "bid", seat: 0, bid: "blindNil" }]);
    expect(state.bids).toEqual(["blindNil", null, null, null]);
    expect(state.looked).toEqual([true, true, false, true]);
    expect(state.turn).toBe(1);
    expect(spades.view(state, 0).hand).toEqual(["AS", "KS"]);
  });

  it("lets both partners bid Blind Nil", () => {
    const start = { ...behind(), looked: [false, true, false, true] };
    const { state } = bid(start, "blindNil", 4, "blindNil", 5);
    expect(state.bids).toEqual(["blindNil", 4, "blindNil", 5]);
    expect(state.phase).toBe("play");
  });
});

describe("Spades: playing a trick", () => {
  const hands: Card[][] = [
    ["KH", "2C"],
    ["AH", "3C"],
    ["5D", "2S"],
    ["9H", "AD"],
  ];

  it("makes a seat follow suit if it can", () => {
    const { state } = play(playState({ hands }), "KH");
    expect(cardsOf(state, 1)).toEqual(["AH"]);
    refused(state, 1, { type: "playCard", card: "3C" });
    expect(cardsOf(play(state, "AH").state, 2)).toEqual(["5D", "2S"]);
  });

  it("gives the trick to the highest card of the suit led", () => {
    const { state, events } = play(
      playState({ hands }),
      "KH",
      "AH",
      "5D",
      "9H",
    );
    expect(eventOf(events, "trickWon")).toEqual({
      type: "trickWon",
      seat: 1,
      team: 1,
      plays: [
        { seat: 0, card: "KH" },
        { seat: 1, card: "AH" },
        { seat: 2, card: "5D" },
        { seat: 3, card: "9H" },
      ],
      tricksWon: [0, 1, 0, 0],
    });
    expect(state.tricksWon).toEqual([0, 1, 0, 0]);
    expect(state.completedTricks).toHaveLength(1);
    expect(state.trick).toEqual([]);
    // The winner leads the next trick.
    expect(state.turn).toBe(1);
  });

  it("makes spades trump: the lowest spade beats any other suit", () => {
    const { state } = play(playState({ hands }), "KH", "AH", "2S", "9H");
    expect(state.tricksWon).toEqual([0, 0, 1, 0]);
    expect(state.turn).toBe(2);
  });

  it("refuses a card not in hand, a bid and broken data", () => {
    const state = playState({ hands });
    refused(state, 1, { type: "playCard", card: "AH" });
    refused(state, 0, { type: "playCard", card: "AH" });
    refused(state, 0, { type: "bid", bid: 3 });
    refused(state, 0, { type: "look" });
    refused(state, 0, { type: "playCard" });
    refused(state, 0, "KH");
  });

  it("does not change the state it is given", () => {
    const state = playState({ hands });
    const copy = JSON.parse(JSON.stringify(state));
    play(state, "KH", "AH", "2S", "9H");
    expect(state).toEqual(copy);
  });
});

describe("Spades: when spades may be led", () => {
  const hands: Card[][] = [
    ["KH", "QS", "2C"],
    ["AH", "3C", "4C"],
    ["5D", "2S", "6D"],
    ["9H", "AD", "7D"],
  ];

  it("does not let a seat lead a spade before a spade is played", () => {
    const state = playState({ hands });
    expect(state.spadesBroken).toBe(false);
    expect(cardsOf(state, 0)).toEqual(["KH", "2C"]);
    refused(state, 0, { type: "playCard", card: "QS" });
  });

  it("breaks spades when a seat plays a spade on another suit", () => {
    const { state, events } = play(playState({ hands }), "KH", "AH", "2S");
    expect(events.at(-1)).toEqual({ type: "spadesBroken", seat: 2 });
    expect(state.spadesBroken).toBe(true);
    expect(spades.view(state, 3).spadesBroken).toBe(true);
  });

  it("lets a seat lead a spade once spades are broken", () => {
    // Seat 2 wins the first trick with a spade and holds one more.
    const twoSpades = [hands[0]!, hands[1]!, ["5D", "2S", "6S"], hands[3]!];
    const start = playState({ hands: twoSpades as Card[][] });
    const { state } = play(start, "KH", "AH", "2S", "9H");
    expect(state.turn).toBe(2);
    expect(cardsOf(state, 2)).toEqual(["5D", "6S"]);
  });

  it("lets a seat with only spades lead one, and that breaks spades", () => {
    const onlySpades: Card[][] = [["QS", "3S"], ["AH"], ["5D"], ["9H"]];
    const state = playState({ hands: onlySpades });
    expect(cardsOf(state, 0)).toEqual(["QS", "3S"]);
    const { events } = play(state, "3S");
    expect(events).toEqual([
      { type: "cardPlayed", seat: 0, card: "3S" },
      { type: "spadesBroken", seat: 0 },
    ]);
  });

  it("starts every hand with spades not broken", () => {
    const { state } = finishHand([3, 3, 3, 3], [4, 3, 3, 3], {
      spadesBroken: true,
    });
    expect(state.handNumber).toBe(2);
    expect(state.spadesBroken).toBe(false);
  });
});

describe("Spades: end of a hand", () => {
  it("scores a made bid: 10 for each trick bid, 1 for each bag", () => {
    // Team 0 bid 3 + 2 and won 4 + 3. Team 1 bid 3 + 3 and won 3 + 3.
    const { state, events } = finishHand([3, 3, 2, 3], [4, 3, 3, 3]);
    expect(eventOf(events, "handEnded")).toEqual({
      type: "handEnded",
      handNumber: 1,
      dealer: 3,
      bids: [3, 3, 2, 3],
      tricksWon: [4, 3, 3, 3],
      bagsTaken: [2, 0],
      bagPenalty: [0, 0],
      points: [52, 60],
      bags: [2, 0],
      score: [52, 60],
    });
    expect(state.score).toEqual([52, 60]);
    expect(state.bags).toEqual([2, 0]);
  });

  it("takes 10 for each trick bid when a team wins too few tricks", () => {
    const { state } = finishHand([4, 3, 4, 3], [4, 3, 3, 3]);
    expect(state.score).toEqual([-80, 60]);
    expect(state.bags).toEqual([0, 0]);
  });

  it("takes 100 points when a team gets its 10th bag", () => {
    const { state } = finishHand([3, 3, 2, 3], [4, 3, 3, 3], {
      score: [208, 100],
      bags: [8, 3],
    });
    // 52 for the hand, minus 100 for the bags. Then the count starts again.
    expect(state.score).toEqual([160, 160]);
    expect(state.bags).toEqual([0, 3]);
    expect(state.history.at(-1)).toMatchObject({
      bagsTaken: [2, 0],
      bagPenalty: [100, 0],
      points: [-48, 60],
    });
  });

  it("scores a Nil that won no trick, and one that won a trick", () => {
    const made = finishHand(["nil", 4, 5, "nil"], [0, 6, 5, 2], {}, 2);
    // Team 0: 100 for the Nil and 50. Team 1: -100, 40 and 4 bags.
    expect(made.state.score).toEqual([150, -56]);
    expect(made.state.bags).toEqual([0, 4]);
  });

  it("scores a Blind Nil at 200", () => {
    // Team 0: 200 for the Blind Nil, 50 and a bag. Team 1 fails a bid of 10.
    const bids = ["blindNil" as const, 5, 5, 5];
    const { state } = finishHand(bids, [0, 5, 6, 2], { score: [0, 100] }, 2);
    expect(state.score).toEqual([251, 0]);
    const lost = finishHand(bids, [1, 5, 5, 2], { score: [0, 100] }, 2);
    expect(lost.state.score).toEqual([-149, 0]);
  });

  it("adds a line to the score sheet for every hand", () => {
    const first = finishHand([3, 3, 2, 3], [4, 3, 3, 3]).state;
    expect(first.history).toEqual([
      {
        handNumber: 1,
        dealer: 3,
        bids: [3, 3, 2, 3],
        tricksWon: [4, 3, 3, 3],
        bagsTaken: [2, 0],
        bagPenalty: [0, 0],
        points: [52, 60],
        bags: [2, 0],
        score: [52, 60],
      },
    ]);
    expect(spades.view(first, 1).history).toEqual(first.history);
  });

  it("deals the next hand and passes the deal to the next seat", () => {
    const { state, events } = finishHand([3, 3, 2, 3], [4, 3, 3, 3]);
    expect(eventOf(events, "handStarted")).toEqual({
      type: "handStarted",
      handNumber: 2,
      dealer: 0,
    });
    expect(eventOf(events, "dealt")).toEqual({
      type: "dealt",
      firstSeat: 1,
      count: 13,
    });
    expect(state).toMatchObject({
      phase: "bidding",
      handNumber: 2,
      dealer: 0,
      turn: 1,
      looked: [true, true, true, true],
      bids: [null, null, null, null],
      completedTricks: [],
      tricksWon: [0, 0, 0, 0],
    });
    expect(state.hands.map((hand) => hand.length)).toEqual([13, 13, 13, 13]);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
  });
});

describe("Spades: end of the match", () => {
  const made = (overrides: Partial<SpadesState>) =>
    finishHand([3, 3, 2, 3], [4, 3, 3, 3], overrides);

  it("goes on below 500", () => {
    const { state } = made({ score: [447, 300] });
    expect(state.score).toEqual([499, 360]);
    expect(state.phase).toBe("bidding");
    expect(spades.result(state)).toBeNull();
  });

  it("ends when a team reaches 500", () => {
    const { state, events } = made({ score: [448, 300] });
    expect(events.at(-1)).toEqual({
      type: "matchEnded",
      winner: 0,
      score: [500, 360],
    });
    expect(events.some((event) => event.type === "handStarted")).toBe(false);
    expect(state.phase).toBe("finished");
    expect(spades.result(state)).toEqual({ winner: 0, score: [500, 360] });
    expect(spades.view(state, "spectator").result).toEqual(
      spades.result(state),
    );
  });

  it("gives the win to the higher score when both teams pass 500", () => {
    const { state } = made({ score: [450, 460] });
    expect(spades.result(state)).toEqual({ winner: 1, score: [502, 520] });
  });

  it("goes on when both teams pass 500 with the same score", () => {
    const { state } = made({ score: [458, 450] });
    expect(state.score).toEqual([510, 510]);
    expect(state.phase).toBe("bidding");
    expect(state.handNumber).toBe(2);
  });

  it("ends when a team falls to -200", () => {
    // Team 0 fails a bid of 8.
    const { state } = finishHand([4, 3, 4, 3], [4, 3, 3, 3], {
      score: [-120, 10],
    });
    expect(spades.result(state)).toEqual({ winner: 1, score: [-200, 70] });
  });

  it("allows no more actions after the match", () => {
    const { state } = made({ score: [448, 300] });
    expect(spades.seatsToAct(state)).toEqual([]);
    for (const seat of [0, 1, 2, 3]) {
      expect(spades.legalActions(state, seat)).toEqual([]);
      refused(state, seat, { type: "bid", bid: 3 });
      refused(state, seat, { type: "playCard", card: "2D" });
      expect(() => spades.defaultAction(state, seat)).toThrow(
        IllegalActionError,
      );
    }
  });
});

describe("Spades: views", () => {
  const state = playState({
    hands: [["KH", "2C"], ["AH"], ["5D", "2S"], ["9H", "AD"]],
    bids: [3, "nil", 4, 2],
    trick: [{ seat: 0, card: "3H" }],
    turn: 1,
    tricksWon: [1, 0, 2, 1],
    score: [120, -40],
    bags: [4, 0],
  });

  it("shows a seat its own cards and only the size of the other hands", () => {
    const view = spades.view(state, 2);
    expect(view.viewer).toBe(2);
    expect(view.hand).toEqual(["5D", "2S"]);
    expect(view.cardCounts).toEqual([2, 1, 2, 2]);
    expect(view.trick).toEqual([{ seat: 0, card: "3H" }]);
    expect(view.legalActions).toEqual([]);
    expect(spades.view(state, 1).legalActions).toEqual([
      { type: "playCard", card: "AH" },
    ]);
  });

  it("shows the bids, the tricks, the score and the bags", () => {
    expect(spades.view(state, 3)).toMatchObject({
      phase: "play",
      dealer: 3,
      turn: 1,
      bids: [3, "nil", 4, 2],
      tricksWon: [1, 0, 2, 1],
      score: [120, -40],
      bags: [4, 0],
      result: null,
    });
  });

  it("shows the bids so far while the bidding goes on", () => {
    const bidding = bid(biddingState(), 4, "nil").state;
    expect(spades.view(bidding, 3).bids).toEqual([4, "nil", null, null]);
  });

  it("shows a spectator no hand at all", () => {
    const view = spades.view(state, "spectator");
    expect(view.hand).toEqual([]);
    expect(view.legalActions).toEqual([]);
    expect(view.cardCounts).toEqual([2, 1, 2, 2]);
  });

  it("refuses a viewer that is not a seat", () => {
    for (const viewer of [4, -1, 0.5, "0", "watcher"]) {
      expect(() => spades.view(state, viewer as Viewer)).toThrow(
        "no such seat",
      );
    }
  });
});

describe("Spades: default action for a seat that ran out of time", () => {
  it("looks at the cards when they are face down", () => {
    const state = biddingState({
      score: [0, 100],
      looked: [false, true, false, true],
    });
    expect(spades.defaultAction(state, 0)).toEqual({ type: "look" });
    expect(() => spades.defaultAction(state, 2)).toThrow(IllegalActionError);
  });

  it("bids the tricks the hand should win", () => {
    // Ace and king of spades, an ace, and a king with a small card: 3.5.
    const hand: Card[] = ["AS", "KS", "2S", "AH", "KD", "3D", "9C", "4C"];
    const state = biddingState({ hands: [hand, [], [], []] });
    expect(spades.defaultAction(state, 0)).toEqual({ type: "bid", bid: 3 });
  });

  it("bids 1 with a hand that should win nothing, and never Nil", () => {
    const hand: Card[] = ["2S", "3H", "4D", "5C"];
    const state = biddingState({ hands: [hand, [], [], []] });
    expect(spades.defaultAction(state, 0)).toEqual({ type: "bid", bid: 1 });
  });

  it("plays the lowest legal card and keeps spades for last", () => {
    const hands: Card[][] = [["2S", "KH", "7D"], ["9H", "4H", "AC"], [], []];
    const lead = playState({ hands });
    expect(spades.defaultAction(lead, 0)).toEqual({
      type: "playCard",
      card: "7D",
    });
    const follow = play(lead, "KH").state;
    expect(spades.defaultAction(follow, 1)).toEqual({
      type: "playCard",
      card: "4H",
    });
  });
});
