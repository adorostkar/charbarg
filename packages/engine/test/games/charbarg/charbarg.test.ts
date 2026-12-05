import { describe, expect, it } from "vitest";
import {
  charbarg,
  charbargSideOf,
  IllegalActionError,
  isCharbargFirstTable,
  standardDeck,
  type Card,
  type CharbargAction,
  type CharbargState,
  type Seat,
  type Viewer,
} from "../../../src/index.ts";
import { allCards, eventsOf, handState, play } from "./support.ts";

function newMatch(seatCount = 2, seed = "seed") {
  return charbarg.create({ seatCount, options: {}, seed });
}

/** After this, any try to change the data throws. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const rankCount = (cards: Card[], rank: string) =>
  cards.filter((card) => card[0] === rank).length;

const SEVEN_CLUBS: Card[] = ["3C", "4C", "5C", "6C", "7C", "8C", "9C"];

/**
 * The last two plays of a hand with two players. Seat 0 and seat 1 each
 * put down a card that captures nothing, and the hand is counted.
 */
function endOfHand(overrides: Partial<CharbargState>) {
  const start = handState({
    hands: [["9H"], ["8H"]],
    stock: [],
    lastCapturer: 0,
    ...overrides,
  });
  return play(start, "9H", "8H");
}

describe("Charbarg: start of the match", () => {
  it("takes 2 to 4 players", () => {
    expect(charbarg.minSeats).toBe(2);
    expect(charbarg.maxSeats).toBe(4);
    for (const seatCount of [2, 3, 4]) {
      expect(newMatch(seatCount).state.hands).toHaveLength(seatCount);
    }
    for (const seatCount of [0, 1, 5, 2.5]) {
      expect(() => newMatch(seatCount)).toThrow("2 to 4 seats");
    }
  });

  it("takes no options", () => {
    const bad = [
      { points: 100 },
      { teams: undefined },
      [],
      null,
      undefined,
      "none",
    ];
    for (const options of bad) {
      expect(() =>
        charbarg.create({ seatCount: 2, options: options as never, seed: "s" }),
      ).toThrow("no options");
    }
  });

  it("deals 4 cards to each player and 4 face up on the table", () => {
    for (const [seatCount, stock] of [
      [2, 40],
      [3, 36],
      [4, 32],
    ] as const) {
      const { state, events } = newMatch(seatCount);
      expect(state.hands.map((hand) => hand.length)).toEqual(
        Array.from({ length: seatCount }, () => 4),
      );
      expect(state.table).toHaveLength(4);
      expect(state.stock).toHaveLength(stock);
      expect([...allCards(state)].sort()).toEqual(standardDeck().sort());
      expect(events).toEqual([
        {
          type: "handStarted",
          handNumber: 1,
          dealer: state.dealer,
          table: state.table,
        },
        { type: "dealt", firstSeat: state.turn, count: 4 },
      ]);
    }
  });

  it("lets a random seat deal, and the seat after it plays first", () => {
    const dealers = new Set<Seat>();
    for (let i = 0; i < 40; i++) {
      const { state } = newMatch(3, `seed-${i}`);
      expect(state.turn).toBe((state.dealer + 1) % 3);
      expect(charbarg.seatsToAct(state)).toEqual([state.turn]);
      dealers.add(state.dealer);
    }
    expect(dealers.size).toBe(3);
  });

  it("never starts with a jack, 3 queens or 3 kings on the table", () => {
    const seen = { queens: 0, kings: 0 };
    for (let i = 0; i < 400; i++) {
      const { state } = newMatch(2 + (i % 3), `table-${i}`);
      expect(rankCount(state.table, "J")).toBe(0);
      expect(rankCount(state.table, "Q")).toBeLessThanOrEqual(2);
      expect(rankCount(state.table, "K")).toBeLessThanOrEqual(2);
      seen.queens = Math.max(seen.queens, rankCount(state.table, "Q"));
      seen.kings = Math.max(seen.kings, rankCount(state.table, "K"));
      // The jacks are in the hands and in the stock.
      expect(rankCount(allCards(state), "J")).toBe(4);
    }
    expect(seen).toEqual({ queens: 2, kings: 2 });
  });

  it("knows which first table cards are allowed", () => {
    expect(isCharbargFirstTable(["2C", "KD", "KS", "QH"])).toBe(true);
    expect(isCharbargFirstTable(["QC", "QD", "KS", "KH"])).toBe(true);
    expect(isCharbargFirstTable(["2C", "JD", "5S", "QH"])).toBe(false);
    expect(isCharbargFirstTable(["QC", "QD", "QS", "2H"])).toBe(false);
    expect(isCharbargFirstTable(["KC", "KD", "KS", "2H"])).toBe(false);
  });

  it("gives the same deal for the same seed, and another for another", () => {
    expect(newMatch(2, "a").state).toEqual(newMatch(2, "a").state);
    expect(newMatch(2, "a").state.hands).not.toEqual(
      newMatch(2, "b").state.hands,
    );
  });

  it("makes each player a side, and two teams when 4 play", () => {
    expect(charbarg.view(newMatch(2).state, 0).sides).toEqual([0, 1]);
    expect(charbarg.view(newMatch(3).state, 0).sides).toEqual([0, 1, 2]);
    expect(charbarg.view(newMatch(4).state, 0).sides).toEqual([0, 1, 0, 1]);
    expect(charbargSideOf(3, 4)).toBe(1);
    expect(charbargSideOf(2, 3)).toBe(2);
    for (const seatCount of [2, 3, 4]) {
      const { state } = newMatch(seatCount);
      const sides = seatCount === 4 ? 2 : seatCount;
      expect(state.score).toEqual(Array.from({ length: sides }, () => 0));
      expect(state.captured).toHaveLength(sides);
      expect(state.surs).toHaveLength(sides);
    }
  });
});

