import { hokm, type HokmState } from "@charbarg/engine";
import {
  dealMs,
  HAKEM_SEARCH,
  hakemSearchMs,
  TRUMP_SCENE,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  sampleFirstHand,
  sampleHokmState,
  sampleMessage,
} from "../../src/sample/hokm.ts";
import {
  secondsLeft,
  seatAt,
  sideOf,
  sidesFor,
  sortHand,
} from "../../src/screens/table/common.ts";
import { FramePlayer } from "../../src/screens/table/FramePlayer.ts";
import {
  framesFor,
  HAND_RESULT_MS,
  playableCards,
  hokmSeat,
  hokmSide,
  sheetHands,
  TRICK_HOLD_MS,
  turnLine,
  type HokmGameMessage,
  type TableFrame,
} from "../../src/screens/table/hokmTable.ts";

/** The pictures of a step of a Hokm game, as the screen makes them. */
const hokmFrames = (before: HokmGameMessage | null, message: HokmGameMessage) =>
  framesFor(before?.view ?? null, message);

const NAMES = ["Ali", "Babak", "Shirin", "Mina"];
const nameOf = (seat: number) => NAMES[seat]!;

/** The message for seat 0 after a list of plays, from the sample state. */
function messagesAfter(
  ...plays: [seat: number, card: string][]
): HokmGameMessage[] {
  let state: HokmState = sampleHokmState();
  const messages = [
    sampleMessage({ id: "g", state, seq: 0, events: [], now: 0 }, 20),
  ];
  plays.forEach(([seat, card], index) => {
    const step = hokm.apply(state, seat, {
      type: "playCard",
      card: card as "AC",
    });
    state = step.state;
    messages.push(
      sampleMessage({ id: "g", ...step, seq: index + 1, now: 0 }, 20),
    );
  });
  return messages;
}
const live = (message: HokmGameMessage): TableFrame =>
  framesFor(null, message).at(-1)!;

describe("where the seats are drawn", () => {
  test("I am at the bottom, and the next seat is on my right", () => {
    expect([0, 1, 2, 3].map((seat) => hokmSide(seat, 0))).toEqual([
      "s",
      "e",
      "n",
      "w",
    ]);
    // Seen from seat 2, seat 3 plays next and sits on the right.
    expect([0, 1, 2, 3].map((seat) => hokmSide(seat, 2))).toEqual([
      "n",
      "w",
      "s",
      "e",
    ]);
    expect(hokmSeat("n", 3)).toBe(1);
    expect(hokmSeat("e", 3)).toBe(0);
  });
});

describe("my hand", () => {
  const [start] = messagesAfter();

  test("is shown by suit, high cards first", () => {
    expect(sortHand(start!.view.hand)).toEqual([
      "KS",
      "9S",
      "QH",
      "5H",
      "AC",
      "7C",
      "JD",
      "6D",
    ]);
  });

  test("the cards I may play come from the legal actions", () => {
    // Clubs were led, and I hold two clubs.
    expect(playableCards(start!.view).sort()).toEqual(["7C", "AC"]);
  });
});

describe("the turn line", () => {
  const text = (frame: TableFrame) => turnLine(frame, nameOf);

  test("says what I must do on my turn", () => {
    const [start, , led] = messagesAfter([0, "7C"], [2, "AS"]);
    expect(text(live(start!))).toEqual({
      main: ["yourTurn"],
      hint: ["follow", "C"],
    });
    // Shirin won the trick with the king and led a spade. Mina is next.
    expect(text(live(led!))).toEqual({
      main: ["turnOf", "Mina"],
      hint: null,
    });
  });

  test("I may lead any card, and play any card when I cannot follow", () => {
    const [start, mine] = messagesAfter([0, "AC"]);
    expect(text(live(mine!))).toEqual({
      main: ["yourTurn"],
      hint: ["leadAny"],
    });
    const noClubs: TableFrame = {
      ...live(start!),
      view: { ...start!.view, hand: ["KS", "QH"] },
    };
    expect(text(noClubs).hint).toEqual(["anyCard", "C"]);
  });

  test("names the winner while a trick is held", () => {
    const [start, mine] = messagesAfter([0, "7C"]);
    expect(text(framesFor(start!.view, mine!)[0]!).main).toEqual([
      "takes",
      "Shirin",
    ]);
    const [, won] = messagesAfter([0, "AC"]);
    expect(text(framesFor(start!.view, won!)[0]!).main).toEqual(["youTake"]);
  });
});

