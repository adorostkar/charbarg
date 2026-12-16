import {
  createRng,
  scoreShelemHand,
  shelem,
  shelemBot,
  standardDeck,
  type ShelemEvent,
  type ShelemHandSummary,
  type ShelemState,
} from "@charbarg/engine";
import { dealMs, SHELEM_ALL_PASSED, trumpSceneMs } from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import { sampleMessageOf } from "../../../src/sample/sampleGame.ts";
import {
  SAMPLE_WIDOW,
  sampleShelemBidding,
  sampleShelemDeal,
  sampleShelemLastCall,
  sampleShelemLead,
  sampleShelemPlay,
  sampleShelemWidow,
} from "../../../src/sample/shelem/game.ts";
import {
  HAND_RESULT_MS,
  TRICK_HOLD_MS,
} from "../../../src/screens/table/hokmTable.ts";
import {
  bidChoices,
  callRows,
  discardChoice,
  framesFor,
  penaltyTimes,
  playableCards,
  scoreLineOf,
  sheetHands,
  trickWorth,
  widowCards,
  type ShelemGameMessage,
} from "../../../src/screens/table/shelem/shelemTable.ts";

/** The message a seat (or a watcher) gets for a state. */
function message(
  state: ShelemState,
  events: ShelemEvent[] = [],
  viewer: number | "spectator" = 0,
): ShelemGameMessage {
  return sampleMessageOf(
    shelem,
    { id: "g", state, seq: 0, events, now: 0 },
    null,
    viewer,
  );
}
const view = (state: ShelemState, viewer: number | "spectator" = 0) =>
  message(state, [], viewer).view;

/** Let the bots play on from a state until `stop` says so. */
function playOn(
  from: ShelemState,
  stop: (events: ShelemEvent[]) => boolean,
): { before: ShelemState; state: ShelemState; events: ShelemEvent[] } {
  let state = from;
  for (let step = 0; step < 400; step++) {
    const [seat] = shelem.seatsToAct(state);
    if (seat === undefined) break;
    const action = shelemBot(shelem.view(state, seat), createRng(state.rng));
    const next = shelem.apply(state, seat, action);
    if (stop(next.events)) return { before: state, ...next };
    state = next.state;
  }
  throw new Error("the game never got there");
}
const has = (type: ShelemEvent["type"]) => (events: ShelemEvent[]) =>
  events.some((event) => event.type === type);

describe("the sample states are states of the real rules", () => {
  test("the deal uses every card once", () => {
    const deal = sampleShelemDeal();
    expect([...deal.hands.flat(), ...deal.widow].sort()).toEqual(
      standardDeck().sort(),
    );
  });

  test("the hand in play has the numbers of the design", () => {
    const state = sampleShelemPlay();
    expect(state.trickPoints).toEqual([60, 25]);
    expect(state.turn).toBe(0);
    expect(state.trump).toBe("H");
    expect(state.bid).toBe(120);
    // Clubs were led and I hold one club.
    expect(playableCards(view(state))).toEqual(["KC"]);
    expect(trickWorth(state.trick)).toBe(25);
  });
});

describe("the bidding pad", () => {
  test("has a row for each seat in calling order, with the highest bid marked", () => {
    const rows = callRows(view(sampleShelemBidding()));
    // I am the dealer, so Roya (seat 1) called first.
    expect(rows.map((row) => row.seat)).toEqual([1, 2, 3, 0]);
    expect(rows.map((row) => row.calls.map((one) => one.call))).toEqual([
      [100, 115],
      [105, "pass"],
      ["pass"],
      [110],
    ]);
    expect(rows.map((row) => row.out)).toEqual([false, true, true, false]);
    expect(rows.map((row) => row.turn)).toEqual([false, false, false, true]);
    expect(rows[0]!.calls.map((one) => one.highest)).toEqual([false, true]);
    expect(rows[3]!.calls[0]!.highest).toBe(false);
  });
});