describe("Charbarg: playing a card", () => {
  it("leaves a card that captures nothing on the table", () => {
    const start = handState({
      hands: [["9H", "2S"], ["5D"]],
      table: ["KC", "4D"],
    });
    const { state, events } = play(start, "9H");
    expect(state.table).toEqual(["KC", "4D", "9H"]);
    expect(state.hands[0]).toEqual(["2S"]);
    expect(state.captured).toEqual([[], []]);
    expect(state.lastCapturer).toBeNull();
    expect(state.turn).toBe(1);
    expect(events).toEqual([
      {
        type: "cardPlayed",
        seat: 0,
        card: "9H",
        captured: [],
        sur: "none",
        surs: [0, 0],
      },
    ]);
  });

  it("puts the played card and the captured cards on the player's pile", () => {
    const start = handState({
      hands: [["6H", "2S"], ["5D"]],
      table: ["KC", "3D", "2C", "9S"],
    });
    const { state, events } = play(start, ["6H", "3D", "2C"]);
    expect(state.table).toEqual(["KC", "9S"]);
    expect(state.captured).toEqual([["6H", "3D", "2C"], []]);
    expect(state.lastCapturer).toBe(0);
    expect(state.turn).toBe(1);
    expect(events[0]).toMatchObject({
      type: "cardPlayed",
      seat: 0,
      card: "6H",
      captured: ["3D", "2C"],
      sur: "none",
    });
  });

  it("lists every card of the hand with every capture it can make", () => {
    const state = handState({
      hands: [["5H", "KS", "JD", "9C"], ["5D"]],
      table: ["AS", "2C", "4D", "5C", "KC"],
    });
    expect(charbarg.legalActions(state, 0)).toEqual([
      // The five can take 5 + 1 or 4 + 2.
      { type: "play", card: "5H", capture: ["AS", "5C"] },
      { type: "play", card: "5H", capture: ["2C", "4D"] },
      { type: "play", card: "KS", capture: ["KC"] },
      // The jack takes all but the king.
      { type: "play", card: "JD", capture: ["AS", "2C", "4D", "5C"] },
      { type: "play", card: "9C", capture: ["2C"] },
    ]);
    expect(charbarg.legalActions(state, 1)).toEqual([]);
  });

  it("lets the player choose between two captures", () => {
    const start = handState({
      hands: [["5H"], ["5D"]],
      table: ["AS", "2C", "4D", "5C"],
    });
    expect(play(start, ["5H", "AS", "5C"]).state.table).toEqual(["2C", "4D"]);
    expect(play(start, ["5H", "2C", "4D"]).state.table).toEqual(["AS", "5C"]);
  });

  it("does not force a player to play a card that captures", () => {
    const start = handState({
      hands: [["4H", "9S"], ["5D"]],
      table: ["7C", "KD"],
    });
    expect(charbarg.legalActions(start, 0)).toContainEqual({
      type: "play",
      card: "9S",
      capture: [],
    });
    expect(play(start, "9S").state.table).toEqual(["7C", "KD", "9S"]);
  });

  it("makes a card that can capture take its cards", () => {
    const start = handState({
      hands: [["4H", "KS", "JD"], ["5D"]],
      table: ["7C", "KD"],
    });
    for (const card of ["4H", "KS", "JD"] as const) {
      expect(() =>
        charbarg.apply(start, 0, { type: "play", card, capture: [] }),
      ).toThrow(IllegalActionError);
    }
  });

  it("takes a king with a king and a queen with a queen", () => {
    const start = handState({
      hands: [["KS"], ["QS"]],
      table: ["KC", "QD", "KD"],
    });
    const { state } = play(start, ["KS", "KD"], ["QS", "QD"]);
    expect(state.table).toEqual(["KC"]);
    expect(state.captured).toEqual([
      ["KS", "KD"],
      ["QS", "QD"],
    ]);
  });

  it("takes all but the kings and queens with a jack", () => {
    const start = handState({
      hands: [["JS", "2S"], ["5D"]],
      table: ["KC", "5H", "JD", "QD", "AS", "TD"],
    });
    const { state } = play(start, ["JS", "5H", "JD", "AS", "TD"]);
    expect(state.table).toEqual(["KC", "QD"]);
    expect(state.captured[0]).toEqual(["JS", "5H", "JD", "AS", "TD"]);
    // A jack cannot take a part of it.
    expect(() => play(start, ["JS", "5H"])).toThrow(IllegalActionError);
  });

  it("leaves a jack on the table when there is nothing for it to take", () => {
    const empty = handState({ hands: [["JS", "2S"], ["5D"]], table: [] });
    expect(play(empty, "JS").state.table).toEqual(["JS"]);
    const faces = handState({
      hands: [["JS", "2S"], ["5D"]],
      table: ["KC", "QD"],
    });
    expect(play(faces, "JS").state.table).toEqual(["KC", "QD", "JS"]);
  });

  it("takes the captured cards in any order", () => {
    const start = handState({
      hands: [["2H"], ["5D"]],
      table: ["AS", "3C", "5D", "KC"],
    });
    const { state } = play(start, ["2H", "5D", "AS", "3C"]);
    expect(state.table).toEqual(["KC"]);
    // The pile and the event keep the order of the table.
    expect(state.captured[0]).toEqual(["2H", "AS", "3C", "5D"]);
  });

  it("refuses a capture that the rules do not allow", () => {
    const start = handState({
      hands: [["4H", "9S"], ["7S"]],
      table: ["7C", "7D", "2C", "KD"],
    });
    const bad: [Card, unknown][] = [
      ["4H", ["7C", "7D"]], // two groups at once
      ["4H", ["2C"]], // 4 + 2 is not 11
      ["4H", ["7C", "7C"]], // the same card twice
      ["4H", ["7H"]], // not on the table
      ["4H", ["7S"]], // in the hand of the other player
      ["4H", ["KD"]],
      ["4H", "7C"],
      ["4H", null],
      ["4H", undefined],
      ["9S", ["2C", "7C"]], // 9 + 2 is 11, but the seven is too much
      ["9S", []], // the nine can take the two
      ["7S", ["4H"]], // not the player's card
      ["AS", []], // not in any hand
    ];
    for (const [card, capture] of bad) {
      expect(
        () =>
          charbarg.apply(start, 0, { type: "play", card, capture } as never),
        `${card} takes ${JSON.stringify(capture)}`,
      ).toThrow(IllegalActionError);
    }
  });

  it("refuses data that is not an action, and a seat out of turn", () => {
    const start = handState({ hands: [["9H"], ["8S"]], table: ["KD"] });
    for (const action of [null, undefined, "9H", {}, { type: "play" }]) {
      expect(() => charbarg.apply(start, 0, action as never)).toThrow(
        IllegalActionError,
      );
    }
    const other: CharbargAction = { type: "play", card: "8S", capture: [] };
    for (const seat of [1, 2, -1, 0.5, "0"]) {
      expect(() => charbarg.apply(start, seat as never, other)).toThrow(
        IllegalActionError,
      );
    }
  });

  it("goes round the table in seat order", () => {
    const start = handState({
      hands: [["9H"], ["8S"], ["7D"]],
      dealer: 0,
      turn: 1,
    });
    const first = play(start, "8S");
    expect(first.state.turn).toBe(2);
    const second = play(first.state, "7D");
    expect(second.state.turn).toBe(0);
  });
});