describe("the pictures for a new message", () => {
  const [start, won] = messagesAfter([0, "AC"]);

  test("the first message is one live picture", () => {
    expect(framesFor(null, start!)).toEqual([
      {
        view: start!.view,
        deal: null,
        wonBy: null,
        fresh: false,
        handEnded: null,
        nextHakem: null,
        holdMs: 0,
        live: true,
      },
    ]);
  });

  test("a trick that ends is first held on the table, then the game moves on", () => {
    const [held, next] = framesFor(start!.view, won!);
    expect(held!.live).toBe(false);
    expect(held!.wonBy).toBe(0);
    expect(held!.view.trick.map((play) => play.card)).toEqual([
      "TC",
      "KC",
      "4C",
      "AC",
    ]);
    // My card is on the table, not in my hand. Nobody can act.
    expect(held!.view.hand).not.toContain("AC");
    expect(held!.view.cardCounts).toEqual([7, 7, 7, 7]);
    expect(held!.view.legalActions).toEqual([]);
    // The tally changes only when the trick is taken away.
    expect(held!.view.tricksWon).toEqual([3, 2]);

    expect(next).toMatchObject({ wonBy: null, live: true, fresh: false });
    expect(next!.view.tricksWon).toEqual([4, 2]);
    expect(next!.view.trick).toEqual([]);
  });

  test("a card that does not end the trick slides in on the live picture", () => {
    const [, , led] = messagesAfter([0, "AC"], [0, "KS"]);
    const frames = framesFor(won!.view, led!);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ fresh: true, live: true, wonBy: null });
  });

  test("a trump that is chosen is held large in the middle, then on its way to the corner", () => {
    const before = sampleFirstHand(1, ["KS", "9S", "QH", "5H", "AC"]);
    const step = hokm.apply(before, 1, { type: "chooseTrump", suit: "S" });
    const message = sampleMessage({ id: "g", ...step, seq: 1, now: 0 }, 20);
    const frames = framesFor(hokm.view(before, 0), message);
    expect(
      frames.map((frame) => [frame.holdMs, frame.live, frame.trumpScene]),
    ).toEqual([
      [TRUMP_SCENE.shownMs, false, { seat: 1, suit: "S", stage: "shown" }],
      [TRUMP_SCENE.moveMs, false, { seat: 1, suit: "S", stage: "move" }],
      // Then the other 8 cards are dealt, 4 and 4: two rounds.
      [dealMs(2), false, undefined],
      [0, true, undefined],
    ]);
    // During the scene I hold my first five cards, and every seat has
    // five. Nobody can act on a held picture.
    expect(frames[0]!.view.hand).toEqual(["KS", "9S", "QH", "5H", "AC"]);
    expect(frames[0]!.view.cardCounts).toEqual([5, 5, 5, 5]);
    expect(frames[0]!.view.legalActions).toEqual([]);
    expect(frames[0]!.view.turn).toBeNull();
    // The deal is the last thing of the step: the Hakem gets the first
    // packet of each round, and my 8 new cards come 4 and 4.
    const deal = frames[2]!;
    expect(deal.dealing).toMatchObject({
      firstSeat: 1,
      seats: 4,
      rounds: [4, 4],
      middle: 0,
    });
    expect(deal.view.hand).toHaveLength(13);
    expect(deal.view.turn).toBeNull();
    const rounds = deal.view.hand.map((card) => deal.dealing!.mine[card]);
    expect(rounds.filter((round) => round === undefined)).toHaveLength(5);
    expect(rounds.filter((round) => round === 0)).toHaveLength(4);
    expect(rounds.filter((round) => round === 1)).toHaveLength(4);
    expect(frames[3]!.view.turn).toBe(1);
    expect(frames[3]!.dealing).toBeUndefined();
    // A page that connects gets no events, and no scene.
    expect(framesFor(null, { ...message, events: [] })).toHaveLength(1);
  });

  test("the end of a hand holds the result before the next hand shows", () => {
    const ended: HokmGameMessage = {
      ...won!,
      events: [
        ...won!.events,
        {
          type: "handEnded",
          handNumber: 10,
          hakem: 1,
          trump: "H",
          tricksWon: [7, 2],
          winner: 0,
          kot: "none",
          points: 1,
          score: [5, 5],
        },
      ],
    };
    const [trick, result, next] = framesFor(start!.view, ended);
    expect(trick!.holdMs).toBe(TRICK_HOLD_MS);
    expect(result).toMatchObject({ holdMs: HAND_RESULT_MS, live: false });
    expect(result!.handEnded).toMatchObject({ handNumber: 10, winner: 0 });
    // The Hakem of the next hand is the Hakem of the view that follows.
    expect(result!.nextHakem).toBe(ended.view.hakem);
    // Under the result: the table of that hand, cleared, with its numbers.
    expect(result!.view.trick).toEqual([]);
    expect(result!.view.tricksWon).toEqual([7, 2]);
    expect(result!.view.score).toEqual([5, 5]);
    expect(result!.view.legalActions).toEqual([]);
    expect(next).toMatchObject({ live: true, handEnded: null, holdMs: 0 });
  });
});

