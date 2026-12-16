import type { Card, CharbargAction } from "@charbarg/engine";
import { dealMs } from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import {
  sampleFourState,
  sampleGame,
  sampleMessage,
  sampleLevelState,
  sampleNewGame,
  samplePerShodamState,
  sampleStep,
  sampleSurState,
  sampleThreeState,
  sampleTwoState,
  type SampleGame,
} from "../../../src/sample/charbarg/game.ts";
import {
  bySide,
  CAPTURE_HOLD_MS,
  capturesOf,
  COUNT_MS,
  framesFor,
  LAST_CARD_HOLD_MS,
  mayStop,
  nowLine,
  sheetRows,
  sidesOf,
  STOP_MS,
  stopsWith,
  surOf,
  timedOutPlay,
  type CharbargGameMessage,
  type TableFrame,
} from "../../../src/screens/table/charbarg/charbargTable.ts";

const play = (card: Card, ...capture: Card[]): CharbargAction => ({
  type: "play",
  card,
  capture,
});
/** The message for a viewer, and the message of the step before it. */
function step(
  game: SampleGame,
  seat: number,
  action: CharbargAction,
  viewer: number | "spectator" = 0,
) {
  const next = sampleStep(game, seat, action);
  return {
    game: next,
    before: sampleMessage(game, null, viewer),
    message: sampleMessage(next, null, viewer),
  };
}
const live = (message: CharbargGameMessage): TableFrame =>
  framesFor(null, message).at(-1)!;

describe("the sides of a match", () => {
  test("two teams: mine first, with my seat before my partner", () => {
    const view = sampleMessage(sampleGame(sampleFourState()), null, 3).view;
    expect(sidesOf(view)).toEqual([
      { side: 1, seats: [3, 1], mine: true },
      { side: 0, seats: [0, 2], mine: false },
    ]);
    // The match points of the engine are side 0 first: 23 to 22.
    expect(bySide(view, view.score)).toEqual([22, 23]);
  });

  test("three players: each alone, in play order from me", () => {
    const view = sampleMessage(sampleGame(sampleThreeState()), null, 1).view;
    expect(sidesOf(view).map((side) => side.seats)).toEqual([[1], [2], [0]]);
    expect(sidesOf(view).map((side) => side.mine)).toEqual([
      true,
      false,
      false,
    ]);
  });

  test("a person who watches has no side of their own", () => {
    const view = sampleMessage(
      sampleGame(sampleTwoState()),
      null,
      "spectator",
    ).view;
    expect(sidesOf(view)).toEqual([
      { side: 0, seats: [0], mine: false },
      { side: 1, seats: [1], mine: false },
    ]);
  });
});

describe("what a card of my hand can take", () => {
  const view = sampleMessage(sampleGame(sampleFourState()), null).view;

  test("a number card takes the groups that add up to 11 with it", () => {
    expect(capturesOf(view, "4C")).toEqual([["7S"], ["5D", "2C"]]);
  });

  test("a card that takes nothing stays on the table", () => {
    expect(capturesOf(view, "QD")).toEqual([]);
  });

  test("a jack takes all but the king", () => {
    expect(capturesOf(view, "JH")).toEqual([["7S", "5D", "2C", "4H"]]);
  });

  test("when I may say per shodam, each way to capture is still there once", () => {
    // My team has 61 points and more in its pile: every play of mine is
    // in the legal actions twice, once with "per shodam".
    const state = sampleFourState();
    state.score = [61, 22];
    const close = sampleMessage(sampleGame(state), null).view;
    expect(close.legalActions.some((action) => action.perShodam)).toBe(true);
    expect(capturesOf(close, "4C")).toEqual([["7S"], ["5D", "2C"]]);
    expect(capturesOf(close, "QD")).toEqual([]);
    expect(capturesOf(close, "JH")).toEqual([["7S", "5D", "2C", "4H"]]);
  });

  test("a card I do not hold, and any card when it is not my turn, give nothing", () => {
    expect(capturesOf(view, "AS")).toBeNull();
    const theirs = sampleMessage(sampleGame(sampleFourState()), null, 1).view;
    expect(capturesOf(theirs, theirs.hand[0]!)).toBeNull();
  });
});