describe("Charbarg: the rounds of a hand", () => {
  it("deals 4 more cards to each player when the hands are empty", () => {
    const start = handState({
      hands: [["9H"], ["8S"]],
      table: ["KD"],
      stock: ["AS", "2S", "3S", "4S", "AD", "2D", "3D", "4D", "5C"],
    });
    const { state, events } = play(start, "9H", "8S");
    // Seat 0 comes after the dealer and gets the first four cards.
    expect(state.hands).toEqual([
      ["AS", "2S", "3S", "4S"],
      ["AD", "2D", "3D", "4D"],
    ]);
    expect(state.stock).toEqual(["5C"]);
    // No new cards go to the table.
    expect(state.table).toEqual(["KD", "9H", "8S"]);
    expect(state.turn).toBe(0);
    expect(state.handNumber).toBe(1);
    expect(events.at(-1)).toEqual({ type: "dealt", firstSeat: 0, count: 4 });
  });

  it("starts each round with the seat after the dealer", () => {
    const start = handState({
      hands: [["9H"], ["8S"], ["7D"]],
      dealer: 1,
      turn: 2,
      stock: standardDeck()
        .filter((card) => card[1] === "C")
        .slice(0, 12),
    });
    const { state, events } = play(start, "7D", "9H", "8S");
    expect(state.turn).toBe(2);
    expect(state.hands[2]).toEqual(["2C", "3C", "4C", "5C"]);
    expect(state.hands[0]).toEqual(["6C", "7C", "8C", "9C"]);
    expect(state.hands[1]).toEqual(["TC", "JC", "QC", "KC"]);
    expect(events.at(-1)).toEqual({ type: "dealt", firstSeat: 2, count: 4 });
  });
});