describe("the end of a hand, from the real rules", () => {
  /** Play a match with bots until `stop` says so. Gives every message. */
  function playUntil(stop: (state: HokmState) => boolean): HokmGameMessage[] {
    let step = hokm.create({ seatCount: 4, options: {}, seed: "ends" });
    const messages: HokmGameMessage[] = [];
    for (let seq = 0; ; seq++) {
      messages.push(sampleMessage({ id: "g", ...step, seq, now: 0 }, null));
      if (stop(step.state)) return messages;
      const [seat] = hokm.seatsToAct(step.state);
      step = hokm.apply(
        step.state,
        seat!,
        hokm.defaultAction(step.state, seat!),
      );
    }
  }

  test("a person who connects between two hands starts at the new hand", () => {
    const messages = playUntil((state) => state.history.length === 1);
    const between = { ...messages.at(-1)!, events: [] };
    // The result of the hand before is not shown again.
    const frames = framesFor(null, between);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ live: true, handEnded: null });
    expect(frames[0]!.view).toBe(between.view);
  });

  test("the last hand of the match has no layer of its own", () => {
    const messages = playUntil((state) => state.phase === "finished");
    const last = messages.at(-1)!;
    expect(last.events.some((event) => event.type === "handEnded")).toBe(true);
    const frames = framesFor(messages.at(-2)!.view, last);
    expect(frames.map((frame) => frame.handEnded)).toEqual([null, null]);
    expect(frames[0]!.holdMs).toBe(TRICK_HOLD_MS);
    expect(frames[1]!.view.result).not.toBeNull();
  });

  test("the score sheet shows the hand that ended as a finished row", () => {
    const messages = playUntil((state) => state.history.length === 1);
    const before = messages.at(-2)!.view;
    const ended = messages.at(-1)!.view.history[0]!;
    const rows = sheetHands(before, nameOf, ended);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ number: 1 });
    expect(rows[0]!.current).toBeUndefined();
  });
});

describe("the search for the first Hakem", () => {
  const start = hokm.create({ seatCount: 4, options: {}, seed: "first" });
  const message = sampleMessage(
    { id: "g", state: start.state, seq: 0, events: start.events, now: 0 },
    null,
  );
  const chosen = start.events.find((event) => event.type === "hakemChosen")!;
  const frames = framesFor(null, message);

  test("shows one more card in each picture, then the ace, then the hand", () => {
    const count = chosen.draws.length;
    // An empty table, one picture for each card, the deal of the first
    // five cards, and the game as it is.
    expect(frames).toHaveLength(count + 3);
    expect(frames[0]!.deal).toEqual({ draws: [], done: false });
    expect(frames[0]!.holdMs).toBe(HAKEM_SEARCH.startMs);
    expect(frames[1]!.deal!.draws).toEqual(chosen.draws.slice(0, 1));

    const ace = frames[count]!;
    expect(ace.deal).toEqual({ draws: chosen.draws, done: true });
    expect(ace.deal!.draws.at(-1)!.seat).toBe(chosen.hakem);
    expect(ace.holdMs).toBe(HAKEM_SEARCH.doneMs);

    // During the search nobody holds cards and nobody can act.
    for (const frame of frames.slice(0, -2)) {
      expect(frame.live).toBe(false);
      expect(frame.view.hand).toEqual([]);
      expect(frame.view.cardCounts).toEqual([0, 0, 0, 0]);
    }
    // Then the first five cards go out, the Hakem first: one round.
    const dealt = frames.at(-2)!;
    expect(dealt).toMatchObject({ deal: null, live: false });
    expect(dealt.dealing).toMatchObject({
      firstSeat: chosen.hakem,
      rounds: [5],
    });
    expect(dealt.holdMs).toBe(dealMs(1));
    expect(dealt.view.hand).toHaveLength(5);
    expect(Object.values(dealt.dealing!.mine)).toEqual([0, 0, 0, 0, 0]);
    expect(frames.at(-1)).toMatchObject({ deal: null, live: true });
    expect(frames.at(-1)!.view.hand).toHaveLength(5);
  });

  test("the line beside my name says that cards are dealt, until the ace", () => {
    expect(turnLine(frames[1]!, nameOf).main).toEqual(["d_now"]);
    expect(turnLine(frames.at(-3)!, nameOf).main).toBeNull();
  });

  test("the search is over when the server lets the first turn count", () => {
    // The pictures of the search, without the deal that follows it.
    const scene = frames.slice(0, -2).reduce((ms, f) => ms + f.holdMs, 0);
    const wait = hakemSearchMs(chosen.draws.length);
    // The server counts one card more than the pictures need.
    expect(wait - scene).toBe(HAKEM_SEARCH.cardMs);
  });

  test("a person who connects later does not see the search again", () => {
    const later = { ...message, events: [] };
    expect(framesFor(null, later)).toHaveLength(1);
  });
});