describe("what I may call comes from the legal actions", () => {
  test("a bid must be higher than the highest one", () => {
    const choices = bidChoices(view(sampleShelemBidding()));
    expect(choices.numbers[0]).toBe(120);
    expect(choices.numbers.at(-1)).toBe(165);
    expect(choices).toMatchObject({
      pass: true,
      shelem: true,
      blindShelem: true,
    });
  });

  test("the seat before the dealer may pass too when nobody has bid", () => {
    let state = sampleShelemDeal();
    for (const seat of [1, 2]) {
      state = shelem.apply(state, seat, { type: "pass" }).state;
    }
    const choices = bidChoices(view(state, 3));
    expect(choices.pass).toBe(true);
    expect(choices.numbers[0]).toBe(90);
  });

  test("a seat whose turn it is not has no choices", () => {
    expect(bidChoices(view(sampleShelemBidding(), 1))).toEqual({
      numbers: [],
      pass: false,
      shelem: false,
      blindShelem: false,
    });
  });
});

describe("the 4 cards", () => {
  test("the declarer must put 4 of 16 cards down, and sees which came from the 4 cards", () => {
    const mine = view(sampleShelemWidow());
    expect(discardChoice(mine)).toMatchObject({ count: 4 });
    expect(discardChoice(mine)!.from).toHaveLength(16);
    expect(widowCards(mine)).toEqual(SAMPLE_WIDOW);
  });

  test("the others get no such cards", () => {
    const theirs = view(sampleShelemWidow(), 1);
    expect(discardChoice(theirs)).toBeNull();
    expect(widowCards(theirs)).toEqual([]);
    expect(widowCards(view(sampleShelemWidow(), "spectator"))).toEqual([]);
  });
});

describe("how many times a failed bid counts", () => {
  const hand = (defenderPoints: number, triplePenalty = true) => {
    const { success, points } = scoreShelemHand({
      declarerTeam: 1,
      bid: 120,
      defenderPoints,
      totals: [0, 0],
      rules: { strictMode: false, triplePenalty },
    });
    return { declarer: 1, bid: 120, success, points } as ShelemHandSummary;
  };

  test("it is read from the points the server gave", () => {
    expect(penaltyTimes(hand(40))).toBe(1);
    expect(penaltyTimes(hand(60))).toBe(1);
    expect(penaltyTimes(hand(85))).toBe(2);
    expect(penaltyTimes(hand(125))).toBe(3);
    // The table option: double at most.
    expect(penaltyTimes(hand(125, false))).toBe(2);
  });
});