describe("Charbarg: sur", () => {
  it("is a capture that clears the table with a card that is not a jack", () => {
    const start = handState({
      hands: [["6H", "2S"], ["5D"]],
      table: ["3D", "2C"],
    });
    const { state, events } = play(start, ["6H", "3D", "2C"]);
    expect(state.table).toEqual([]);
    expect(state.surs).toEqual([1, 0]);
    expect(events[0]).toMatchObject({ sur: "scored", surs: [1, 0] });
  });

  it("can be made with a queen that takes the only card, a queen", () => {
    const start = handState({ hands: [["QS"], ["5D"]], table: ["QD"] });
    expect(play(start, ["QS", "QD"]).state.surs).toEqual([1, 0]);
  });

  it("is not made when a card is left on the table", () => {
    const start = handState({
      hands: [["6H", "2S"], ["5D"]],
      table: ["3D", "2C", "KS"],
    });
    const { state, events } = play(start, ["6H", "3D", "2C"]);
    expect(state.surs).toEqual([0, 0]);
    expect(events[0]).toMatchObject({ sur: "none" });
  });

  it("is never made with a jack", () => {
    const start = handState({
      hands: [["JS", "2S"], ["5D"]],
      table: ["3D", "2C"],
    });
    const { state, events } = play(start, ["JS", "3D", "2C"]);
    expect(state.table).toEqual([]);
    expect(state.surs).toEqual([0, 0]);
    expect(events[0]).toMatchObject({ sur: "none", surs: [0, 0] });
  });

  it("does not count in the last round of a hand", () => {
    const start = handState({
      hands: [
        ["6H", "2S"],
        ["5D", "9D"],
      ],
      table: ["3D", "2C"],
      stock: [],
      surs: [0, 1],
    });
    const { state, events } = play(start, ["6H", "3D", "2C"]);
    expect(state.table).toEqual([]);
    // No sur for seat 0, and the sur of seat 1 is not taken away.
    expect(state.surs).toEqual([0, 1]);
    expect(events[0]).toMatchObject({ sur: "none" });
  });

  it("takes away a sur of the other player before it counts as one", () => {
    const start = handState({
      hands: [
        ["6H", "2S", "4H"],
        ["5D", "9D"],
      ],
      table: ["3D", "2C"],
      surs: [0, 2],
    });
    const first = play(start, ["6H", "3D", "2C"]);
    expect(first.state.surs).toEqual([0, 1]);
    expect(first.events[0]).toMatchObject({ sur: "cancelled", surs: [0, 1] });

    // Seat 1 puts down a nine, seat 0 takes it with the two: again a sur.
    const second = play(first.state, "9D", ["2S", "9D"]);
    expect(second.state.surs).toEqual([0, 0]);
    // Now seat 1 has none left, so the next one counts for seat 0.
    const third = play(second.state, "5D");
    const withSix: CharbargState = {
      ...third.state,
      hands: [["6S"], third.state.hands[1]!],
    };
    expect(play(withSix, ["6S", "5D"]).state.surs).toEqual([1, 0]);
  });

  it("cannot be made by a player with 50 points or more", () => {
    const table: Card[] = ["3D", "2C"];
    const withScore = (score: number[], surs: number[]) =>
      play(handState({ hands: [["6H", "2S"], ["5D"]], table, score, surs }), [
        "6H",
        "3D",
        "2C",
      ]);
    expect(withScore([49, 0], [0, 0]).state.surs).toEqual([1, 0]);
    const atLimit = withScore([50, 0], [0, 0]);
    expect(atLimit.state.table).toEqual([]);
    expect(atLimit.state.surs).toEqual([0, 0]);
    expect(atLimit.events[0]).toMatchObject({ sur: "none" });
    // Such a player cannot take away a sur of the other player either.
    expect(withScore([55, 10], [0, 1]).state.surs).toEqual([0, 1]);
    // The points of the other player do not matter.
    expect(withScore([10, 55], [0, 0]).state.surs).toEqual([1, 0]);
  });

  it("takes away the sur of any other player when three play", () => {
    const start = handState({
      hands: [
        ["6H", "2S"],
        ["5D", "8D"],
        ["7S", "3S"],
      ],
      table: ["3D", "2C"],
      surs: [0, 0, 1],
    });
    // Seat 0 clears the table: the sur of seat 2 is gone.
    const first = play(start, ["6H", "3D", "2C"]);
    expect(first.state.surs).toEqual([0, 0, 0]);
    // Seat 1 puts down an eight and seat 2 takes it: a sur for seat 2.
    const second = play(first.state, "8D", ["3S", "8D"]);
    expect(second.state.surs).toEqual([0, 0, 1]);
  });

  it("counts for the team when four play", () => {
    const start = handState({
      hands: [["9H"], ["5D"], ["6S", "3S"], ["TC", "8C"]],
      turn: 2,
      table: ["3D", "2C"],
    });
    // Seat 2 is on the side of seat 0.
    const cleared = play(start, ["6S", "3D", "2C"]);
    expect(cleared.state.surs).toEqual([1, 0]);
    expect(cleared.state.captured).toEqual([["6S", "3D", "2C"], []]);
    // Seat 3 clears the table too: the sur of the other team is gone.
    const again = play({ ...cleared.state, table: ["AD"] }, ["TC", "AD"]);
    expect(again.state.surs).toEqual([0, 0]);
    expect(again.state.captured[1]).toEqual(["TC", "AD"]);
  });

  it("is worth 5 points at the end of the hand", () => {
    const { state } = endOfHand({
      captured: [SEVEN_CLUBS, ["2S"]],
      surs: [0, 2],
    });
    expect(state.history[0]!.points[1]).toMatchObject({
      surs: 2,
      surPoints: 10,
      total: 10,
    });
    expect(state.score).toEqual([7, 10]);
  });
});

describe("Charbarg: end of a hand", () => {
  it("gives the cards left on the table to the last player who captured", () => {
    const start = handState({
      hands: [["9H"], ["4S"]],
      table: ["7C", "KD", "AS"],
      stock: [],
      captured: [SEVEN_CLUBS.slice(1), ["2S"]],
      lastCapturer: 0,
    });
    const { state, events } = play(start, "9H", ["4S", "7C"]);
    expect(eventsOf(events, "tableTaken")).toEqual([
      { type: "tableTaken", seat: 1, cards: ["KD", "AS", "9H"] },
    ]);
    // Seat 1 got the ace with the table cards: 1 point. This is no sur.
    expect(state.history[0]!.points[1]).toMatchObject({
      aces: 1,
      surs: 0,
      total: 1,
    });
    expect(state.history[0]!.points[0]).toMatchObject({ clubs: 6, total: 7 });
  });

  it("gives them to the dealer when nobody captured in the whole hand", () => {
    const { events } = endOfHand({
      captured: [SEVEN_CLUBS, []],
      table: ["AS"],
      lastCapturer: null,
    });
    expect(eventsOf(events, "tableTaken")).toEqual([
      { type: "tableTaken", seat: 1, cards: ["AS", "9H", "8H"] },
    ]);
  });

  it("has no table event when the table is empty", () => {
    const start = handState({
      hands: [["9H"], ["2S"]],
      stock: [],
      captured: [SEVEN_CLUBS, []],
    });
    const { events } = play(start, "9H", ["2S", "9H"]);
    expect(eventsOf(events, "tableTaken")).toEqual([]);
    expect(eventsOf(events, "handEnded")).toHaveLength(1);
  });

  it("counts the points of each side and adds them to the score", () => {
    const { state, events } = endOfHand({
      handNumber: 3,
      score: [20, 31],
      captured: [
        [...SEVEN_CLUBS, "AS", "JD"],
        ["TD", "2C", "AH", "KS"],
      ],
      surs: [1, 0],
    });
    const line = {
      handNumber: 3,
      dealer: 1,
      points: [
        {
          clubs: 7,
          clubsPoints: 7,
          aces: 1,
          jacks: 1,
          tenOfDiamonds: 0,
          twoOfClubs: 0,
          surs: 1,
          surPoints: 5,
          total: 14,
        },
        {
          clubs: 1,
          clubsPoints: 0,
          aces: 1,
          jacks: 0,
          tenOfDiamonds: 3,
          twoOfClubs: 2,
          surs: 0,
          surPoints: 0,
          total: 6,
        },
      ],
      score: [34, 37],
    };
    expect(eventsOf(events, "handEnded")).toEqual([
      { type: "handEnded", ...line },
    ]);
    expect(state.history).toEqual([line]);
    expect(state.score).toEqual([34, 37]);
  });

  it("starts the next hand with the next seat as the dealer", () => {
    const start = handState({
      hands: [["9H"], ["8H"], ["7H"]],
      dealer: 0,
      turn: 1,
      stock: [],
      handNumber: 2,
      lastCapturer: 2,
      captured: [SEVEN_CLUBS, ["2S"], ["3S"]],
      surs: [1, 0, 0],
      score: [3, 4, 5],
    });
    const before = play(start, "8H", "7H");
    expect(before.state.handNumber).toBe(2);
    // The dealer plays the last card of the hand.
    const { state, events } = play(before.state, "9H");
    expect(state.handNumber).toBe(3);
    expect(state.dealer).toBe(1);
    expect(state.turn).toBe(2);
    expect(state.hands.map((hand) => hand.length)).toEqual([4, 4, 4]);
    expect(state.table).toHaveLength(4);
    expect(state.stock).toHaveLength(36);
    expect(state.captured).toEqual([[], [], []]);
    expect(state.surs).toEqual([0, 0, 0]);
    expect(state.lastCapturer).toBeNull();
    // 7 for the clubs and 5 for the sur.
    expect(state.score).toEqual([15, 4, 5]);
    expect([...allCards(state)].sort()).toEqual(standardDeck().sort());
    expect(events.map((event) => event.type)).toEqual([
      "cardPlayed",
      "tableTaken",
      "handEnded",
      "handStarted",
      "dealt",
    ]);
    expect(events.slice(-2)).toEqual([
      { type: "handStarted", handNumber: 3, dealer: 1, table: state.table },
      { type: "dealt", firstSeat: 2, count: 4 },
    ]);
    // The new shuffle used the random source, and saved where it stopped.
    expect(state.rng).not.toEqual(start.rng);
  });
});

