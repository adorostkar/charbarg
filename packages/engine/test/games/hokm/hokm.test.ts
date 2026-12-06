import { describe, expect, it } from "vitest";
import {
  drawForHakem,
  hokm,
  IllegalActionError,
  rankOf,
  standardDeck,
  type Card,
  type HokmAction,
  type HokmEvent,
  type HokmState,
  type Seat,
  type Viewer,
} from "../../../src/index.ts";
import { allCards, play, playState } from "./support.ts";

function newMatch(seed = "seed") {
  return hokm.create({ seatCount: 4, options: {}, seed });
}

/**
 * Play one trick of hearts that `winner` takes with the ace. Seat 0 leads.
 * Every seat still holds one more card after the trick.
 */
function playTrickWonBy(winner: Seat, overrides: Partial<HokmState>) {
  const hearts: Card[] = ["KH", "QH", "JH", "TH"];
  hearts[winner] = "AH";
  const spare: Card[] = ["2D", "3D", "4D", "5D"];
  const hands = hearts.map((card, seat) => [card, spare[seat]!]);
  return play(playState({ hands, ...overrides }), ...hearts);
}

function eventOf<T extends HokmEvent["type"]>(events: HokmEvent[], type: T) {
  const found = events.find((event) => event.type === type);
  expect(found, `event ${type}`).toBeDefined();
  return found as Extract<HokmEvent, { type: T }>;
}

describe("Hokm: start of the match", () => {
  it("needs 4 seats", () => {
    expect(() => hokm.create({ seatCount: 3, options: {}, seed: "s" })).toThrow(
      "4 seats",
    );
  });

  it("refuses options it does not know", () => {
    const create = (options: unknown) => () =>
      hokm.create({ seatCount: 4, options: options as never, seed: "s" });
    expect(create({ points: 5 })).toThrow("unknown Hokm option: points");
    expect(create({ trump: undefined })).toThrow("unknown Hokm option: trump");
    expect(create(null)).toThrow("must be an object");
    expect(create("none")).toThrow("must be an object");
  });

  it("makes the seat with the first ace the Hakem", () => {
    const deck: Card[] = ["2C", "KD", "9S", "QH", "7C", "AH", "AS", "3D"];
    const { hakem, draws } = drawForHakem(deck, 2);
    // Seats 2, 3, 0, 1, 2, then seat 3 gets the ace of hearts.
    expect(hakem).toBe(3);
    expect(draws.map((d) => d.seat)).toEqual([2, 3, 0, 1, 2, 3]);
    expect(draws.at(-1)!.card).toBe("AH");
  });

  it("deals face up around the table until the first ace", () => {
    const hakems = new Set<Seat>();
    for (let i = 0; i < 40; i++) {
      const { state, events } = newMatch(`seed-${i}`);
      const { hakem, draws } = eventOf(events, "hakemChosen");
      const aces = draws.filter((d) => rankOf(d.card) === "A");
      expect(aces).toEqual([draws.at(-1)]);
      draws.slice(1).forEach((draw, i) => {
        expect(draw.seat).toBe((draws[i]!.seat + 1) % 4);
      });
      expect(hakem).toBe(draws.at(-1)!.seat);
      expect(state.hakem).toBe(hakem);
      hakems.add(hakem);
    }
    expect(hakems.size).toBe(4);
  });
});

