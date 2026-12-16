import {
  createRng,
  spades,
  spadesBot,
  standardDeck,
  type SpadesEvent,
  type SpadesState,
} from "@charbarg/engine";
import { dealMs } from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import { sampleMessageOf } from "../../../src/sample/sampleGame.ts";
import {
  sampleSpadesBidding,
  sampleSpadesBlind,
  sampleSpadesHistory,
  sampleSpadesLead,
  sampleSpadesPlay,
} from "../../../src/sample/spades/game.ts";
import {
  HAND_RESULT_MS,
  TRICK_HOLD_MS,
} from "../../../src/screens/table/hokmTable.ts";
import {
  bidChoices,
  biddingOrder,
  framesFor,
  madeBid,
  nilResult,
  playableCards,
  scoreLineOf,
  sheetHands,
  teamCount,
  type SpadesGameMessage,
} from "../../../src/screens/table/spades/spadesTable.ts";

/** The message a seat (or a watcher) gets for a state. */
function message(
  state: SpadesState,
  events: SpadesEvent[] = [],
  viewer: number | "spectator" = 0,
): SpadesGameMessage {
  return sampleMessageOf(
    spades,
    { id: "g", state, seq: 0, events, now: 0 },
    null,
    viewer,
  );
}
const view = (state: SpadesState, viewer: number | "spectator" = 0) =>
  message(state, [], viewer).view;

/** Let the bots play on from a state until `stop` says so. */
function playOn(
  from: SpadesState,
  stop: (events: SpadesEvent[]) => boolean,
): { before: SpadesState; state: SpadesState; events: SpadesEvent[] } {
  let state = from;
  for (let step = 0; step < 400; step++) {
    const [seat] = spades.seatsToAct(state);
    if (seat === undefined) break;
    const action = spadesBot(spades.view(state, seat), createRng(state.rng));
    const next = spades.apply(state, seat, action);
    if (stop(next.events)) return { before: state, ...next };
    state = next.state;
  }
  throw new Error("the game never got there");
}
const has = (type: SpadesEvent["type"]) => (events: SpadesEvent[]) =>
  events.some((event) => event.type === type);

describe("the sample states are states of the real rules", () => {
  test("the deal uses every card once, and the past hands give the score of the design", () => {
    const state = sampleSpadesBidding();
    expect(state.hands.flat().sort()).toEqual(standardDeck().sort());
    expect(state.score).toEqual([204, 185]);
    expect(state.bags).toEqual([4, 5]);
    expect(state.turn).toBe(0);
  });

  test("the hand in play has the numbers of the design", () => {
    const state = sampleSpadesPlay();
    expect(state.tricksWon).toEqual([2, 2, 1, 1]);
    expect(state.spadesBroken).toBe(true);
    // Hearts were led and I hold two hearts.
    expect(playableCards(view(state)).sort()).toEqual(["9H", "KH"]);
  });

  test("a team that is 112 points behind gets its cards face down", () => {
    const state = sampleSpadesBlind();
    expect(state.score).toEqual([-19, 93]);
    expect(view(state).looked).toEqual([false, true, false, true]);
    expect(view(state).hand).toEqual([]);
  });
});