describe("Charbarg: end of the match", () => {
  it("ends when a side has 62 points or more at the end of a hand", () => {
    const { state, events } = endOfHand({
      score: [55, 40],
      captured: [SEVEN_CLUBS, ["AS"]],
    });
    expect(state.phase).toBe("finished");
    expect(state.turn).toBeNull();
    expect(events.at(-1)).toEqual({
      type: "matchEnded",
      winner: 0,
      score: [62, 41],
    });
    expect(charbarg.result(state)).toEqual({
      winner: 0,
      winnerSeats: [0],
      score: [62, 41],
    });
    expect(charbarg.seatsToAct(state)).toEqual([]);
    expect(charbarg.legalActions(state, 0)).toEqual([]);
    expect(() =>
      charbarg.apply(state, 0, { type: "play", card: "9H", capture: [] }),
    ).toThrow("the match is over");
  });

  it("goes on when the best side has 61 points", () => {
    const { state, events } = endOfHand({
      score: [54, 40],
      captured: [SEVEN_CLUBS, ["AS"]],
    });
    expect(state.score).toEqual([61, 41]);
    expect(state.phase).toBe("play");
    expect(state.handNumber).toBe(2);
    expect(charbarg.result(state)).toBeNull();
    expect(eventsOf(events, "matchEnded")).toEqual([]);
  });

  it("does not end in the middle of a hand", () => {
    // Seat 0 has 60 points and takes the ten of diamonds and an ace.
    const start = handState({
      hands: [
        ["AS", "9S"],
        ["5D", "9D"],
      ],
      table: ["TD"],
      score: [60, 30],
      captured: [SEVEN_CLUBS, []],
    });
    const { state } = play(start, ["AS", "TD"]);
    expect(state.phase).toBe("play");
    expect(state.score).toEqual([60, 30]);
    expect(charbarg.result(state)).toBeNull();
    expect(charbarg.seatsToAct(state)).toEqual([1]);
  });

  it("gives the match to the side with more points when two pass 62", () => {
    const { state } = endOfHand({
      score: [58, 59],
      captured: [SEVEN_CLUBS, ["AS", "AD", "AH", "JS"]],
    });
    expect(state.score).toEqual([65, 63]);
    expect(charbarg.result(state)).toMatchObject({ winner: 0 });

    const other = endOfHand({
      score: [58, 59],
      captured: [SEVEN_CLUBS, ["AS", "AD", "AH", "JS", "TD"]],
    });
    expect(other.state.score).toEqual([65, 66]);
    expect(charbarg.result(other.state)).toEqual({
      winner: 1,
      winnerSeats: [1],
      score: [65, 66],
    });
  });

  it("plays one more hand when the best sides are level at 62 or more", () => {
    const { state, events } = endOfHand({
      score: [58, 61],
      captured: [SEVEN_CLUBS, ["AS", "AD", "AH", "JS"]],
    });
    expect(state.score).toEqual([65, 65]);
    expect(state.phase).toBe("play");
    expect(state.handNumber).toBe(2);
    expect(charbarg.result(state)).toBeNull();
    expect(eventsOf(events, "matchEnded")).toEqual([]);
    expect(eventsOf(events, "handStarted")).toHaveLength(1);
  });

  it("names both seats of a team that wins", () => {
    const start = handState({
      hands: [[], [], ["9H"], ["8H"]],
      dealer: 3,
      turn: 2,
      stock: [],
      lastCapturer: 1,
      score: [10, 56],
      captured: [["AS"], SEVEN_CLUBS],
    });
    const { state } = play(start, "9H", "8H");
    expect(charbarg.result(state)).toEqual({
      winner: 1,
      winnerSeats: [1, 3],
      score: [11, 63],
    });
  });

  it("can be won by the third player", () => {
    const start = handState({
      hands: [["9H"], ["8H"], ["7H"]],
      stock: [],
      lastCapturer: 0,
      score: [20, 30, 57],
      captured: [["AS"], ["AD"], SEVEN_CLUBS],
    });
    const { state } = play(start, "9H", "8H", "7H");
    expect(charbarg.result(state)).toEqual({
      winner: 2,
      winnerSeats: [2],
      score: [21, 31, 64],
    });
  });
});