describe("Hokm: deal and trump", () => {
  it("deals 5 cards each, then waits for the Hakem to choose trump", () => {
    const { state, events } = newMatch();
    expect(state.phase).toBe("chooseTrump");
    expect(state.trump).toBeNull();
    expect(state.hands.map((hand) => hand.length)).toEqual([5, 5, 5, 5]);
    expect(state.stock).toHaveLength(32);
    expect(eventOf(events, "dealt")).toMatchObject({
      firstSeat: state.hakem,
      count: 5,
    });
    expect(hokm.seatsToAct(state)).toEqual([state.hakem]);
  });

  it("lets only the Hakem choose, and only a trump suit", () => {
    const { state } = newMatch();
    const hakem = state.hakem;
    const view = hokm.view(state, hakem);
    expect(view.hand).toEqual(state.hands[hakem]);
    expect(view.hand).toHaveLength(5);
    expect(view.legalActions).toEqual(
      ["C", "D", "H", "S"].map((suit) => ({ type: "chooseTrump", suit })),
    );

    const other = (hakem + 1) % 4;
    expect(hokm.legalActions(state, other)).toEqual([]);
    expect(() =>
      hokm.apply(state, other, { type: "chooseTrump", suit: "H" }),
    ).toThrow(IllegalActionError);
    expect(() =>
      hokm.apply(state, hakem, { type: "playCard", card: view.hand[0]! }),
    ).toThrow(IllegalActionError);
  });

  it("deals 4 and 4 more after trump is chosen, then the Hakem leads", () => {
    const { state: before } = newMatch();
    const hakem = before.hakem;
    const { state, events } = hokm.apply(before, hakem, {
      type: "chooseTrump",
      suit: "H",
    });

    expect(events).toEqual([
      { type: "trumpChosen", seat: hakem, suit: "H" },
      { type: "dealt", firstSeat: hakem, count: 4 },
      { type: "dealt", firstSeat: hakem, count: 4 },
    ]);
    expect(state.trump).toBe("H");
    expect(state.phase).toBe("play");
    expect(state.turn).toBe(hakem);
    expect(state.stock).toEqual([]);
    state.hands.forEach((hand, seat) => {
      expect(hand).toHaveLength(13);
      expect(hand.slice(0, 5)).toEqual(before.hands[seat]);
    });
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
  });
});

describe("Hokm: playing a trick", () => {
  const hands: Card[][] = [
    ["KH", "2C"],
    ["AH", "3C"],
    ["5D", "2S"],
    ["9H", "AD"],
  ];

  it("passes the turn to the next seat", () => {
    let state = playState({ hands, turn: 2 });
    const turns = [state.turn];
    for (const card of ["5D", "AD", "2C"] as Card[]) {
      state = play(state, card).state;
      turns.push(state.turn);
    }
    expect(turns).toEqual([2, 3, 0, 1]);
  });

  it("makes a seat follow suit if it can", () => {
    const { state } = play(playState({ hands }), "KH");
    expect(hokm.legalActions(state, 1)).toEqual([
      { type: "playCard", card: "AH" },
    ]);
    expect(() => play(state, "3C")).toThrow(IllegalActionError);
  });

  it("lets a seat play any card if it cannot follow suit", () => {
    const { state } = play(playState({ hands }), "KH", "AH");
    expect(hokm.legalActions(state, 2)).toEqual([
      { type: "playCard", card: "5D" },
      { type: "playCard", card: "2S" },
    ]);
  });

  it("gives the trick to the highest card of the suit led", () => {
    // Seat 2 throws a diamond. No trump is played. The ace of hearts wins.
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
      tricksWon: [0, 1],
    });
    expect(state.tricksWon).toEqual([0, 1]);
    expect(state.trick).toEqual([]);
    expect(state.completedTricks).toHaveLength(1);
  });

  it("gives the trick to the highest trump if a trump is played", () => {
    // Seat 2 has no heart and plays the two of trump. It beats the ace.
    const { state, events } = play(
      playState({ hands }),
      "KH",
      "AH",
      "2S",
      "9H",
    );
    expect(eventOf(events, "trickWon")).toMatchObject({ seat: 2, team: 0 });
    expect(state.tricksWon).toEqual([1, 0]);
  });

  it("lets the winner of a trick lead the next one", () => {
    const { state } = play(playState({ hands }), "KH", "AH", "2S", "9H");
    expect(state.turn).toBe(2);
    expect(hokm.legalActions(state, 2)).toEqual([
      { type: "playCard", card: "5D" },
    ]);
  });

  it("refuses a seat out of turn, a card not in hand and broken data", () => {
    const state = playState({ hands });
    const refused = (seat: Seat, action: unknown) =>
      expect(() => hokm.apply(state, seat, action as HokmAction)).toThrow(
        IllegalActionError,
      );
    refused(1, { type: "playCard", card: "AH" });
    refused(0, { type: "playCard", card: "AH" });
    refused(0, { type: "chooseTrump", suit: "H" });
    refused(0, { type: "playCard" });
    refused(0, "KH");
    refused(0, null);
  });

  it("does not change the state it is given", () => {
    const state = playState({ hands });
    const copy = JSON.parse(JSON.stringify(state));
    play(state, "KH", "AH", "2S", "9H");
    expect(state).toEqual(copy);
  });
});