describe("the pictures of a step", () => {
  test("the first message is one live picture", () => {
    const frames = framesFor(
      null,
      sampleMessage(sampleGame(sampleFourState()), 20),
    );
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ live: true, holdMs: 0, taking: null });
  });

  test("a capture is held: my card lies beside the cards it takes", () => {
    const { before, message } = step(
      sampleGame(sampleFourState()),
      0,
      play("4C", "5D", "2C"),
    );
    const [held, now] = framesFor(before.view, message);
    expect(held).toMatchObject({ live: false, holdMs: CAPTURE_HOLD_MS });
    expect(held!.taking).toMatchObject({ card: "4C", captured: ["5D", "2C"] });
    expect(held!.view.table).toEqual(["7S", "5D", "KH", "2C", "4H", "4C"]);
    // The card left my hand, and nobody can act on a held picture.
    expect(held!.view.hand).toEqual(["QD", "9S", "JH"]);
    expect(held!.view.cardCounts).toEqual([3, 4, 4, 4]);
    expect(held!.view.legalActions).toEqual([]);
    expect(held!.view.turn).toBeNull();
    // Then the game as it is now: the cards are gone, the side won 3.
    expect(now).toMatchObject({ live: true, holdMs: 0, taking: null });
    expect(now!.view.table).toEqual(["7S", "KH", "4H"]);
    expect(now!.view.capturedCounts).toEqual([12, 6]);
    expect(now!.fresh).toBeNull();
  });

  test("a card that takes nothing is laid at once and slides in", () => {
    const { before, message } = step(
      sampleGame(sampleFourState()),
      0,
      play("QD"),
    );
    const frames = framesFor(before.view, message);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ live: true, fresh: "QD" });
    expect(frames[0]!.view.table.at(-1)).toBe("QD");
  });

  test("another player's capture does not touch my hand", () => {
    const first = sampleStep(sampleGame(sampleFourState()), 0, play("QD"));
    const action = first.state.hands[1]!.map((card) => ({
      card,
      view: sampleMessage(first, null, 1).view,
    })).flatMap(({ card, view }) =>
      (capturesOf(view, card) ?? []).map((capture) => play(card, ...capture)),
    )[0];
    // The cards of the sample give seat 1 at least one capture.
    expect(action).toBeDefined();
    const { before, message } = step(first, 1, action!);
    const [held] = framesFor(before.view, message);
    expect(held!.taking!.seat).toBe(1);
    expect(held!.view.hand).toEqual(["4C", "9S", "JH"]);
    expect(held!.view.cardCounts).toEqual([3, 3, 4, 4]);
  });

  test("a sur shows on the empty table once the capture was seen", () => {
    const { before, message } = step(
      sampleGame(sampleSurState()),
      0,
      play("AC", "6D", "4S"),
    );
    const [held, now] = framesFor(before.view, message);
    expect(surOf(held!)).toBeNull();
    expect(surOf(now!)).toMatchObject({ seat: 0, sur: "scored" });
    expect(now!.view.surs).toEqual([1, 0]);
  });

  test("a jack that clears the table is no sur", () => {
    const state = sampleSurState();
    state.hands[0] = ["JH", "QD", "9S"];
    // The jack of hearts was among the other cards: swap it out.
    for (const pile of [
      ...state.hands.slice(1),
      ...state.captured,
      state.stock,
    ]) {
      const at = pile.indexOf("JH");
      if (at >= 0) pile[at] = "AC";
    }
    const { before, message } = step(
      sampleGame(state),
      0,
      play("JH", "6D", "4S"),
    );
    const frames = framesFor(before.view, message);
    expect(frames.every((frame) => surOf(frame) === null)).toBe(true);
  });
});