describe("Charbarg: per shodam", () => {
  const plain = (card: Card, ...capture: Card[]): CharbargAction => ({
    type: "play",
    card,
    capture,
  });
  const stop = (card: Card, ...capture: Card[]): CharbargAction => ({
    ...plain(card, ...capture),
    perShodam: true,
  });
  /** The plays with which the seat in turn may say "per shodam". */
  const stops = (state: CharbargState) =>
    charbarg.legalActions(state, state.turn!).filter((a) => a.perShodam);

  /** Seat 0 has 55 points and 7 clubs: 62 for sure. Seat 1 has 40. */
  const full = (overrides: Partial<CharbargState> = {}) =>
    handState({
      hands: [
        ["9H", "4S"],
        ["5D", "8D"],
      ],
      table: ["7D", "AH"],
      score: [55, 40],
      captured: [SEVEN_CLUBS, ["AS", "JD"]],
      ...overrides,
    });

  it("is offered with every play once the side has 62 points for sure", () => {
    expect(charbarg.legalActions(full(), 0)).toEqual([
      plain("9H"),
      plain("4S", "7D"),
      stop("9H"),
      stop("4S", "7D"),
    ]);
  });

  it("is not offered to a side with 61 points", () => {
    const state = full({ score: [54, 40] });
    expect(charbarg.legalActions(state, 0)).toEqual([
      plain("9H"),
      plain("4S", "7D"),
    ]);
    expect(() => charbarg.apply(state, 0, stop("9H"))).toThrow(
      IllegalActionError,
    );
    expect(() => charbarg.apply(state, 0, stop("4S", "7D"))).toThrow(
      IllegalActionError,
    );
  });

  it("counts the cards that the play itself takes", () => {
    // 58 points. The ace takes the ten of diamonds: 1 + 3 more.
    const state = handState({
      hands: [["AS", "9H"], ["5D"]],
      table: ["TD", "KD"],
      score: [58, 40],
    });
    expect(stops(state)).toEqual([stop("AS", "TD")]);
  });

  it("counts a sur that the play makes, and the surs the side holds", () => {
    // 49 points and 7 clubs: 56. The ten clears the table with the ace:
    // 1 point and a sur.
    const withSur = handState({
      hands: [["TS", "9H"], ["5D"]],
      table: ["AD"],
      score: [49, 40],
      captured: [SEVEN_CLUBS, []],
    });
    expect(stops(withSur)).toEqual([stop("TS", "AD")]);
    // In the last round of a hand a clear table is no sur.
    expect(stops({ ...withSur, stock: [] })).toEqual([]);
    // A sur of another player is taken away first. That gives no points.
    expect(stops({ ...withSur, surs: [0, 1] })).toEqual([]);

    const held = full({ score: [50, 40], surs: [1, 0] });
    expect(stops(held)).toEqual([stop("9H"), stop("4S", "7D")]);
    expect(stops({ ...held, surs: [0, 0] })).toEqual([]);
  });

  it("counts the clubs only for a side with 7 clubs or more", () => {
    // 55 points and 6 clubs. The four takes the seventh club.
    const state = handState({
      hands: [["4S", "9H"], ["5D"]],
      table: ["7C", "KD"],
      score: [55, 40],
      captured: [SEVEN_CLUBS.filter((card) => card !== "7C"), []],
    });
    expect(stops(state)).toEqual([stop("4S", "7C")]);
  });

  it("stops the hand and counts what every side has for sure", () => {
    const start = full();
    const { state, events } = charbarg.apply(start, 0, stop("4S", "7D"));
    const points = [
      {
        clubs: 7,
        clubsPoints: 7,
        aces: 0,
        jacks: 0,
        tenOfDiamonds: 0,
        twoOfClubs: 0,
        surs: 0,
        surPoints: 0,
        total: 7,
      },
      {
        clubs: 0,
        clubsPoints: 0,
        aces: 1,
        jacks: 1,
        tenOfDiamonds: 0,
        twoOfClubs: 0,
        surs: 0,
        surPoints: 0,
        total: 2,
      },
    ];
    const line = {
      handNumber: 1,
      dealer: 1,
      points,
      score: [62, 42],
      stoppedBy: 0,
    };
    expect(events).toEqual([
      {
        type: "cardPlayed",
        seat: 0,
        card: "4S",
        captured: ["7D"],
        sur: "none",
        surs: [0, 0],
      },
      { type: "perShodam", seat: 0, points, score: [62, 42], winner: 0 },
      { type: "handEnded", ...line },
      { type: "matchEnded", winner: 0, score: [62, 42] },
    ]);
    expect(state.phase).toBe("finished");
    expect(state.turn).toBeNull();
    expect(state.score).toEqual([62, 42]);
    expect(state.history).toEqual([line]);
    expect(charbarg.result(state)).toEqual({
      winner: 0,
      winnerSeats: [0],
      score: [62, 42],
      stoppedBy: 0,
    });
    expect(charbarg.seatsToAct(state)).toEqual([]);
    expect(charbarg.view(state, 1).result).toEqual(charbarg.result(state));
  });

  it("gives the cards that are left to nobody", () => {
    const start = full();
    const { state } = charbarg.apply(start, 0, stop("4S", "7D"));
    // The ace on the table, the cards in the hands and the stock stay.
    expect(state.table).toEqual(["AH"]);
    expect(state.hands).toEqual([["9H"], ["5D", "8D"]]);
    expect(state.stock).toEqual(start.stock);
    expect(state.captured).toEqual([
      [...SEVEN_CLUBS, "4S", "7D"],
      ["AS", "JD"],
    ]);
    expect(allCards(state)).toHaveLength(allCards(start).length);
  });

  it("lets another side win when it has more points", () => {
    // Seat 0 has 62. Seat 1 has 60 and the ten of diamonds: 63.
    const start = full({ score: [55, 60], captured: [SEVEN_CLUBS, ["TD"]] });
    const { state, events } = charbarg.apply(start, 0, stop("9H"));
    expect(events[1]).toMatchObject({
      type: "perShodam",
      seat: 0,
      score: [62, 63],
      winner: 1,
    });
    expect(charbarg.result(state)).toEqual({
      winner: 1,
      winnerSeats: [1],
      score: [62, 63],
      stoppedBy: 0,
    });
  });

  it("goes on with the hand when the best sides are level", () => {
    // Seat 0 has 62. Seat 1 has 59 and the ten of diamonds: 62 too.
    const start = full({ score: [55, 59], captured: [SEVEN_CLUBS, ["TD"]] });
    expect(charbarg.view(start, 0)).not.toHaveProperty("mustPlayOut");
    const { state, events } = charbarg.apply(start, 0, stop("9H"));
    expect(events.map((event) => event.type)).toEqual([
      "cardPlayed",
      "perShodam",
    ]);
    expect(events[1]).toMatchObject({ score: [62, 62], winner: null });
    // Nothing is counted yet, and the card is played.
    expect(state.phase).toBe("play");
    expect(state.score).toEqual([55, 59]);
    expect(state.history).toEqual([]);
    expect(state.table).toEqual(["7D", "AH", "9H"]);
    expect(state.turn).toBe(1);
    // Nobody may say it again in this hand.
    expect(state.mustPlayOut).toBe(true);
    expect(charbarg.view(state, 1).mustPlayOut).toBe(true);
    expect(stops(state)).toEqual([]);
    expect(() => charbarg.apply(state, 1, stop("5D"))).toThrow(
      IllegalActionError,
    );
    const next = play(state, "5D", ["4S", "7D"]);
    expect(stops(next.state)).toEqual([]);
  });

  it("is not offered with the last card of a hand", () => {
    const start = full({
      hands: [["9H"], ["8D"]],
      stock: [],
      lastCapturer: 0,
    });
    // Seat 1 still has a card after this one.
    expect(stops(start)).toEqual([stop("9H")]);
    const last = play(start, "9H").state;
    expect(charbarg.legalActions(last, 1)).toEqual([plain("8D")]);
    // The last card ends the hand with the full count.
    const { state, events } = play(last, "8D");
    expect(eventsOf(events, "perShodam")).toEqual([]);
    expect(eventsOf(events, "tableTaken")).toHaveLength(1);
    expect(state.history[0]).not.toHaveProperty("stoppedBy");
    expect(charbarg.result(state)).not.toHaveProperty("stoppedBy");
  });

  it("is not offered in a hand that follows a tie at 62 or more", () => {
    const tied = endOfHand({
      score: [58, 61],
      captured: [SEVEN_CLUBS, ["AS", "AD", "AH", "JS"]],
    }).state;
    expect(tied.score).toEqual([65, 65]);
    expect(tied.handNumber).toBe(2);
    expect(tied.mustPlayOut).toBe(true);
    expect(charbarg.view(tied, "spectator").mustPlayOut).toBe(true);
    expect(stops(tied)).toEqual([]);

    // After a hand with no tie, the next hand can be stopped again.
    const open = endOfHand({
      mustPlayOut: true,
      score: [20, 30],
      captured: [SEVEN_CLUBS, ["AS"]],
    }).state;
    expect(open.handNumber).toBe(2);
    expect(open.mustPlayOut).toBe(false);
    expect(charbarg.view(open, 0)).not.toHaveProperty("mustPlayOut");
  });

  it("counts the pile and the score of the team when four play", () => {
    const start = handState({
      hands: [["9H"], ["5D"], ["4S", "6S"], ["8D"]],
      turn: 2,
      table: ["KD"],
      score: [55, 30],
      // Seat 0 won the clubs. Seat 2 is its partner.
      captured: [SEVEN_CLUBS, ["AS"]],
    });
    expect(stops(start)).toEqual([stop("4S"), stop("6S")]);
    const { state } = charbarg.apply(start, 2, stop("6S"));
    expect(charbarg.result(state)).toEqual({
      winner: 0,
      winnerSeats: [0, 2],
      score: [62, 31],
      stoppedBy: 2,
    });
    // The other team has 30 points: it may not say it.
    expect(stops({ ...start, turn: 3 })).toEqual([]);
  });

  it("lets each of three players count their own pile", () => {
    const start = handState({
      hands: [["9H"], ["5D", "6S"], ["8D"]],
      dealer: 0,
      turn: 1,
      table: ["KD"],
      score: [61, 55, 20],
      captured: [["QS"], SEVEN_CLUBS, ["AS"]],
    });
    expect(stops(start)).toEqual([stop("5D"), stop("6S")]);
    const { state } = charbarg.apply(start, 1, stop("5D"));
    expect(charbarg.result(state)).toEqual({
      winner: 1,
      winnerSeats: [1],
      score: [61, 62, 21],
      stoppedBy: 1,
    });
  });

  it("is said with `true` and nothing else", () => {
    const state = full();
    for (const perShodam of ["yes", 1, null, {}]) {
      expect(() =>
        charbarg.apply(state, 0, { ...plain("9H"), perShodam } as never),
      ).toThrow(IllegalActionError);
    }
    // `false` is a plain play.
    const step = charbarg.apply(state, 0, {
      ...plain("9H"),
      perShodam: false,
    } as never);
    expect(step.state.phase).toBe("play");
    expect(eventsOf(step.events, "perShodam")).toEqual([]);
  });

  it("is not said for a seat that ran out of time", () => {
    expect(charbarg.defaultAction(full(), 0)).toEqual(plain("4S", "7D"));
  });

  it("works on a game that was saved before this rule came", () => {
    const saved = full();
    delete saved.mustPlayOut;
    expect(stops(saved)).toEqual([stop("9H"), stop("4S", "7D")]);
    expect(charbarg.view(saved, 0)).not.toHaveProperty("mustPlayOut");
    const { state } = play(full({ score: [10, 10] }), "9H");
    delete state.mustPlayOut;
    expect(play(state, "5D").state.turn).toBe(0);
  });
});

