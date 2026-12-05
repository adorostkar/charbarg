import { describe, expect, it } from "vitest";
import {
  IllegalActionError,
  shelem,
  SHELEM_BIDS,
  standardDeck,
  type Card,
  type Seat,
  type ShelemAction,
  type ShelemEvent,
  type ShelemState,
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

function newMatch(seed = "seed", options = {}) {
  return shelem.create({ seatCount: 4, options, seed });
}

function eventOf<T extends ShelemEvent["type"]>(
  events: ShelemEvent[],
  type: T,
) {
  const found = events.find((event) => event.type === type);
  expect(found, `event ${type}`).toBeDefined();
  return found as Extract<ShelemEvent, { type: T }>;
}

function refused(state: ShelemState, seat: Seat, action: unknown) {
  expect(() => shelem.apply(state, seat, action as ShelemAction)).toThrow(
    IllegalActionError,
  );
}

const bidsOf = (state: ShelemState, seat: Seat) =>
  shelem
    .legalActions(state, seat)
    .flatMap((action) => (action.type === "bid" ? [action.bid] : []));

const canPass = (state: ShelemState, seat: Seat) =>
  shelem.legalActions(state, seat).some((action) => action.type === "pass");

describe("Shelem: start of the match", () => {
  it("needs 4 seats", () => {
    expect(() =>
      shelem.create({ seatCount: 3, options: {}, seed: "s" }),
    ).toThrow("4 seats");
  });

  it("fills in the table options and refuses bad ones", () => {
    expect(newMatch().state.options).toEqual({
      strictMode: false,
      triplePenalty: true,
    });
    const { state } = newMatch("seed", { strictMode: true });
    expect(state.options).toEqual({ strictMode: true, triplePenalty: true });
    expect(shelem.view(state, "spectator").options).toEqual(state.options);
    expect(() => newMatch("seed", { triplePenalty: 1 })).toThrow();
  });

  it("deals 12 cards to every seat and 4 to the widow", () => {
    const { state, events } = newMatch();
    expect(state.hands.map((hand) => hand.length)).toEqual([12, 12, 12, 12]);
    expect(state.widow).toHaveLength(4);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
    expect(events).toEqual([
      { type: "handStarted", handNumber: 1, dealer: state.dealer },
      { type: "dealt", firstSeat: (state.dealer + 1) % 4, count: 12, widow: 4 },
    ]);
  });

  it("chooses the first dealer at random", () => {
    const dealers = new Set<Seat>();
    for (let i = 0; i < 40; i++) dealers.add(newMatch(`s-${i}`).state.dealer);
    expect(dealers.size).toBe(4);
  });

  it("lets the seat after the dealer make the first call", () => {
    const { state } = newMatch();
    const first = (state.dealer + 1) % 4;
    expect(state.phase).toBe("bidding");
    expect(shelem.seatsToAct(state)).toEqual([first]);
    expect(shelem.legalActions(state, state.dealer)).toEqual([]);
  });
});

describe("Shelem: bidding", () => {
  it("has bids from 90 to 165 in steps of 5, then the two special bids", () => {
    expect(SHELEM_BIDS).toEqual([
      90,
      95,
      100,
      105,
      110,
      115,
      120,
      125,
      130,
      135,
      140,
      145,
      150,
      155,
      160,
      165,
      "shelem",
      "blindShelem",
    ]);
  });

  it("lets the first seat make any bid, or pass", () => {
    const state = biddingState();
    expect(bidsOf(state, 0)).toEqual(SHELEM_BIDS);
    expect(canPass(state, 0)).toBe(true);
  });

  it("asks for a bid higher than the last one", () => {
    const { state, events } = bid(biddingState(), 120);
    expect(events).toEqual([{ type: "bid", seat: 0, bid: 120 }]);
    expect(state.turn).toBe(1);
    expect(bidsOf(state, 1)).toEqual([
      ...[125, 130, 135, 140, 145, 150, 155, 160, 165],
      "shelem",
      "blindShelem",
    ]);
    refused(state, 1, { type: "bid", bid: 120 });
    refused(state, 1, { type: "bid", bid: 90 });
  });

  it("refuses a bid that is not on the list", () => {
    const state = biddingState();
    for (const amount of [85, 0, -90, 92, 170, 330, "90", null, "pass"]) {
      refused(state, 0, { type: "bid", bid: amount });
    }
    refused(state, 0, { type: "bid" });
    refused(state, 0, { type: "pas" });
    refused(state, 0, "pass");
    refused(state, 0, null);
  });

  it("refuses a call from a seat that is not in turn", () => {
    const state = biddingState();
    refused(state, 1, { type: "bid", bid: 90 });
    refused(state, 3, { type: "pass" });
  });

  it("keeps a seat that passed out of the bidding", () => {
    // Seat 1 passes. The second round skips it.
    const { state, events } = bid(biddingState(), 90, "pass", 95, 100, 105);
    expect(events[1]).toEqual({ type: "passed", seat: 1 });
    expect(state.turn).toBe(2);
    expect(state.bidding).toEqual([
      { seat: 0, bid: 90 },
      { seat: 1, bid: "pass" },
      { seat: 2, bid: 95 },
      { seat: 3, bid: 100 },
      { seat: 0, bid: 105 },
    ]);
    const later = bid(state, 110, "pass").state;
    expect(later.turn).toBe(0);
    expect(shelem.legalActions(later, 1)).toEqual([]);
  });

  it("makes the last bidder left the declarer", () => {
    const start = biddingState();
    const { state, events } = bid(start, 90, 95, "pass", "pass", "pass");
    expect(eventOf(events, "biddingEnded")).toEqual({
      type: "biddingEnded",
      declarer: 1,
      bid: 95,
    });
    expect(state.declarer).toBe(1);
    expect(state.bid).toBe(95);
    expect(state.turn).toBe(1);
  });

  it("ends the bidding when three seats pass after one bid", () => {
    const { state } = bid(biddingState(), "pass", "pass", 90, "pass");
    expect(state.declarer).toBe(2);
    expect(state.bid).toBe(90);
  });

  it("puts Shelem above 165 and Blind Shelem above Shelem", () => {
    const at165 = bid(biddingState(), 165).state;
    expect(bidsOf(at165, 1)).toEqual(["shelem", "blindShelem"]);
    const atShelem = bid(at165, "shelem").state;
    expect(bidsOf(atShelem, 2)).toEqual(["blindShelem"]);
    expect(canPass(atShelem, 2)).toBe(true);
    refused(atShelem, 2, { type: "bid", bid: "shelem" });
    refused(atShelem, 2, { type: "bid", bid: 165 });
  });

  it("allows Shelem and Blind Shelem at any point of the bidding", () => {
    const first = bid(biddingState(), "shelem", "pass", "pass", "pass").state;
    expect(first.declarer).toBe(0);
    expect(first.bid).toBe("shelem");
    const late = bid(biddingState(), 90, "pass", 95, "blindShelem").state;
    expect(late.declarer).toBe(3);
    expect(late.bid).toBe("blindShelem");
  });

  it("ends the bidding at once on Blind Shelem: no bid is higher", () => {
    const { state, events } = bid(biddingState(), 100, "blindShelem");
    expect(events.at(-1)).toEqual({
      type: "biddingEnded",
      declarer: 1,
      bid: "blindShelem",
    });
    expect(state.phase).toBe("play");
  });

  it("asks the dealer last, when one of the three others has bid", () => {
    // Seat 3 deals. Seats 0 and 1 pass, seat 2 bids.
    const { state } = bid(biddingState(), "pass", "pass", 90);
    expect(state.phase).toBe("bidding");
    expect(state.turn).toBe(3);
    expect(state.dealer).toBe(3);
    expect(canPass(state, 3)).toBe(true);
    expect(bidsOf(state, 3)).toEqual(SHELEM_BIDS.slice(1));

    expect(bid(state, "pass").state.declarer).toBe(2);
    const higher = bid(state, 110, "pass").state;
    expect(higher.declarer).toBe(3);
    expect(higher.bid).toBe(110);
    expect(higher.redeals).toBe(0);
  });
});

/** The cards of a deal, in the order of the seats, then the widow. */
const dealOf = (state: ShelemState) =>
  [...state.hands.flat(), ...state.widow].join();

describe("Shelem: the three seats after the dealer pass", () => {
  const threePasses = (start: ShelemState) =>
    bid(start, "pass", "pass", "pass");

  it("does not deal again after two passes: the third seat may still bid", () => {
    const { state, events } = bid(biddingState(), "pass", "pass");
    expect(events.some((event) => event.type === "allPassed")).toBe(false);
    expect(state.turn).toBe(2);
    expect(bidsOf(state, 2)).toEqual(SHELEM_BIDS);
    expect(canPass(state, 2)).toBe(true);
  });

  it("deals the cards again at once: the dealer is not asked", () => {
    const before = newMatch().state;
    const dealer = before.dealer;
    const first = (dealer + 1) % 4;
    const { state, events } = threePasses(before);

    // The third pass comes from the seat before the dealer.
    expect(events.slice(-3)).toEqual([
      { type: "passed", seat: (dealer + 3) % 4 },
      { type: "allPassed", handNumber: 1, dealer, redeals: 1 },
      { type: "dealt", firstSeat: first, count: 12, widow: 4 },
    ]);
    expect(events.filter((event) => event.type === "passed")).toHaveLength(3);
    expect(events.some((event) => event.type === "handStarted")).toBe(false);
    expect(state).toMatchObject({
      phase: "bidding",
      handNumber: 1,
      dealer,
      redeals: 1,
      turn: first,
      bidding: [],
      declarer: null,
      bid: null,
      trump: null,
      score: [0, 0],
      history: [],
    });
    expect(state.hands.map((hand) => hand.length)).toEqual([12, 12, 12, 12]);
    expect(state.widow).toHaveLength(4);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
    expect(dealOf(state)).not.toBe(dealOf(before));
    expect(state.rng).not.toEqual(before.rng);
  });

  it("never asks the dealer to call when nobody has bid", () => {
    const after = bid(biddingState(), "pass", "pass").state;
    expect(shelem.legalActions(after, 3)).toEqual([]);
    refused(after, 3, { type: "pass" });
    refused(after, 3, { type: "bid", bid: 90 });
    // After the third pass the first seat is in turn again, not the dealer.
    const { state } = bid(after, "pass");
    expect(state.turn).toBe(0);
    expect(shelem.legalActions(state, 3)).toEqual([]);
  });

  it("changes no score and adds no line to the score sheet", () => {
    const sheet = finishHand([125, 40], { bid: 105, dealer: 2 }).state;
    expect(sheet.history).toHaveLength(1);
    const { state } = threePasses(sheet);
    expect(state.score).toEqual([125, 40]);
    expect(state.history).toEqual(sheet.history);
    expect(state.handNumber).toBe(2);
    expect(state.dealer).toBe(3);
  });

  it("starts the bidding anew: a seat that passed may bid again", () => {
    const { state } = threePasses(biddingState());
    expect(bidsOf(state, 0)).toEqual(SHELEM_BIDS);
    expect(canPass(state, 0)).toBe(true);
    const done = bid(state, 95, "pass", "pass", "pass").state;
    expect(done.declarer).toBe(0);
    expect(done.bid).toBe(95);
  });

  it("deals again every time the three pass, and counts the redeals", () => {
    let state = newMatch().state;
    const deals = new Set([dealOf(state)]);
    for (let redeals = 1; redeals <= 5; redeals++) {
      const step = threePasses(state);
      state = step.state;
      expect(state.redeals).toBe(redeals);
      expect(step.events.at(-2)).toMatchObject({ type: "allPassed", redeals });
      for (const viewer of [0, 1, 2, 3, "spectator"] as Viewer[]) {
        expect(shelem.view(state, viewer).redeals).toBe(redeals);
      }
      deals.add(dealOf(state));
    }
    expect(deals.size).toBe(6);
    expect(state.handNumber).toBe(1);
  });

  it("gives the same new deal for the same seed and the same calls", () => {
    const again = () =>
      threePasses(threePasses(newMatch("repeat").state).state);
    expect(again().state).toEqual(again().state);
    expect(again().events).toEqual(again().events);
  });

  it("does not deal again when one seat bid", () => {
    // Seats 0, 2 and 3 pass. Seat 1 bid, so it is the declarer.
    const { state, events } = bid(biddingState(), "pass", 90, "pass", "pass");
    expect(events.some((event) => event.type === "allPassed")).toBe(false);
    expect(state.declarer).toBe(1);
    expect(state.redeals).toBe(0);
    expect(state.hands[0]).toEqual(["AS", "KS"]);
  });

  it("writes the redeals on the line of the hand, and starts from 0", () => {
    const { state, events } = finishHand([125, 40], { bid: 105, redeals: 2 });
    expect(state.history.at(-1)).toMatchObject({ handNumber: 1, redeals: 2 });
    expect(eventOf(events, "handEnded").redeals).toBe(2);
    expect(state.handNumber).toBe(2);
    expect(state.redeals).toBe(0);
  });

  it("reads a match that was stored before this rule", () => {
    const old = biddingState();
    delete (old as Partial<ShelemState>).redeals;
    expect(shelem.view(old, 0).redeals).toBe(0);
    expect(threePasses(old).state.redeals).toBe(1);
  });

  it("goes on with a match stored when the dealer was asked with no bid", () => {
    // Under the rule before, the dealer made the fourth call.
    const old = biddingState({
      turn: 3,
      bidding: [0, 1, 2].map((seat) => ({ seat, bid: "pass" as const })),
    });
    const passed = bid(old, "pass");
    expect(passed.events.map((event) => event.type)).toEqual([
      "passed",
      "allPassed",
      "dealt",
    ]);
    expect(passed.state.redeals).toBe(1);
    expect(bid(old, 100).state).toMatchObject({ declarer: 3, bid: 100 });
  });
});

describe("Shelem: the widow", () => {
  const afterBidding = () => bid(biddingState(), 100, "pass", "pass", "pass");

  it("gives the widow to the declarer, who then holds 4 cards more", () => {
    const { state, events } = afterBidding();
    expect(events.at(-1)).toEqual({ type: "widowTaken", seat: 0, count: 4 });
    expect(state.phase).toBe("discard");
    expect(state.turn).toBe(0);
    expect(state.widow).toEqual([]);
    // The widow cards are the last cards of the hand.
    expect(state.hands[0]).toEqual(["AS", "KS", "2S", "3H", "4D", "5C"]);
    expect(shelem.view(state, 0).hand).toEqual(state.hands[0]);
    expect(shelem.view(state, 0).widowCount).toBe(0);
  });

  it("asks the declarer to put 4 cards of the hand down", () => {
    const { state } = afterBidding();
    expect(shelem.legalActions(state, 0)).toEqual([
      { type: "discard", count: 4, from: state.hands[0] },
    ]);
    expect(shelem.legalActions(state, 1)).toEqual([]);
  });

  it("puts the cards down and lets the declarer lead", () => {
    const before = afterBidding().state;
    const cards: Card[] = ["3H", "AS", "5C", "4D"];
    const { state, events } = shelem.apply(before, 0, {
      type: "discard",
      cards,
    });
    expect(events).toEqual([{ type: "discarded", seat: 0, count: 4 }]);
    expect(state.discard).toEqual(cards);
    expect(state.hands[0]).toEqual(["KS", "2S"]);
    expect(state.phase).toBe("play");
    expect(state.turn).toBe(0);
    expect(state.trump).toBeNull();
    expect(allCards(state).sort()).toEqual(allCards(before).sort());
  });

  it("refuses a wrong set of cards", () => {
    const { state } = afterBidding();
    const discard = (cards: unknown) => ({ type: "discard", cards });
    refused(state, 0, discard(["AS", "KS", "2S"]));
    refused(state, 0, discard(["AS", "KS", "2S", "3H", "4D"]));
    refused(state, 0, discard(["AS", "AS", "KS", "2S"]));
    // The ace of hearts is in the hand of seat 1.
    refused(state, 0, discard(["AH", "KS", "2S", "3H"]));
    refused(state, 0, discard("ASKS2S3H"));
    refused(state, 0, discard(null));
    refused(state, 0, { type: "discard", count: 4, from: state.hands[0] });
    refused(state, 0, { type: "playCard", card: "AS" });
    refused(state, 1, discard(["AH", "KH"]));
  });

  it("shows the cards put down to the declarer only", () => {
    const before = afterBidding().state;
    const cards: Card[] = ["3H", "AS", "5C", "4D"];
    const { state } = shelem.apply(before, 0, { type: "discard", cards });
    expect(shelem.view(state, 0).discard).toEqual(cards);
    for (const viewer of [1, 2, 3, "spectator"] as Viewer[]) {
      const view = shelem.view(state, viewer);
      expect(view.discard).toEqual([]);
      expect(view.discardCount).toBe(4);
      expect(view.cardCounts).toEqual([2, 2, 2, 2]);
    }
  });

  it("leaves the widow face down in a Blind Shelem", () => {
    const { state, events } = bid(biddingState(), "blindShelem");
    expect(events.some((event) => event.type === "widowTaken")).toBe(false);
    expect(state.phase).toBe("play");
    expect(state.turn).toBe(0);
    expect(state.widow).toEqual(["2S", "3H", "4D", "5C"]);
    expect(state.hands[0]).toEqual(["AS", "KS"]);
    expect(shelem.view(state, 0).widowCount).toBe(4);
    expect(shelem.legalActions(state, 0)).toEqual([
      { type: "playCard", card: "AS" },
      { type: "playCard", card: "KS" },
    ]);
  });
});

describe("Shelem: playing a trick", () => {
  const hands: Card[][] = [
    ["KH", "2C"],
    ["AH", "3C"],
    ["5D", "2S"],
    ["TH", "AD"],
  ];

  it("makes the suit of the declarer's first card trump", () => {
    const start = playState({ hands, trump: null });
    const { state, events } = play(start, "KH");
    expect(events).toEqual([
      { type: "cardPlayed", seat: 0, card: "KH" },
      { type: "trumpChosen", seat: 0, suit: "H" },
    ]);
    expect(state.trump).toBe("H");
    // The next cards do not change trump.
    const later = play(state, "AH", "2S");
    expect(later.state.trump).toBe("H");
    expect(later.events.some((e) => e.type === "trumpChosen")).toBe(false);
  });

  it("makes a seat follow suit if it can", () => {
    const { state } = play(playState({ hands }), "KH");
    expect(shelem.legalActions(state, 1)).toEqual([
      { type: "playCard", card: "AH" },
    ]);
    refused(state, 1, { type: "playCard", card: "3C" });
    const next = play(state, "AH").state;
    expect(shelem.legalActions(next, 2)).toEqual([
      { type: "playCard", card: "5D" },
      { type: "playCard", card: "2S" },
    ]);
  });

  it("gives the trick to the highest card of the suit led", () => {
    const { state, events } = play(
      playState({ hands }),
      "KH",
      "AH",
      "5D",
      "TH",
    );
    // An ace, a five and a ten are 25. The trick adds 5.
    expect(eventOf(events, "trickWon")).toEqual({
      type: "trickWon",
      seat: 1,
      team: 1,
      plays: [
        { seat: 0, card: "KH" },
        { seat: 1, card: "AH" },
        { seat: 2, card: "5D" },
        { seat: 3, card: "TH" },
      ],
      points: 30,
      tricksWon: [0, 1],
      trickPoints: [0, 30],
    });
    expect(state.completedTricks).toEqual([
      { plays: eventOf(events, "trickWon").plays, winner: 1, points: 30 },
    ]);
    expect(state.trick).toEqual([]);
    // The winner leads the next trick.
    expect(state.turn).toBe(1);
  });

  it("gives the trick to the highest trump if a trump is played", () => {
    const { state } = play(playState({ hands }), "KH", "AH", "2S", "TH");
    expect(state.tricksWon).toEqual([1, 0]);
    expect(state.trickPoints).toEqual([25, 0]);
    expect(state.turn).toBe(2);
  });

  it("gives 5 points for a trick with no point cards", () => {
    const plain: Card[][] = [["KH"], ["QH"], ["JH"], ["9H"]];
    const { state } = play(playState({ hands: plain }), "KH", "QH", "JH", "9H");
    expect(state.trickPoints).toEqual([5, 0]);
  });

  it("refuses a card not in hand, a bid and broken data", () => {
    const state = playState({ hands });
    refused(state, 1, { type: "playCard", card: "AH" });
    refused(state, 0, { type: "playCard", card: "AH" });
    refused(state, 0, { type: "bid", bid: 165 });
    refused(state, 0, { type: "pass" });
    refused(state, 0, { type: "playCard" });
    refused(state, 0, "KH");
  });

  it("does not change the state it is given", () => {
    const state = playState({ hands });
    const copy = JSON.parse(JSON.stringify(state));
    play(state, "KH", "AH", "2S", "TH");
    expect(state).toEqual(copy);
  });
});

describe("Shelem: end of a hand", () => {
  it("plays all 12 tricks, also when the bid is already lost", () => {
    const plain: Card[][] = [
      ["KH", "2D"],
      ["QH", "3D"],
      ["JH", "4D"],
      ["9H", "6D"],
    ];
    const state = playState({
      hands: plain,
      bid: 165,
      trickPoints: [100, 50],
      completedTricks: Array.from({ length: 10 }, () => ({
        plays: [],
        winner: 0,
        points: 5,
      })),
    });
    const after = play(state, "KH", "QH", "JH", "9H");
    expect(after.state.phase).toBe("play");
    expect(after.events.some((e) => e.type === "handEnded")).toBe(false);
  });

  it("counts the cards put down as one more trick for the declarer", () => {
    // Team 1 declares and put an ace, a ten and a five down. Its tricks
    // are worth 80. The cards put down add 25, and 5 as for a trick.
    const { state, events } = finishHand(
      [60, 80],
      { declarer: 1, bid: 90, discard: ["AC", "TC", "5C", "2C"] },
      2,
    );
    expect(eventOf(events, "handEnded")).toEqual({
      type: "handEnded",
      handNumber: 1,
      dealer: 3,
      redeals: 0,
      declarer: 1,
      bid: 90,
      trump: "S",
      made: [60, 105],
      success: true,
      points: [60, 105],
      score: [60, 105],
    });
    expect(state.score).toEqual([60, 105]);
  });

  it("scores the points made for a made bid", () => {
    const { state } = finishHand([125, 40], { bid: 105 });
    expect(state.score).toEqual([125, 40]);
    expect(state.history.at(-1)).toMatchObject({ success: true });
  });

  it("scores the bid for a made bid in strict mode", () => {
    const options = { strictMode: true, triplePenalty: true };
    const { state } = finishHand([125, 40], { bid: 105, options });
    expect(state.score).toEqual([105, 40]);
  });

  it("takes the bid away for a failed bid", () => {
    const { state } = finishHand([115, 50], { bid: 130 });
    expect(state.score).toEqual([-130, 50]);
    expect(state.history.at(-1)).toMatchObject({
      made: [115, 50],
      success: false,
      points: [-130, 50],
    });
  });

  it("doubles the loss when the other team made 85 or more", () => {
    expect(finishHand([81, 84], { bid: 100 }).state.score).toEqual([-100, 84]);
    expect(finishHand([80, 85], { bid: 100 }).state.score).toEqual([-200, 85]);
  });

  it("triples the loss at 125 or more, if the table plays that", () => {
    expect(finishHand([40, 125], { bid: 100 }).state.score).toEqual([
      -300, 125,
    ]);
    const options = { strictMode: false, triplePenalty: false };
    expect(finishHand([40, 125], { bid: 100, options }).state.score).toEqual([
      -200, 125,
    ]);
  });

  it("gives a locked team nothing when it does not declare", () => {
    const { state } = finishHand([110, 55], { bid: 110, score: [500, 1005] });
    expect(state.score).toEqual([610, 1005]);
    expect(state.history.at(-1)).toMatchObject({
      made: [110, 55],
      points: [110, 0],
    });
  });

  it("pays 330 for a Shelem when the other team took no trick", () => {
    const { state } = finishHand([165, 0], { bid: "shelem" });
    expect(state.score).toEqual([330, 0]);
  });

  it("takes 330 for a Shelem that lost one trick", () => {
    // Seat 1 wins the last trick. It has no points but the 5 for the trick.
    const { state } = finishHand([160, 5], { bid: "shelem" }, 1);
    expect(state.score).toEqual([-330, 5]);
  });

  it("gives the widow of a Blind Shelem to the declarer's team", () => {
    const blind = {
      bid: "blindShelem" as const,
      discard: [],
      widow: ["AC", "TC", "5C", "2C"] as Card[],
    };
    const won = finishHand([140, 0], blind);
    expect(won.state.score).toEqual([660, 0]);
    expect(won.state.history.at(-1)).toMatchObject({ made: [165, 0] });

    const lost = finishHand([120, 20], blind, 3);
    expect(lost.state.score).toEqual([-660, 20]);
    expect(lost.state.history.at(-1)).toMatchObject({ made: [145, 20] });
  });

  it("adds a line to the score sheet for every hand", () => {
    const first = finishHand([125, 40], { bid: 105 }).state;
    expect(first.history).toEqual([
      {
        handNumber: 1,
        dealer: 3,
        redeals: 0,
        declarer: 0,
        bid: 105,
        trump: "S",
        made: [125, 40],
        success: true,
        points: [125, 40],
        score: [125, 40],
      },
    ]);
    expect(shelem.view(first, 2).history).toEqual(first.history);
  });

  it("deals the next hand and passes the deal to the next seat", () => {
    const { state, events } = finishHand([125, 40], { dealer: 3 });
    expect(eventOf(events, "handStarted")).toEqual({
      type: "handStarted",
      handNumber: 2,
      dealer: 0,
    });
    expect(eventOf(events, "dealt")).toMatchObject({ firstSeat: 1 });
    expect(state).toMatchObject({
      phase: "bidding",
      handNumber: 2,
      dealer: 0,
      turn: 1,
      bidding: [],
      declarer: null,
      bid: null,
      trump: null,
      discard: [],
      completedTricks: [],
      tricksWon: [0, 0],
      trickPoints: [0, 0],
    });
    expect(state.hands.map((hand) => hand.length)).toEqual([12, 12, 12, 12]);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
  });
});

describe("Shelem: end of the match", () => {
  it("goes on at exactly 1165", () => {
    const { state } = finishHand([125, 40], { score: [1040, 300] });
    expect(state.score).toEqual([1165, 340]);
    expect(state.phase).toBe("bidding");
    expect(shelem.result(state)).toBeNull();
  });

  it("ends when a team has more than 1165", () => {
    const { state, events } = finishHand([125, 40], { score: [1045, 300] });
    expect(events.at(-1)).toEqual({
      type: "matchEnded",
      winner: 0,
      score: [1170, 340],
    });
    expect(events.some((event) => event.type === "handStarted")).toBe(false);
    expect(state.phase).toBe("finished");
    expect(shelem.result(state)).toEqual({ winner: 0, score: [1170, 340] });
    expect(shelem.view(state, "spectator").result).toEqual(
      shelem.result(state),
    );
  });

  it("ends when one team leads by 1165, also far below the goal", () => {
    // Team 0 fails a bid of 130 and loses double.
    const { state } = finishHand([70, 95], { bid: 130, score: [-400, 420] });
    expect(state.score).toEqual([-660, 515]);
    expect(shelem.result(state)).toEqual({ winner: 1, score: [-660, 515] });
  });

  it("goes on while the scores are equal, also above 1165", () => {
    // Team 1 is above 1000 and does not declare, so it scores nothing.
    const { state } = finishHand([100, 65], { score: [1100, 1200] });
    expect(state.score).toEqual([1200, 1200]);
    expect(state.phase).toBe("bidding");
    expect(state.handNumber).toBe(2);
    expect(shelem.result(state)).toBeNull();
  });

  it("gives the win to the higher score when both are above 1165", () => {
    const { state } = finishHand([40, 125], {
      declarer: 1,
      score: [1200, 1200],
    });
    expect(shelem.result(state)).toEqual({ winner: 1, score: [1200, 1325] });
  });

  it("allows no more actions after the match", () => {
    const { state } = finishHand([125, 40], { score: [1045, 300] });
    expect(shelem.seatsToAct(state)).toEqual([]);
    for (const seat of [0, 1, 2, 3]) {
      expect(shelem.legalActions(state, seat)).toEqual([]);
      refused(state, seat, { type: "pass" });
      refused(state, seat, { type: "playCard", card: "2D" });
      expect(() => shelem.defaultAction(state, seat)).toThrow(
        IllegalActionError,
      );
    }
  });
});

describe("Shelem: views", () => {
  const state = playState({
    hands: [["KH", "2C"], ["AH"], ["5D", "2S"], ["9H", "AD"]],
    trick: [{ seat: 0, card: "3H" }],
    turn: 1,
    score: [200, -100],
  });

  it("shows a seat its own cards and only the size of the other hands", () => {
    const view = shelem.view(state, 2);
    expect(view.viewer).toBe(2);
    expect(view.hand).toEqual(["5D", "2S"]);
    expect(view.cardCounts).toEqual([2, 1, 2, 2]);
    expect(view.trick).toEqual([{ seat: 0, card: "3H" }]);
    expect(view.legalActions).toEqual([]);
    expect(shelem.view(state, 1).legalActions).toEqual([
      { type: "playCard", card: "AH" },
    ]);
  });

  it("shows the bidding, the declarer, the bid, trump and the score", () => {
    expect(shelem.view(state, 3)).toMatchObject({
      phase: "play",
      dealer: 3,
      redeals: 0,
      turn: 1,
      bidding: state.bidding,
      declarer: 0,
      bid: 100,
      trump: "S",
      score: [200, -100],
      result: null,
    });
  });

  it("shows the bidding so far while it goes on", () => {
    const { state: bidding } = bid(biddingState(), 90, "pass", 100);
    const view = shelem.view(bidding, 1);
    expect(view.bidding).toEqual([
      { seat: 0, bid: 90 },
      { seat: 1, bid: "pass" },
      { seat: 2, bid: 100 },
    ]);
    expect(view.declarer).toBeNull();
    expect(view.widowCount).toBe(4);
    expect(view.hand).toEqual(["AH", "KH"]);
  });

  it("shows a spectator no hand at all", () => {
    const view = shelem.view(state, "spectator");
    expect(view.hand).toEqual([]);
    expect(view.discard).toEqual([]);
    expect(view.legalActions).toEqual([]);
    expect(view.cardCounts).toEqual([2, 1, 2, 2]);
  });

  it("refuses a viewer that is not a seat", () => {
    for (const viewer of [4, -1, 0.5, "0", "watcher"]) {
      expect(() => shelem.view(state, viewer as Viewer)).toThrow(
        "no such seat",
      );
    }
  });
});

describe("Shelem: default action for a seat that ran out of time", () => {
  it("passes in the bidding, also when that deals the cards again", () => {
    const state = bid(biddingState(), 90).state;
    expect(shelem.defaultAction(state, 1)).toEqual({ type: "pass" });
    expect(() => shelem.defaultAction(state, 0)).toThrow(IllegalActionError);

    // Seat 3 deals. Seat 2 makes the last call when nobody has bid.
    const last = bid(biddingState(), "pass", "pass").state;
    expect(shelem.defaultAction(last, 2)).toEqual({ type: "pass" });
  });

  it("makes the lowest bid for the seat before the dealer after 3 redeals", () => {
    const pass = (seat: number) => ({ seat, bid: "pass" as const });
    const last = (redeals: number) =>
      biddingState({ turn: 2, bidding: [pass(0), pass(1)], redeals });
    expect(shelem.defaultAction(last(2), 2)).toEqual({ type: "pass" });
    expect(shelem.defaultAction(last(3), 2)).toEqual({ type: "bid", bid: 90 });
    expect(shelem.defaultAction(last(7), 2)).toEqual({ type: "bid", bid: 90 });
    // The two seats before it still pass.
    const first = biddingState({ redeals: 3 });
    expect(shelem.defaultAction(first, 0)).toEqual({ type: "pass" });
    const second = biddingState({ turn: 1, bidding: [pass(0)], redeals: 3 });
    expect(shelem.defaultAction(second, 1)).toEqual({ type: "pass" });
    // The seat before the dealer passes when a seat has bid: no redeal.
    const afterBid = biddingState({
      turn: 2,
      bidding: [{ seat: 0, bid: 90 }, pass(1)],
      redeals: 3,
    });
    expect(shelem.defaultAction(afterBid, 2)).toEqual({ type: "pass" });
    // The dealer passes on the bid of 90.
    const dealer = bid(last(3), 90).state;
    expect(dealer.turn).toBe(3);
    expect(shelem.defaultAction(dealer, 3)).toEqual({ type: "pass" });
  });

  it("ends a hand when no seat does anything but the default action", () => {
    let { state } = newMatch("nobody plays");
    const dealer = state.dealer;
    let steps = 0;
    while (state.history.length === 0) {
      expect(steps++).toBeLessThan(100);
      const seat = state.turn!;
      state = shelem.apply(
        state,
        seat,
        shelem.defaultAction(state, seat),
      ).state;
    }
    // Three passes, three times over. Then two passes, the seat before
    // the dealer bids 90, the dealer passes, and the hand is played.
    expect(state.history[0]).toMatchObject({
      handNumber: 1,
      dealer,
      redeals: 3,
      declarer: (dealer + 3) % 4,
      bid: 90,
    });
    expect(steps).toBe(3 * 3 + 2 + 1 + 1 + 1 + 48);
  });

  it("puts down tens and fives first, then the lowest cards", () => {
    // Spades are the longest suit and are kept, and so is the ace.
    const hand: Card[] = ["5S", "4S", "3S", "2S", "AH", "TH", "9D", "5D", "7C"];
    const state = biddingState({ phase: "discard", hands: [hand, [], [], []] });
    expect(shelem.defaultAction(state, 0)).toEqual({
      type: "discard",
      cards: ["TH", "5D", "7C", "9D"],
    });
  });

  it("leads the top card of the longest suit as the first card", () => {
    const hand: Card[] = ["AH", "9D", "KD", "2D", "7C"];
    const state = playState({ trump: null, hands: [hand, [], [], []] });
    expect(shelem.defaultAction(state, 0)).toEqual({
      type: "playCard",
      card: "KD",
    });
  });

  it("plays the lowest legal card and keeps trumps for last", () => {
    const hands: Card[][] = [["2S", "KH", "7D"], ["9H", "4H", "AC"], [], []];
    const lead = playState({ hands });
    expect(shelem.defaultAction(lead, 0)).toEqual({
      type: "playCard",
      card: "7D",
    });
    const follow = play(lead, "KH").state;
    expect(shelem.defaultAction(follow, 1)).toEqual({
      type: "playCard",
      card: "4H",
    });
  });
});