/** Plays a whole hand with the safe action of the rules for every seat. */
function playHand(seatCount: number, viewer: number | "spectator") {
  let game = sampleNewGame("g", seatCount, "a fixed seed");
  const steps: { before: CharbargGameMessage; message: CharbargGameMessage }[] =
    [];
  while (game.state.handNumber === 1 && game.state.phase === "play") {
    const seat = game.state.turn!;
    const mine = sampleMessage(game, null, seat).view;
    const made = step(game, seat, mine.legalActions[0]!, viewer);
    steps.push(made);
    game = made.game;
  }
  return { game, steps };
}

describe("the end of a hand", () => {
  test.each([2, 3, 4])(
    "with %i seats: the last card, then the count, then the new hand",
    (seatCount) => {
      const { game, steps } = playHand(seatCount, 0);
      const { before, message } = steps.at(-1)!;
      const frames = framesFor(before.view, message);
      const count = frames.at(-3)!;
      const deal = frames.at(-2)!;
      const now = frames.at(-1)!;
      expect(frames[0]!.holdMs).toBeOneOf([CAPTURE_HOLD_MS, LAST_CARD_HOLD_MS]);
      expect(count).toMatchObject({ live: false, holdMs: COUNT_MS });
      expect(count.count!.hand.handNumber).toBe(1);
      expect(count.count!.next).toBe(true);
      // The cloth under the count is cleared and has the final numbers.
      expect(count.view.table).toEqual([]);
      expect(count.view.hand).toEqual([]);
      expect(count.view.stockCount).toBe(0);
      expect(count.view.score).toEqual(game.state.score);
      // Every card of the deck was won by a side.
      expect(count.view.capturedCounts.reduce((a, b) => a + b, 0)).toBe(52);
      // The hand is on the score sheet while the count shows.
      expect(sheetRows(count.view)).toHaveLength(1);
      // Then the deal of the next hand: 4 cards to each seat in one
      // round, the seat after the dealer first, and 4 to the table.
      expect(deal).toMatchObject({
        live: false,
        holdMs: dealMs(1),
        count: null,
        last: null,
      });
      expect(deal.dealing).toMatchObject({
        firstSeat: (now.view.dealer + 1) % seatCount,
        seats: seatCount,
        rounds: [4],
        middle: 4,
      });
      expect(Object.keys(deal.dealing!.mine)).toHaveLength(4);
      // Then the next hand: four new cards each, and it is live.
      expect(now).toMatchObject({ live: true, count: null, last: null });
      expect(now.dealing).toBeUndefined();
      expect(now.view.handNumber).toBe(2);
      expect(now.view.hand).toHaveLength(4);
    },
  );

  test("the count says who took the cards that were left", () => {
    const { steps } = playHand(4, "spectator");
    const { before, message } = steps.at(-1)!;
    const taken = message.events.find((event) => event.type === "tableTaken");
    const count = framesFor(before.view, message).at(-3)!.count!;
    if (taken) {
      expect(count.taken).toMatchObject({
        seat: taken.seat,
        cards: taken.cards.length,
        lastCapture: true,
      });
    } else {
      expect(count.taken).toBeNull();
    }
  });
});

describe("the hands are empty in the middle of a hand", () => {
  test("four new cards go to each seat after what the last card did, and nothing goes to the table", () => {
    const { steps } = playHand(4, 0);
    const dealtAgain = steps.filter(({ message }) => {
      const types = message.events.map((event) => event.type);
      return types.includes("dealt") && !types.includes("handStarted");
    });
    expect(dealtAgain.length).toBeGreaterThan(0);
    for (const { before, message } of dealtAgain) {
      const frames = framesFor(before.view, message);
      const deal = frames.at(-2)!;
      const now = frames.at(-1)!;
      expect(deal).toMatchObject({ live: false, holdMs: dealMs(1) });
      expect(deal.dealing).toMatchObject({ rounds: [4], middle: 0 });
      expect(deal.view.hand).toEqual(now.view.hand);
      expect(Object.keys(deal.dealing!.mine)).toHaveLength(4);
      // The card that was played shows before the deal, not after it.
      expect(now).toMatchObject({ live: true, fresh: null });
    }
  });
});