describe("Charbarg: views", () => {
  const state = handState({
    hands: [
      ["6H", "2S"],
      ["5D", "8D", "JC"],
      ["7S", "3S", "QH"],
    ],
    dealer: 2,
    turn: 1,
    table: ["3D", "KC"],
    captured: [["4H", "7C"], [], ["AS", "TD", "9S"]],
    surs: [0, 0, 1],
    lastCapturer: 2,
    score: [12, 30, 8],
    handNumber: 2,
    history: [
      {
        handNumber: 1,
        dealer: 1,
        points: [],
        score: [12, 30, 8],
      },
    ],
  });

  it("shows a seat its own cards and everything on the table", () => {
    expect(charbarg.view(state, 1)).toEqual({
      viewer: 1,
      phase: "play",
      handNumber: 2,
      dealer: 2,
      turn: 1,
      sides: [0, 1, 2],
      hand: ["5D", "8D", "JC"],
      cardCounts: [2, 3, 3],
      table: ["3D", "KC"],
      stockCount: 8,
      capturedCounts: [2, 0, 3],
      surs: [0, 0, 1],
      lastCapturer: 2,
      score: [12, 30, 8],
      history: state.history,
      legalActions: [
        { type: "play", card: "5D", capture: [] },
        { type: "play", card: "8D", capture: ["3D"] },
        { type: "play", card: "JC", capture: ["3D"] },
      ],
      result: null,
    });
  });

  it("does not show the cards of the others, the stock or the piles", () => {
    const hidden = [
      ...state.hands[0]!,
      ...state.hands[2]!,
      ...state.stock,
      ...state.captured.flat(),
    ];
    const text = JSON.stringify(charbarg.view(state, 1));
    for (const card of hidden) expect(text).not.toContain(card);
    expect(charbarg.view(state, 0).hand).toEqual(["6H", "2S"]);
    expect(charbarg.view(state, 0).legalActions).toEqual([]);
  });

  it("shows a spectator no hand at all", () => {
    const view = charbarg.view(state, "spectator");
    expect(view.hand).toEqual([]);
    expect(view.legalActions).toEqual([]);
    const text = JSON.stringify(view);
    for (const card of [...state.hands.flat(), ...state.stock]) {
      expect(text).not.toContain(card);
    }
    expect(view.table).toEqual(["3D", "KC"]);
    expect(view.cardCounts).toEqual([2, 3, 3]);
  });

  it("refuses a viewer that is not a seat", () => {
    for (const viewer of [3, -1, 0.5, "0", "watcher"]) {
      expect(() => charbarg.view(state, viewer as Viewer)).toThrow(
        "no such seat",
      );
    }
  });

  it("is a copy: changing a view does not change the state", () => {
    const view = charbarg.view(state, 1);
    view.hand.push("2C");
    view.table.push("2D");
    view.score[0] = 99;
    expect(state.hands[1]).toEqual(["5D", "8D", "JC"]);
    expect(state.table).toEqual(["3D", "KC"]);
    expect(state.score[0]).toBe(12);
  });

  it("shows the result when the match is over", () => {
    const end = endOfHand({
      score: [55, 40],
      captured: [SEVEN_CLUBS, ["AS"]],
    }).state;
    const view = charbarg.view(end, "spectator");
    expect(view.phase).toBe("finished");
    expect(view.result).toEqual(charbarg.result(end));
    expect(view.history).toHaveLength(1);
  });
});