describe("the pictures of a game", () => {
  test("a finished trick stays on the table, then the game goes on", () => {
    const before = sampleShelemPlay();
    const step = shelem.apply(before, 0, { type: "playCard", card: "KC" });
    const frames = framesFor(message(before), message(step.state, step.events));
    expect(frames.map((frame) => [frame.holdMs, frame.live])).toEqual([
      [TRICK_HOLD_MS, false],
      [0, true],
    ]);
    const [held, now] = frames;
    // Kaveh played the ace of clubs: he takes the trick of 25 points.
    expect(held!.wonBy).toBe(2);
    expect(held!.view.trick.map((play) => play.card)).toEqual([
      "TC",
      "AC",
      "4C",
      "KC",
    ]);
    expect(held!.view.hand).not.toContain("KC");
    expect(held!.view.trickPoints).toEqual([85, 25]);
    expect(held!.view.legalActions).toEqual([]);
    expect(now!.view.trick).toEqual([]);
    expect(now!.wonBy).toBeNull();
  });

  test("a card that does not end a trick slides in on the live picture", () => {
    // I led the ace of hearts. The next seat plays the second card.
    const led = shelem.apply(sampleShelemLead(), 0, {
      type: "playCard",
      card: "AH",
    }).state;
    const next = led.turn!;
    const card = shelem
      .view(led, next)
      .legalActions.find((action) => action.type === "playCard")!;
    const step = shelem.apply(led, next, card);
    const frames = framesFor(message(led), message(step.state, step.events));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ fresh: true, live: true, wonBy: null });
  });

  test("the first card of a hand makes the trump: the card lands, the suit is held large, then it goes to the corner", () => {
    const before = sampleShelemLead();
    const step = shelem.apply(before, 0, { type: "playCard", card: "AH" });
    const frames = framesFor(message(before), message(step.state, step.events));
    expect(
      frames.map((frame) => [frame.live, frame.fresh, frame.trumpScene?.stage]),
    ).toEqual([
      [false, true, undefined],
      [false, false, "shown"],
      [false, false, "move"],
      [true, false, undefined],
    ]);
    expect(frames[1]!.trumpScene).toEqual({
      seat: 0,
      suit: "H",
      stage: "shown",
    });
    // The three held pictures take as long as the server waits.
    expect(frames.reduce((sum, frame) => sum + frame.holdMs, 0)).toBe(
      trumpSceneMs(),
    );
    // My first card made the trump, and lies on the table in every picture.
    for (const frame of frames) {
      expect(frame.view.trump).toBe("H");
      expect(frame.view.trick).toHaveLength(1);
    }
    // A page that connects gets no events, and no scene.
    expect(framesFor(null, message(step.state))).toHaveLength(1);
  });

  test("the end of a hand shows the last trick, then the result, then the next hand", () => {
    const end = playOn(sampleShelemPlay(), has("handEnded"));
    const frames = framesFor(
      message(end.before),
      message(end.state, end.events),
    );
    expect(frames.map((frame) => [frame.holdMs, frame.live])).toEqual([
      [TRICK_HOLD_MS, false],
      [HAND_RESULT_MS, false],
      // The deal of the next hand: 12 cards as 4, 4 and 4.
      [dealMs(3), false],
      [0, true],
    ]);
    const [, result, deal, next] = frames;
    // The seat after the dealer gets the first packet of each round, and
    // 4 cards go to the middle.
    expect(deal!.dealing).toMatchObject({
      firstSeat: (next!.view.dealer + 1) % 4,
      seats: 4,
      rounds: [4, 4, 4],
      middle: 4,
    });
    expect(Object.keys(deal!.dealing!.mine)).toHaveLength(12);
    expect(deal!.view).toMatchObject({ turn: null, legalActions: [] });
    const summary = end.state.history.at(-1)!;
    expect(result!.handEnded).toMatchObject({ handNumber: 6, declarer: 0 });
    // The table of the hand that ended: its declarer, bid and trump stay,
    // the cards are gone, and the points are the final ones of the hand.
    expect(result!.view).toMatchObject({
      declarer: 0,
      bid: 120,
      trump: "H",
      hand: [],
      trick: [],
      trickPoints: summary.made,
      score: summary.score,
      legalActions: [],
    });
    expect(summary.made[0] + summary.made[1]).toBe(165);
    // The next hand is dealt: the bidding starts again.
    expect(next!.view).toMatchObject({ phase: "bidding", handNumber: 7 });
    expect(next!.view.declarer).toBeNull();
    expect(next!.view.hand).toHaveLength(12);
  });

  test("all three before the dealer pass: the three passes, then the words, then the new deal", () => {
    const last = sampleShelemLastCall();
    const step = shelem.apply(last, 3, { type: "pass" });
    expect(step.events.map((event) => event.type)).toEqual([
      "passed",
      "allPassed",
      "dealt",
    ]);
    // I am the dealer. I was not asked.
    expect(view(last).dealer).toBe(0);
    const frames = framesFor(message(last), message(step.state, step.events));
    expect(frames).toHaveLength(4);
    const [calls, note, deal, next] = frames;

    // First the bidding that just ended, with the third pass on it, on
    // the old cards. The dealer has no call. Nobody can act.
    expect(calls).toMatchObject({
      allPassed: "calls",
      holdMs: SHELEM_ALL_PASSED.callsMs,
      live: false,
    });
    expect(calls!.view.bidding).toEqual([
      { seat: 1, bid: "pass" },
      { seat: 2, bid: "pass" },
      { seat: 3, bid: "pass" },
    ]);
    expect(callRows(calls!.view).map((row) => row.calls.length)).toEqual([
      1, 1, 1, 0,
    ]);
    expect(calls!.view.hand).toEqual(view(last).hand);
    expect(calls!.view).toMatchObject({ turn: null, legalActions: [] });

    // Then the words. The cards are gathered: nobody holds any.
    expect(note).toMatchObject({
      allPassed: "note",
      holdMs: SHELEM_ALL_PASSED.noteMs,
      live: false,
    });
    expect(note!.view.hand).toEqual([]);
    expect(note!.view.cardCounts).toEqual([0, 0, 0, 0]);
    expect(note!.view).toMatchObject({ turn: null, legalActions: [] });

    // Then the new cards are dealt, by the same dealer.
    expect(deal).toMatchObject({
      allPassed: null,
      holdMs: dealMs(3),
      live: false,
    });
    expect(deal!.dealing).toMatchObject({ firstSeat: 1, rounds: [4, 4, 4] });
    expect(deal!.view.hand).toEqual(next!.view.hand);
    expect(deal!.view.hand).not.toEqual(view(last).hand);

    // Then the same hand, dealt again by the same dealer: nobody has
    // called, and the seat after the dealer calls first.
    expect(next).toMatchObject({ allPassed: null, holdMs: 0, live: true });
    expect(next!.view).toMatchObject({
      phase: "bidding",
      handNumber: view(last).handNumber,
      dealer: view(last).dealer,
      redeals: 1,
      bidding: [],
      turn: 1,
      score: view(last).score,
    });
    expect(next!.view.history).toEqual(view(last).history);
  });

  test("a page that did not see the bidding gets the words and the new deal", () => {
    const step = shelem.apply(sampleShelemLastCall(), 3, { type: "pass" });
    const frames = framesFor(null, message(step.state, step.events));
    expect(
      frames.map((frame) => [frame.allPassed, frame.dealing !== undefined]),
    ).toEqual([
      ["note", false],
      [null, true],
      [null, false],
    ]);
  });

  test("a pass that does not end the bidding is no moment of its own", () => {
    const before = sampleShelemDeal();
    const step = shelem.apply(before, 1, { type: "pass" });
    const frames = framesFor(message(before), message(step.state, step.events));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ allPassed: null, live: true });
  });

  test("a page that connects starts at the game as it is, also between two hands", () => {
    const end = playOn(sampleShelemPlay(), has("handEnded"));
    const frames = framesFor(null, message(end.state));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ handEnded: null, holdMs: 0, live: true });
    expect(frames[0]!.view).toMatchObject({ phase: "bidding", handNumber: 7 });
  });

  test("the last hand of a match has no result of its own", () => {
    const end = playOn(
      { ...sampleShelemPlay(), score: [2000, 0] },
      has("matchEnded"),
    );
    const frames = framesFor(
      message(end.before),
      message(end.state, end.events),
    );
    expect(frames.map((frame) => frame.handEnded)).toEqual([null, null]);
    expect(frames.at(-1)!.view.result).toMatchObject({ winner: 0 });
  });
});