describe("the line beside my name", () => {
  const first = sampleMessage(sampleGame(sampleFourState()), null);

  test("my turn: nothing picked, then a card with the ways it can capture", () => {
    expect(nowLine(live(first), null)).toEqual({ kind: "mine", picked: null });
    expect(nowLine(live(first), "4C")).toEqual({
      kind: "mine",
      picked: { card: "4C", ways: 2 },
    });
    expect(nowLine(live(first), "QD")).toEqual({
      kind: "mine",
      picked: { card: "QD", ways: 0 },
    });
  });

  test("a card that is gone from my hand counts as not picked", () => {
    expect(nowLine(live(first), "AS")).toEqual({ kind: "mine", picked: null });
  });

  test("after my play: what I did, and whose turn it is", () => {
    const { before, message } = step(
      sampleGame(sampleFourState()),
      0,
      play("4C", "7S"),
    );
    const [held, now] = framesFor(before.view, message);
    expect(nowLine(held!, null)).toMatchObject({
      kind: "still",
      last: { seat: 0, captured: ["7S"] },
    });
    expect(nowLine(now!, null)).toMatchObject({
      kind: "other",
      seat: 1,
      last: { seat: 0, card: "4C" },
    });
  });

  test("a person who watches never has a turn", () => {
    const view = sampleMessage(
      sampleGame(sampleFourState()),
      null,
      "spectator",
    );
    expect(nowLine(live(view), null)).toEqual({
      kind: "other",
      seat: 0,
      last: null,
    });
  });
});

describe("the score sheet", () => {
  test("the finished hands, newest first, with my side first", () => {
    const mine = sampleMessage(sampleGame(sampleFourState()), null, 0).view;
    expect(sheetRows(mine)).toEqual([
      {
        number: 2,
        points: [14, 11],
        surs: [1, 0],
        score: [23, 22],
        stoppedBy: null,
      },
      {
        number: 1,
        points: [9, 11],
        surs: [0, 0],
        score: [9, 11],
        stoppedBy: null,
      },
    ]);
    const theirs = sampleMessage(sampleGame(sampleFourState()), null, 1).view;
    expect(sheetRows(theirs)[0]).toEqual({
      number: 2,
      points: [11, 14],
      surs: [0, 1],
      score: [22, 23],
      stoppedBy: null,
    });
  });

  test("a hand that was stopped with per shodam names the seat that said it", () => {
    const stopped = sampleStep(sampleGame(samplePerShodamState()), 0, {
      ...play("4C", "5D", "2C"),
      perShodam: true,
    });
    const [last] = sheetRows(sampleMessage(stopped, null).view);
    expect(last).toEqual({
      number: 5,
      points: [9, 1],
      surs: [0, 0],
      score: [64, 41],
      stoppedBy: 0,
    });
  });
});