describe("Charbarg: a seat that ran out of time", () => {
  const defaultOf = (hand: Card[], table: Card[]) =>
    charbarg.defaultAction(handState({ hands: [hand, ["5D"]], table }), 0);

  it("takes the capture that is worth the most", () => {
    // The four can take the seven of hearts or the seven of clubs.
    expect(defaultOf(["4H", "9S"], ["7H", "7C", "KD"])).toEqual({
      type: "play",
      card: "4H",
      capture: ["7C"],
    });
    // The ace takes the ten of diamonds: 4 points.
    expect(defaultOf(["4H", "AS"], ["7C", "TD"])).toEqual({
      type: "play",
      card: "AS",
      capture: ["TD"],
    });
  });

  it("puts down a card with no points when nothing can be captured", () => {
    expect(defaultOf(["AS", "JD", "9C", "8H"], ["KD"])).toEqual({
      type: "play",
      card: "8H",
      capture: [],
    });
    expect(defaultOf(["AS", "QD", "8H"], [])).toEqual({
      type: "play",
      card: "QD",
      capture: [],
    });
  });

  it("is always a legal action", () => {
    let { state } = newMatch(3, "defaults");
    for (let i = 0; i < 60; i++) {
      const seat = state.turn!;
      const action = charbarg.defaultAction(state, seat);
      expect(charbarg.legalActions(state, seat)).toContainEqual(action);
      state = charbarg.apply(state, seat, action).state;
    }
  });

  it("has no default action for a seat that is not in turn", () => {
    const state = handState({ hands: [["9H"], ["8S"]] });
    expect(() => charbarg.defaultAction(state, 1)).toThrow(IllegalActionError);
    expect(() => charbarg.defaultAction(state, 5)).toThrow(IllegalActionError);
  });
});

describe("Charbarg: pure functions", () => {
  it("does not change the state it is given", () => {
    let state = deepFreeze(newMatch(4, "frozen").state);
    // Three hands of 48 plays each, or the match if it ends before.
    for (let i = 0; i < 144 && charbarg.result(state) === null; i++) {
      const seat = state.turn!;
      charbarg.view(state, seat);
      const action = deepFreeze(charbarg.defaultAction(state, seat));
      state = deepFreeze(charbarg.apply(state, seat, action).state);
    }
    expect(state.handNumber).toBeGreaterThan(1);
  });
});