describe("Hokm: end of a hand", () => {
  it("goes on while no team has 7 tricks", () => {
    const { state, events } = playTrickWonBy(0, { tricksWon: [5, 6] });
    expect(state.tricksWon).toEqual([6, 6]);
    expect(state.phase).toBe("play");
    expect(state.handNumber).toBe(1);
    expect(events.some((event) => event.type === "handEnded")).toBe(false);
  });

  it("ends as soon as a team has 7 tricks and deals the next hand", () => {
    // Every seat still holds a card. The hand ends anyway.
    const { state, events } = playTrickWonBy(0, { tricksWon: [6, 3] });
    expect(eventOf(events, "handEnded")).toMatchObject({
      winner: 0,
      tricksWon: [7, 3],
    });
    expect(eventOf(events, "handStarted")).toMatchObject({ handNumber: 2 });
    expect(state.handNumber).toBe(2);
    expect(state.phase).toBe("chooseTrump");
    expect(state.trump).toBeNull();
    expect(state.tricksWon).toEqual([0, 0]);
    expect(state.completedTricks).toEqual([]);
    expect(state.hands.map((hand) => hand.length)).toEqual([5, 5, 5, 5]);
    expect(allCards(state).sort()).toEqual(standardDeck().sort());
  });

  it("gives 1 point for a win when the losers took a trick", () => {
    const { state, events } = playTrickWonBy(1, { tricksWon: [1, 6] });
    expect(eventOf(events, "handEnded")).toMatchObject({
      winner: 1,
      kot: "none",
      points: 1,
      score: [0, 1],
    });
    expect(state.score).toEqual([0, 1]);
  });

  it("gives 2 points for Kot: the Hakem's team wins 7 to 0", () => {
    const { state, events } = playTrickWonBy(2, {
      hakem: 0,
      tricksWon: [6, 0],
    });
    expect(eventOf(events, "handEnded")).toMatchObject({
      winner: 0,
      kot: "kot",
      points: 2,
    });
    expect(state.score).toEqual([2, 0]);
  });

  it("gives 3 points for Hakem Koti: the other team wins 7 to 0", () => {
    const { state, events } = playTrickWonBy(3, {
      hakem: 0,
      tricksWon: [0, 6],
    });
    expect(eventOf(events, "handEnded")).toMatchObject({
      winner: 1,
      kot: "hakemKot",
      points: 3,
    });
    expect(state.score).toEqual([0, 3]);
  });

  it("keeps a line for every finished hand, in the state and in every view", () => {
    const first = playTrickWonBy(3, { hakem: 0, tricksWon: [0, 6] });
    const firstLine = {
      handNumber: 1,
      hakem: 0,
      trump: "S",
      tricksWon: [0, 7],
      winner: 1,
      kot: "hakemKot",
      points: 3,
      score: [0, 3],
    };
    expect(first.state.history).toEqual([firstLine]);
    expect(eventOf(first.events, "handEnded")).toEqual({
      type: "handEnded",
      ...firstLine,
    });

    const second = playTrickWonBy(0, {
      handNumber: 2,
      hakem: 1,
      trump: "D",
      tricksWon: [6, 5],
      score: [0, 3],
      history: first.state.history,
    });
    const lines = [
      firstLine,
      {
        handNumber: 2,
        hakem: 1,
        trump: "D",
        tricksWon: [7, 5],
        winner: 0,
        kot: "none",
        points: 1,
        score: [1, 3],
      },
    ];
    expect(second.state.history).toEqual(lines);
    for (const viewer of [0, 1, 2, 3, "spectator"] as Viewer[]) {
      expect(hokm.view(second.state, viewer).history).toEqual(lines);
    }
  });

  it("keeps the Hakem when the Hakem's team wins the hand", () => {
    // Seat 3 is the Hakem. Their partner, seat 1, wins the last trick.
    const { state } = playTrickWonBy(1, { hakem: 3, tricksWon: [4, 6] });
    expect(state.hakem).toBe(3);
    expect(state.turn).toBe(3);
  });

  it("passes the Hakem to the next seat when the Hakem's team loses", () => {
    const { state, events } = playTrickWonBy(0, {
      hakem: 3,
      tricksWon: [6, 4],
    });
    expect(state.hakem).toBe(0);
    expect(state.turn).toBe(0);
    expect(eventOf(events, "handStarted")).toMatchObject({ hakem: 0 });
    expect(eventOf(events, "dealt")).toMatchObject({ firstSeat: 0, count: 5 });
  });
});