describe("the player of pictures", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("plays the pictures of the first message one after the other", () => {
    const start = hokm.create({ seatCount: 4, options: {}, seed: "first" });
    const player = new FramePlayer(
      hokmFrames,
      sampleMessage(
        { id: "g", state: start.state, seq: 0, events: start.events, now: 0 },
        null,
      ),
    );
    expect(player.current()!.deal).toEqual({ draws: [], done: false });
    // The clock of a held picture starts with the first push.
    player.push(null);
    expect(player.current()).toBeNull();
  });

  test("holds a finished trick, and makes later messages wait", () => {
    const [start, won, led] = messagesAfter([0, "AC"], [0, "KS"]);
    const player = new FramePlayer(hokmFrames, start!);
    const seen = vi.fn();
    player.subscribe(seen);

    player.push(won!);
    expect(player.current()!.wonBy).toBe(0);
    // The next card comes in while the trick is still held.
    player.push(led!);
    vi.advanceTimersByTime(TRICK_HOLD_MS - 1);
    expect(player.current()!.wonBy).toBe(0);

    vi.advanceTimersByTime(1);
    expect(player.current()!.live).toBe(true);
    expect(player.current()!.view).toBe(led!.view);
    expect(seen).toHaveBeenCalled();
  });

  test("a message that comes while a picture is held does not start its time again", () => {
    const [start, won, led] = messagesAfter([0, "AC"], [0, "KS"]);
    const player = new FramePlayer(hokmFrames, start!);
    player.push(won!);
    vi.advanceTimersByTime(1000);
    // The table screen stops the timer and pushes each new message.
    player.pause();
    player.push(led!);
    vi.advanceTimersByTime(TRICK_HOLD_MS - 1000 - 1);
    expect(player.current()!.wonBy).toBe(0);
    vi.advanceTimersByTime(1);
    expect(player.current()!.view).toBe(led!.view);
  });

  test("with no game there is no picture, and the end of a game clears the table", () => {
    const [start] = messagesAfter();
    const player = new FramePlayer(hokmFrames);
    expect(player.current()).toBeNull();
    const seen = vi.fn();
    player.subscribe(seen);
    player.push(start!);
    expect(player.current()!.view).toBe(start!.view);
    expect(seen).toHaveBeenCalledTimes(1);
    player.push(null);
    expect(player.current()).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
  });

  test("the same message twice counts once", () => {
    const [start, won] = messagesAfter([0, "AC"]);
    const player = new FramePlayer(hokmFrames, start!);
    player.push(won!);
    player.push(won!);
    vi.advanceTimersByTime(TRICK_HOLD_MS);
    expect(player.current()!.view).toBe(won!.view);
    vi.advanceTimersByTime(TRICK_HOLD_MS);
    expect(player.current()!.wonBy).toBeNull();
  });

  test("each picture that comes on show gets a number of its own: its sounds play once for it", () => {
    const [start, won, led] = messagesAfter([0, "AC"], [0, "KS"]);
    const player = new FramePlayer(hokmFrames, start!);
    const numbers = [player.current()!.news];
    player.push(won!);
    numbers.push(player.current()!.news);
    player.push(led!);
    vi.advanceTimersByTime(TRICK_HOLD_MS);
    numbers.push(player.current()!.news);
    // Each number is higher than the one before.
    expect(numbers[0]).toBe(1);
    expect(numbers[1]).toBeGreaterThan(numbers[0]!);
    expect(numbers[2]).toBeGreaterThan(numbers[1]!);
    // A copy of a picture keeps the number, so it does not sound again.
    expect({ ...player.current()!, live: false }.news).toBe(numbers[2]);
  });
});