describe("the bidding", () => {
  test("the seat after the dealer bids first", () => {
    // Saman (seat 1) dealt: Nasrin, the bot, me, Saman.
    expect(biddingOrder(view(sampleSpadesBidding()))).toEqual([2, 3, 0, 1]);
  });

  test("what I may bid comes from the legal actions", () => {
    const open = bidChoices(view(sampleSpadesBidding()));
    expect(open.numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(open).toMatchObject({ nil: true, blindNil: false, look: false });

    const blind = bidChoices(view(sampleSpadesBlind()));
    expect(blind).toEqual({
      numbers: [],
      nil: false,
      blindNil: true,
      look: true,
    });
    // A seat whose turn it is not has no choices.
    expect(bidChoices(view(sampleSpadesBidding(), 1)).numbers).toEqual([]);
  });
});

describe("the count of a team", () => {
  const [, , nilHand] = sampleSpadesHistory();

  test("adds the bids in tricks, and names the seats that bid Nil", () => {
    // Hand 3: I bid 5 and won 6, Nasrin bid Nil and won nothing.
    expect(teamCount(0, nilHand!.bids, nilHand!.tricksWon)).toEqual({
      won: 6,
      bid: 5,
      nils: [2],
    });
    expect(teamCount(1, nilHand!.bids, nilHand!.tricksWon)).toEqual({
      won: 7,
      bid: 6,
      nils: [],
    });
  });

  test("a Nil is scored on its own, and its tricks do not help the bid", () => {
    expect(nilResult(2, nilHand!)).toEqual({ made: true, points: 100 });
    const [failed] = sampleSpadesHistory(0, [
      [
        [3, 3, "blindNil", 3],
        [2, 4, 2, 5],
      ],
    ]);
    expect(nilResult(2, failed!)).toEqual({ made: false, points: -200 });
    // I bid 3 and won 2. The 2 tricks of my partner are only bags.
    expect(madeBid(0, failed!)).toBe(false);
    expect(madeBid(1, failed!)).toBe(true);
  });
});

describe("the pictures of a game", () => {
  test("a finished trick stays on the table, then the game goes on", () => {
    const before = sampleSpadesPlay();
    let state = before;
    const events: SpadesEvent[] = [];
    // I follow with the king of hearts, and Saman plays the last card.
    for (const [seat, card] of [
      [0, "KH"],
      [1, "QS"],
    ] as const) {
      const step = spades.apply(state, seat, { type: "playCard", card });
      state = step.state;
      events.push(...step.events);
    }
    const frames = framesFor(message(before), message(state, events));
    expect(frames.map((frame) => [frame.holdMs, frame.live])).toEqual([
      [TRICK_HOLD_MS, false],
      [0, true],
    ]);
    const [held, now] = frames;
    // Saman has no hearts and takes the trick with a spade.
    expect(held!.wonBy).toBe(1);
    expect(held!.view.trick.map((play) => play.card)).toEqual([
      "QH",
      "5H",
      "KH",
      "QS",
    ]);
    expect(held!.view.hand).not.toContain("KH");
    expect(held!.view.tricksWon).toEqual([2, 3, 1, 1]);
    expect(held!.view.legalActions).toEqual([]);
    expect(now!.view.trick).toEqual([]);
  });

  test("the first spade breaks spades on the picture it is played on", () => {
    const before = sampleSpadesLead();
    let state = before;
    const events: SpadesEvent[] = [];
    for (const [seat, card] of [
      [0, "6C"],
      [1, "AC"],
      [2, "4C"],
      [3, "5S"],
    ] as const) {
      const step = spades.apply(state, seat, { type: "playCard", card });
      state = step.state;
      events.push(...step.events);
    }
    const [held] = framesFor(message(before), message(state, events));
    expect(before.spadesBroken).toBe(false);
    expect(held!.view.spadesBroken).toBe(true);
    expect(held!.wonBy).toBe(3);
  });

  test("the end of a hand shows the last trick, then the result, then the next hand", () => {
    const end = playOn(sampleSpadesPlay(), has("handEnded"));
    const frames = framesFor(
      message(end.before),
      message(end.state, end.events),
    );
    expect(frames.map((frame) => [frame.holdMs, frame.live])).toEqual([
      [TRICK_HOLD_MS, false],
      [HAND_RESULT_MS, false],
      // The deal of the next hand: 13 cards as 5, 4 and 4.
      [dealMs(3), false],
      [0, true],
    ]);
    const [, result, deal, next] = frames;
    // The seat after the dealer gets the first packet of each round.
    expect(deal!.dealing).toMatchObject({
      firstSeat: (next!.view.dealer + 1) % 4,
      seats: 4,
      rounds: [5, 4, 4],
      middle: 0,
    });
    expect(deal!.view).toMatchObject({ turn: null, legalActions: [] });
    const summary = end.state.history.at(-1)!;
    expect(result!.handEnded).toMatchObject({ handNumber: 5 });
    // The table of the hand that ended: its bids and tricks stay, the
    // cards are gone, and the bags and the score are the new ones.
    expect(result!.view).toMatchObject({
      phase: "play",
      bids: [4, 4, 3, 2],
      tricksWon: summary.tricksWon,
      hand: [],
      trick: [],
      bags: summary.bags,
      score: summary.score,
      legalActions: [],
    });
    expect(summary.tricksWon.reduce((sum, won) => sum + won, 0)).toBe(13);
    // The next hand is dealt: nobody has bid.
    expect(next!.view).toMatchObject({
      phase: "bidding",
      handNumber: 6,
      bids: [null, null, null, null],
    });
  });

  test("a page that connects starts at the game as it is, also between two hands", () => {
    const end = playOn(sampleSpadesPlay(), has("handEnded"));
    const frames = framesFor(null, message(end.state));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ handEnded: null, holdMs: 0, live: true });
    expect(frames[0]!.view).toMatchObject({ phase: "bidding", handNumber: 6 });
  });

  test("the last hand of a match has no result of its own", () => {
    const end = playOn(
      { ...sampleSpadesPlay(), score: [900, 0] },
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
  test("has only the bags and the match score while the seats bid", () => {
    const [frame] = framesFor(null, message(sampleSpadesBidding()));
    expect(scoreLineOf(frame!)).toEqual({
      sides: [
        { count: null, bags: 4 },
        { count: null, bags: 5 },
      ],
      score: [204, 185],
    });
  });

  test("shows the tricks won and bid of each team in play, my team first", () => {
    const [mine] = framesFor(null, message(sampleSpadesPlay()));
    expect(scoreLineOf(mine!).sides).toEqual([
      { count: { won: 3, bid: 7 }, bags: 4 },
      { count: { won: 3, bid: 6 }, bags: 5 },
    ]);
    // Saman is in the other team.
    const [his] = framesFor(null, message(sampleSpadesPlay(), [], 1));
    expect(scoreLineOf(his!)).toMatchObject({
      sides: [
        { count: { won: 3, bid: 6 }, bags: 5 },
        { count: { won: 3, bid: 7 }, bags: 4 },
      ],
      score: [185, 204],
    });
  });
});

describe("the rows of the score sheet", () => {
  test("are the finished hands, newest first, with a Nil named", () => {
    const rows = sheetHands(view(sampleSpadesPlay()));
    expect(rows.map((row) => row.number)).toEqual([4, 3, 2, 1]);
    expect(rows[1]!.teams).toEqual([
      { won: 6, bid: 5, nil: true, points: 151 },
      { won: 7, bid: 6, nil: false, points: 61 },
    ]);
    expect(rows[2]!.teams[0]).toEqual({
      won: 7,
      bid: 8,
      nil: false,
      points: -80,
    });
  });

  test("are turned so that my team comes first", () => {
    const rows = sheetHands(view(sampleSpadesPlay(), 3));
    expect(rows[2]!.teams.map((team) => team.points)).toEqual([42, -80]);
  });

  test("the hand whose result shows is the first row", () => {
    const end = playOn(sampleSpadesPlay(), has("handEnded"));
    const frames = framesFor(
      message(end.before),
      message(end.state, end.events),
    );
    const result = frames[1]!;
    expect(
      sheetHands(result.view, result.handEnded).map((row) => row.number),
    ).toEqual([5, 4, 3, 2, 1]);
  });
});