describe("Hokm: end of the match", () => {
  it("goes on while no team has 7 points", () => {
    const { state } = playTrickWonBy(0, { tricksWon: [6, 2], score: [5, 6] });
    expect(state.score).toEqual([6, 6]);
    expect(state.phase).toBe("chooseTrump");
    expect(hokm.result(state)).toBeNull();
  });

  it("ends when a team reaches 7 points", () => {
    const { state, events } = playTrickWonBy(0, {
      tricksWon: [6, 2],
      score: [6, 6],
    });
    expect(events.at(-1)).toEqual({
      type: "matchEnded",
      winner: 0,
      score: [7, 6],
    });
    expect(events.some((event) => event.type === "handStarted")).toBe(false);
    expect(state.phase).toBe("finished");
    expect(hokm.result(state)).toEqual({ winner: 0, score: [7, 6] });
    expect(state.history.at(-1)).toMatchObject({ winner: 0, score: [7, 6] });
    expect(hokm.view(state, "spectator").result).toEqual(hokm.result(state));
  });

  it("can end above 7 points after a Hakem Koti", () => {
    const { state } = playTrickWonBy(1, {
      hakem: 2,
      tricksWon: [0, 6],
      score: [6, 5],
    });
    expect(hokm.result(state)).toEqual({ winner: 1, score: [6, 8] });
  });

  it("allows no more actions after the match", () => {
    const { state } = playTrickWonBy(0, { tricksWon: [6, 2], score: [6, 0] });
    expect(hokm.seatsToAct(state)).toEqual([]);
    for (const seat of [0, 1, 2, 3]) {
      expect(hokm.legalActions(state, seat)).toEqual([]);
      expect(() =>
        hokm.apply(state, seat, { type: "playCard", card: "2D" }),
      ).toThrow(IllegalActionError);
      expect(() => hokm.defaultAction(state, seat)).toThrow(IllegalActionError);
    }
  });
});

describe("Hokm: views", () => {
  const state = playState({
    hands: [["KH", "2C"], ["AH"], ["5D", "2S"], ["9H", "AD"]],
    trick: [{ seat: 0, card: "3H" }],
    turn: 1,
  });

  it("shows a seat its own cards and only the size of the other hands", () => {
    const view = hokm.view(state, 2);
    expect(view.viewer).toBe(2);
    expect(view.hand).toEqual(["5D", "2S"]);
    expect(view.cardCounts).toEqual([2, 1, 2, 2]);
    expect(view.trick).toEqual([{ seat: 0, card: "3H" }]);
    expect(view.legalActions).toEqual([]);
    expect(hokm.view(state, 1).legalActions).toEqual([
      { type: "playCard", card: "AH" },
    ]);
  });

  it("shows a spectator no hand at all", () => {
    const view = hokm.view(state, "spectator");
    expect(view.hand).toEqual([]);
    expect(view.legalActions).toEqual([]);
    expect(view.cardCounts).toEqual([2, 1, 2, 2]);
  });

  it("refuses a viewer that is not a seat", () => {
    for (const viewer of [4, -1, 0.5, "0", "watcher"]) {
      expect(() => hokm.view(state, viewer as Viewer)).toThrow("no such seat");
    }
  });
});

describe("Hokm: default action for a seat that ran out of time", () => {
  it("chooses the longest suit as trump", () => {
    const state = playState({
      phase: "chooseTrump",
      trump: null,
      hands: [["AS", "KS", "2D", "3D", "4D"], [], [], []],
    });
    expect(hokm.defaultAction(state, 0)).toEqual({
      type: "chooseTrump",
      suit: "D",
    });
  });

  it("breaks a tie in length by the higher cards", () => {
    const state = playState({
      phase: "chooseTrump",
      trump: null,
      hands: [["2C", "3C", "KH", "QH", "AS"], [], [], []],
    });
    expect(hokm.defaultAction(state, 0)).toMatchObject({ suit: "H" });
  });

  it("plays the lowest legal card and keeps trumps for last", () => {
    const hands: Card[][] = [["2S", "KH", "7D"], ["9H", "4H", "AC"], [], []];
    const lead = playState({ hands });
    expect(hokm.defaultAction(lead, 0)).toEqual({
      type: "playCard",
      card: "7D",
    });

    const follow = play(lead, "KH").state;
    expect(hokm.defaultAction(follow, 1)).toEqual({
      type: "playCard",
      card: "4H",
    });
    expect(() => hokm.defaultAction(follow, 0)).toThrow(IllegalActionError);
  });
});