describe("per shodam", () => {
  const close = () => sampleMessage(sampleGame(samplePerShodamState()), null);
  const say = (card: Card, ...capture: Card[]): CharbargAction => ({
    ...play(card, ...capture),
    perShodam: true,
  });

  test("I may say it when my side has 62 points for sure, and only on my turn", () => {
    expect(mayStop(close().view)).toBe(true);
    expect(stopsWith(close().view, "QD", [])).toBe(true);
    // The order of the cards I take does not matter.
    expect(stopsWith(close().view, "4C", ["2C", "5D"])).toBe(true);
    expect(stopsWith(close().view, "4C", ["KH"])).toBe(false);
    const far = sampleMessage(sampleGame(sampleFourState()), null).view;
    expect(mayStop(far)).toBe(false);
    expect(stopsWith(far, "QD", [])).toBe(false);
    const theirs = sampleMessage(sampleGame(samplePerShodamState()), null, 1);
    expect(mayStop(theirs.view)).toBe(false);
  });

  test("sometimes only the capture that takes my side to 62 allows it", () => {
    // 53 points, and 7 for sure in the pile: the two of clubs makes 62.
    const state = samplePerShodamState();
    state.score = [53, 40];
    const { view } = sampleMessage(sampleGame(state), null);
    expect(mayStop(view)).toBe(true);
    expect(stopsWith(view, "4C", ["5D", "2C"])).toBe(true);
    expect(stopsWith(view, "4C", ["7S"])).toBe(false);
    expect(stopsWith(view, "QD", [])).toBe(false);
  });

  test("it wins the match: the capture is held, then the count of what each side has, then the end", () => {
    const game = sampleGame(samplePerShodamState());
    const { before, message } = step(game, 0, say("4C", "5D", "2C"));
    const frames = framesFor(before.view, message);
    expect(frames.map((frame) => frame.holdMs)).toEqual([
      CAPTURE_HOLD_MS,
      STOP_MS,
      0,
    ]);
    const [held, counted, end] = frames;
    expect(held!.taking?.captured).toEqual(["5D", "2C"]);
    expect(counted!.live).toBe(false);
    expect(counted!.count).toBeNull();
    expect(counted!.stop).toMatchObject({
      seat: 0,
      card: "4C",
      handNumber: 5,
      score: [64, 41],
      winner: 0,
    });
    expect(counted!.stop!.points.map((side) => side.total)).toEqual([9, 1]);
    // Under the count the match is not over yet, and the cards that are
    // left stay where they are: they count for nobody.
    expect(counted!.view.result).toBeNull();
    expect(counted!.view.table).toEqual(["7S", "KH", "4H"]);
    expect(counted!.view.hand).toEqual(["QD", "9S", "JH"]);
    expect(counted!.view.stockCount).toBe(16);
    expect(counted!.view.score).toEqual([64, 41]);
    expect(end!.live).toBe(true);
    expect(end!.stop).toBeNull();
    expect(end!.view.result).toMatchObject({ winner: 0, stoppedBy: 0 });
    expect(end!.view.table).toEqual(["7S", "KH", "4H"]);
  });

  test("the best sides are level: the count, then the hand goes on and must be played out", () => {
    const game = sampleGame(sampleLevelState());
    const { before, message } = step(game, 1, say("9H"));
    const frames = framesFor(before.view, message);
    // The card took nothing, so no capture is held before the count.
    expect(frames.map((frame) => frame.holdMs)).toEqual([STOP_MS, 0]);
    const [counted, on] = frames;
    expect(counted!.stop).toMatchObject({
      seat: 1,
      card: "9H",
      handNumber: 6,
      score: [62, 62],
      winner: null,
    });
    expect(counted!.view.table).toEqual(["KH", "QS", "9H"]);
    // Nothing was added to the match points.
    expect(on!.view.score).toEqual([52, 53]);
    expect(on!.view.result).toBeNull();
    expect(on!.view.turn).toBe(2);
    expect(on!.view.mustPlayOut).toBe(true);
    expect(on!.live).toBe(true);
    // The line beside my name does not repeat the play under the count.
    expect(nowLine(counted!, null)).toEqual({ kind: "still", last: null });
  });

  test("a card that takes nothing and wins the match is laid on the table first", () => {
    const game = sampleGame(samplePerShodamState());
    const { before, message } = step(game, 0, say("QD"));
    const frames = framesFor(before.view, message);
    expect(frames.map((frame) => frame.holdMs)).toEqual([
      LAST_CARD_HOLD_MS,
      STOP_MS,
      0,
    ]);
    expect(frames[0]!.fresh).toBe("QD");
    expect(frames[1]!.stop?.score).toEqual([62, 41]);
  });

  test("a plain end of a hand has no such count", () => {
    const { view } = close();
    const frames = framesFor(
      view,
      sampleMessage(
        sampleStep(sampleGame(samplePerShodamState()), 0, play("QD")),
        null,
      ),
    );
    expect(frames.every((frame) => frame.stop === null)).toBe(true);
  });
});

describe("a turn that ran out", () => {
  test("the card the game played for the seat, or nothing in a step a player did", () => {
    const game = sampleGame(sampleFourState());
    const late = sampleStep(game, 0, play("QD"), true);
    expect(timedOutPlay(sampleMessage(late, null))).toEqual({
      seat: 0,
      card: "QD",
    });
    expect(
      timedOutPlay(sampleMessage(sampleStep(game, 0, play("QD")), null)),
    ).toBeNull();
  });
});