describe("the score line", () => {
  test("shows no hand points before play", () => {
    const [frame] = framesFor(null, message(sampleShelemBidding()));
    expect(scoreLineOf(frame!)).toEqual({
      handPoints: null,
      bid: null,
      score: [480, 130],
    });
  });

  test("shows the points of the hand, and the bid with the team that made it", () => {
    const [mine] = framesFor(null, message(sampleShelemPlay()));
    expect(scoreLineOf(mine!)).toEqual({
      handPoints: [60, 25],
      bid: { ours: true, points: 120 },
      score: [480, 130],
    });
    // Roya is in the other team: for her "We" comes first too.
    const [hers] = framesFor(null, message(sampleShelemPlay(), [], 1));
    expect(scoreLineOf(hers!)).toEqual({
      handPoints: [25, 60],
      bid: { ours: false, points: 120 },
      score: [130, 480],
    });
  });
});

describe("the rows of the score sheet", () => {
  test("are newest first, and the hand in play has no points yet", () => {
    const rows = sheetHands(view(sampleShelemPlay()));
    expect(rows.map((row) => row.number)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(rows[0]).toEqual({
      number: 6,
      declarer: 0,
      bid: 120,
      trump: "H",
      points: null,
    });
    expect(rows[2]).toMatchObject({
      declarer: 1,
      bid: 120,
      points: [70, -120],
    });
  });

  test("a hand gets its row when the bidding is over", () => {
    expect(sheetHands(view(sampleShelemBidding()))).toHaveLength(5);
    expect(sheetHands(view(sampleShelemWidow()))[0]).toMatchObject({
      number: 6,
      trump: null,
      points: null,
    });
  });

  test("are turned so that my team comes first", () => {
    const rows = sheetHands(view(sampleShelemPlay(), 1));
    expect(rows[2]!.points).toEqual([-120, 70]);
  });

  test("the hand whose result shows is a finished row", () => {
    const end = playOn(sampleShelemPlay(), has("handEnded"));
    const frames = framesFor(
      message(end.before),
      message(end.state, end.events),
    );
    const result = frames[1]!;
    const rows = sheetHands(result.view, result.handEnded);
    expect(rows.map((row) => row.number)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(rows[0]!.points).not.toBeNull();
  });
});