describe("the same step of a game, sent again with another picture", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** The same step as seen by a person who watches. */
  const watched = (message: HokmGameMessage, state: HokmState) => ({
    ...message,
    view: hokm.view(state, "spectator"),
  });

  test("a seat that is taken back shows the hand at once", () => {
    const state = sampleHokmState();
    const mine = sampleMessage(
      { id: "g", state, seq: 5, events: [], now: 0 },
      null,
    );
    // I watch: a bot plays in my seat.
    const player = new FramePlayer(hokmFrames, watched(mine, state));
    expect(player.current()!.view.hand).toEqual([]);
    const seen = vi.fn();
    player.subscribe(seen);

    // I take the seat back. The server sends the step again, for my seat.
    player.push(mine);
    expect(player.current()!.view).toBe(mine.view);
    expect(player.current()!.view.hand.length).toBeGreaterThan(0);
    expect(player.current()!.live).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  test("a player who left shows at once, also to a page that never moved", () => {
    const [start] = messagesAfter();
    const player = new FramePlayer(hokmFrames, start!);
    const seen = vi.fn();
    player.subscribe(seen);
    const left = {
      ...start!,
      players: [0, 1, 2, 3].map((seat) => ({
        user: { id: `u${seat}`, name: `P${seat}` },
        left: seat === 3,
      })),
    };
    player.push(left);
    expect(seen).toHaveBeenCalledTimes(1);
    // Nothing was played: the new picture is no news, so it has no sound.
    expect(player.current()!.news).toBeUndefined();
    // The same content as a new object changes nothing.
    player.push({ ...left });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  test("a picture that is held stays, and nothing is played again", () => {
    const [start, won] = messagesAfter([0, "AC"]);
    const player = new FramePlayer(hokmFrames, start!);
    player.push(won!);
    expect(player.current()!.wonBy).toBe(0);
    const seen = vi.fn();
    player.subscribe(seen);

    // The step comes again while the trick is still on the table.
    const again = watched(won!, sampleHokmState());
    player.push({ ...again, events: [] });
    expect(player.current()!.wonBy).toBe(0);
    expect(seen).not.toHaveBeenCalled();

    // After the trick, the new picture shows, with no trick held twice.
    vi.advanceTimersByTime(TRICK_HOLD_MS);
    expect(player.current()!.view).toBe(again.view);
    expect(player.current()!.wonBy).toBeNull();
    vi.advanceTimersByTime(TRICK_HOLD_MS * 3);
    expect(player.current()!.view).toBe(again.view);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("the sides of a table, for any number of seats", () => {
  test("two seats sit across, three leave the top empty, four go around", () => {
    expect(sidesFor(2)).toEqual(["s", "n"]);
    expect(sidesFor(3)).toEqual(["s", "e", "w"]);
    expect(sidesFor(4)).toEqual(["s", "e", "n", "w"]);
    // A table of another size has its own layout.
    expect(sidesFor(5)).toEqual([]);
  });

  test("the seat after the viewer is drawn to the right, or across with two seats", () => {
    expect(sideOf(1, 0, 2)).toBe("n");
    expect([0, 1, 2].map((seat) => sideOf(seat, 2, 3))).toEqual([
      "e",
      "w",
      "s",
    ]);
    expect(sideOf(3, 0, 5)).toBeNull();
  });

  test("a side with no seat gives no seat", () => {
    expect(seatAt("n", 0, 3)).toBeNull();
    expect(seatAt("w", 1, 3)).toBe(0);
    expect(seatAt("n", 1, 2)).toBe(0);
    expect(seatAt("e", 0, 2)).toBeNull();
  });
});

test("the countdown is in whole seconds and stops at zero", () => {
  expect(secondsLeft(20_000, 0)).toBe(20);
  expect(secondsLeft(20_000, 13_001)).toBe(7);
  expect(secondsLeft(20_000, 14_000)).toBe(6);
  expect(secondsLeft(20_000, 25_000)).toBe(0);
});

describe("the rows of the score sheet", () => {
  const [start] = messagesAfter();

  test("the hand in play is first, then the finished hands, newest first", () => {
    const rows = sheetHands(start!.view, nameOf);
    expect(rows.map((row) => row.number)).toEqual([
      10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
    ]);
    expect(rows[0]).toEqual({
      number: 10,
      hakem: "Babak",
      trump: "H",
      tricks: [3, 2],
      current: true,
    });
    expect(rows[9]).toEqual({
      number: 1,
      hakem: "Shirin",
      trump: "S",
      tricks: [7, 4],
    });
  });

  test("a hand gets its row when its trump is chosen", () => {
    const fresh = hokm.create({ seatCount: 4, options: {}, seed: "sheet" });
    expect(sheetHands(hokm.view(fresh.state, 0), nameOf)).toEqual([]);
  });

  test("the other team sees its own tricks first", () => {
    const theirs = hokm.view(sampleHokmState(), 1);
    expect(sheetHands(theirs, nameOf)[0]!.tricks).toEqual([2, 3]);
  });
});
