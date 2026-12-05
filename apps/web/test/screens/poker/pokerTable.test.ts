import {
  createRng,
  poker,
  pokerBot,
  seedRng,
  type PokerAction,
  type PokerEvent,
  type PokerState,
  type PokerVariant,
  type PokerView,
} from "@charbarg/engine";
import { POKER_HAND_END } from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import { POKER_MOMENTS } from "../../../src/sample/poker/moments.ts";
import {
  afterEvent,
  betChoice,
  clampAmount,
  drawChoice,
  framesFor,
  gameSeatOf,
  handNumber,
  isRightPlace,
  lastHands,
  potLines,
  quickAmounts,
  seatsAround,
  sheetRows,
  termsOf,
  timedOutMove,
  wasShowdown,
  wonBy,
  type PokerGameMessage,
} from "../../../src/screens/table/poker/pokerTable.ts";

const moment = (name: string) => POKER_MOMENTS[name]!("en");
const viewOf = (name: string) => moment(name).frame!.view;

/** A hand of the engine with these chips, and a way to play it on. */
function hand(
  stacks: (number | null)[],
  variant: PokerVariant = "holdem",
  seed = "test",
) {
  let { state, events } = poker.create({
    seatCount: stacks.length,
    seed,
    options: {
      variant,
      smallBlind: 1,
      bigBlind: 2,
      seats: stacks.map((stack) => (stack === null ? null : { stack })),
      button: stacks.findIndex((stack) => stack !== null),
    },
  });
  let seq = 0;
  const message = (viewer: number | "spectator"): PokerGameMessage => ({
    type: "game",
    gameId: "g",
    seq,
    seatMap: stacks.map((_, index) => index),
    players: [],
    timedOut: [],
    view: poker.view(state, viewer),
    events,
    turn: poker.seatsToAct(state).map((seat) => ({ seat, deadline: null })),
    now: 0,
  });
  return {
    message,
    state: () => state,
    turn: () => poker.seatsToAct(state)[0],
    play(action: PokerAction) {
      ({ state, events } = poker.apply(state, state.turn!, action));
      seq += 1;
    },
  };
}

describe("where the seats are drawn", () => {
  test("the six seats of the design: the next player sits at my left", () => {
    expect(seatsAround(0, 6)).toEqual({ l2: 1, l1: 2, t1: 3, r1: 4, r2: 5 });
  });

  test("the nine seats of the design, seen from another seat", () => {
    expect(seatsAround(7, 9)).toEqual({
      bl: 8,
      l2: 0,
      l1: 1,
      t1: 2,
      t2: 3,
      r1: 4,
      r2: 5,
      br: 6,
    });
  });

  test("every size from 2 to 9 has a place for every other seat", () => {
    for (let seats = 2; seats <= 9; seats++) {
      const around = Object.values(seatsAround(0, seats));
      expect(around.sort()).toEqual(
        Array.from({ length: seats - 1 }, (_, index) => index + 1),
      );
    }
    expect(seatsAround(0, 2)).toEqual({ t1: 1 });
  });

  test("the seats at the right are drawn the other way round", () => {
    expect(["bl", "l2", "l1", "t1"].some((p) => isRightPlace(p as "bl"))).toBe(
      false,
    );
    expect(["t2", "r1", "r2", "br"].every((p) => isRightPlace(p as "br"))).toBe(
      true,
    );
  });

  test("a table seat finds its game seat through the seat map", () => {
    expect(gameSeatOf(null, 3)).toBe(3);
    expect(gameSeatOf([2, 0, 1], 0)).toBe(1);
    expect(gameSeatOf([2, 0], 1)).toBeNull();
  });
});

describe("what I may do on my turn", () => {
  test("a call or a raise with no limit: the most is all my chips", () => {
    const view = viewOf("play");
    const choice = betChoice(view)!;
    expect(choice).toEqual({
      canCheck: false,
      call: 40,
      callAllIn: false,
      raise: { kind: "raise", min: 80, max: 214, allIn: true, potLimit: false },
    });
    // Half the pot and the pot are counted on top of my call.
    expect(quickAmounts(view, choice)).toEqual({
      min: 80,
      half: 153,
      pot: 214,
      max: 214,
    });
  });

  test("nobody has bet: check, or bet from the big blind up", () => {
    const view = viewOf("nine");
    const choice = betChoice(view)!;
    expect(choice.canCheck).toBe(true);
    expect(choice.call).toBeNull();
    expect(choice.raise).toMatchObject({ kind: "bet", min: 2, max: 198 });
    expect(quickAmounts(view, choice)).toEqual({
      min: 2,
      half: 13,
      pot: 26,
      max: 198,
    });
  });

  test("a call that takes all my chips leaves no raise", () => {
    const choice = betChoice(viewOf("allin"))!;
    expect(choice).toMatchObject({ call: 174, callAllIn: true, raise: null });
    expect(quickAmounts(viewOf("allin"), choice)).toBeNull();
  });

  test("pot limit: the most is the pot, not all my chips", () => {
    const view = viewOf("omaha");
    const choice = betChoice(view)!;
    expect(choice.raise).toEqual({
      kind: "raise",
      min: 40,
      max: 146,
      allIn: false,
      potLimit: true,
    });
    expect(quickAmounts(view, choice)!.pot).toBe(146);
  });

  test("no choice when it is not my turn, when I watch, and in the draw", () => {
    expect(betChoice({ ...viewOf("play"), turn: 2 })).toBeNull();
    expect(
      betChoice({ ...viewOf("play"), viewer: "spectator", legalActions: [] }),
    ).toBeNull();
    expect(betChoice(viewOf("draw"))).toBeNull();
    expect(drawChoice(viewOf("draw"))).toBe(5);
    expect(drawChoice(viewOf("play"))).toBeNull();
  });

  test("an amount stays a whole number inside the limits", () => {
    const limits = { min: 80, max: 214 };
    expect(clampAmount(10, limits)).toBe(80);
    expect(clampAmount(152.5, limits)).toBe(153);
    expect(clampAmount(900, limits)).toBe(214);
  });
});

describe("the pictures of a hand", () => {
  test("a step is one picture, and it says what I just did", () => {
    const game = hand([100, 100, 100]);
    const mine = game.turn()!;
    const before = game.message(mine);
    game.play({ type: "call" });
    const frames = framesFor(before.view, game.message(mine));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ live: true, holdMs: 0 });
    expect(frames[0]!.said).toMatchObject({ type: "acted", action: "call" });
    // The next step is of another seat: nothing of mine to say.
    const then = game.message(mine);
    game.play({ type: "fold" });
    expect(framesFor(then.view, game.message(mine))[0]!.said).toBeNull();
  });

  test("all-in before the flop: the board comes card by card, then the result", () => {
    const game = hand([50, 50]);
    const first = game.turn()!;
    game.play({ type: "raise", amount: 50 });
    const before = game.message(first);
    game.play({ type: "call" });
    const last = game.message(first);
    expect(last.view.result).not.toBeNull();

    const frames = framesFor(before.view, last);
    expect(frames.map((frame) => frame.view.board.length)).toEqual([
      1, 2, 3, 4, 5, 5,
    ]);
    // Each card stays as long as the server waits for it.
    expect(frames.map((frame) => frame.holdMs)).toEqual([
      ...Array<number>(5).fill(POKER_HAND_END.boardCardMs),
      0,
    ]);
    expect(frames.map((frame) => frame.live)).toEqual([
      ...Array<boolean>(5).fill(false),
      true,
    ]);
    for (const held of frames.slice(0, 5)) {
      // Nobody can act, the pot is not paid yet, both hands are face up.
      expect(held.view.result).toBeNull();
      expect(held.view.turn).toBeNull();
      expect(held.view.legalActions).toEqual([]);
      expect(held.view.totalPot).toBe(100);
      expect(held.view.seats.map((seat) => seat?.stack)).toEqual([0, 0]);
      expect(held.view.seats.every((seat) => seat?.cards?.length === 2)).toBe(
        true,
      );
    }
    // A hand has a name once five cards make it: from the flop on.
    expect(frames[1]!.view.seats.map((seat) => seat?.hand)).toEqual([
      null,
      null,
    ]);
    expect(frames[2]!.view.seats.every((seat) => seat?.hand)).toBe(true);
    // With the whole board the held picture names the same hands as the server.
    expect(frames[4]!.view.seats.map((seat) => seat?.hand?.category)).toEqual(
      last.view.seats.map((seat) => seat?.hand?.category),
    );
    expect(frames[4]!.view.board).toEqual(last.view.board);
    expect(frames[5]!.view).toBe(last.view);
  });

  test("the first picture after a new connection is the view as it is", () => {
    const game = hand([50, 50]);
    game.play({ type: "raise", amount: 50 });
    game.play({ type: "call" });
    expect(framesFor(null, game.message("spectator"))).toHaveLength(1);
  });

  /** What everyone sees of a view: chips, bets, the board, shown cards. */
  const seen = (view: PokerView) => ({
    board: view.board,
    totalPot: view.totalPot,
    pots: view.pots,
    seats: view.seats.map(
      (seat) =>
        seat && {
          stack: seat.stack,
          bet: seat.bet,
          committed: seat.committed,
          folded: seat.folded,
          allIn: seat.allIn,
          cards: seat.cards,
          drew: seat.drew,
        },
    ),
  });

  test.each(["holdem", "omaha", "five-card-draw"] as const)(
    "the events of a step lead to the view of the server (%s)",
    (variant) => {
      for (const seed of ["a", "b", "c", "d", "e", "f"]) {
        const game = hand([60, 200, 35, 120], variant, seed);
        const rng = createRng(seedRng(`bots ${seed}`));
        let state: PokerState = game.state();
        while (!poker.result(state)) {
          const before = poker.view(state, "spectator");
          const seat = game.turn()!;
          game.play(pokerBot(poker.view(state, seat), rng));
          state = game.state();
          const { events, view } = game.message("spectator");
          if (view.result) break;
          const built = (events as PokerEvent[]).reduce(afterEvent, before);
          expect(seen(built)).toEqual(seen(view));
        }
      }
    },
  );

  test("my own hand is named again when a card of the board comes", () => {
    const view = viewOf("play");
    const next = afterEvent(view, {
      type: "boardDealt",
      street: "river",
      cards: ["KD"],
    });
    expect(view.hand?.category).toBe("two-pair");
    expect(next.hand?.category).toBe("full-house");
    expect(next.board).toHaveLength(5);
  });
});

describe("a time that ran out", () => {
  const acted = (seat: number, action: "check" | "fold" | "call") =>
    ({ type: "acted", seat, action, added: 0, bet: 0, allIn: false }) as const;

  test("the step says for whom the game checked or folded", () => {
    expect(
      timedOutMove({ timedOut: [2], events: [acted(2, "check")] }),
    ).toEqual({ seat: 2, did: "check" });
    // The fold ended the round: more events come after it.
    expect(
      timedOutMove({
        timedOut: [1],
        events: [acted(1, "fold"), { type: "betsCollected", pots: [] }],
      }),
    ).toEqual({ seat: 1, did: "fold" });
  });

  test("in the draw the game keeps all cards", () => {
    expect(
      timedOutMove({
        timedOut: [3],
        events: [{ type: "drew", seat: 3, count: 0 }],
      }),
    ).toEqual({ seat: 3, did: "keep" });
  });

  test("a step of a player who acted in time says nothing", () => {
    expect(
      timedOutMove({ timedOut: [], events: [acted(2, "check")] }),
    ).toBeNull();
    // The server names a seat, but the step holds no move of that seat.
    expect(
      timedOutMove({ timedOut: [2], events: [acted(1, "call")] }),
    ).toBeNull();
  });

  test("the real engine: the default action of a seat that must call is a fold", () => {
    const game = hand([100, 100, 100]);
    const seat = game.turn()!;
    game.play(poker.defaultAction(game.state(), seat));
    const step = { ...game.message("spectator"), timedOut: [seat] };
    expect(timedOutMove(step)).toEqual({ seat, did: "fold" });
  });
});

describe("the end of a hand", () => {
  test("the pots, who won them, and with which hand", () => {
    const view = viewOf("show");
    expect(wasShowdown(view)).toBe(true);
    expect(potLines(view)).toMatchObject([
      {
        pot: 0,
        amount: 522,
        winners: [3],
        hand: { category: "three-of-a-kind" },
      },
      { pot: 1, amount: 64, winners: [2], hand: { category: "two-pair" } },
    ]);
    expect(wonBy(view, 3)).toBe(522);
    expect(wonBy(view, 2)).toBe(64);
    expect(wonBy(view, 0)).toBe(0);
  });

  test("when all others folded, no cards were shown", () => {
    const game = hand([100, 100]);
    game.play({ type: "fold" });
    const view = game.message("spectator").view;
    expect(wasShowdown(view)).toBe(false);
    expect(potLines(view)).toMatchObject([{ pot: 0, hand: null }]);
  });
});

describe("the score sheet", () => {
  test("the terms of the table", () => {
    expect(termsOf(moment("play").table)).toEqual({
      variant: "holdem",
      smallBlind: 1,
      bigBlind: 2,
    });
    expect(termsOf(moment("draw").table).variant).toBe("five-card-draw");
  });

  test("the hand in play is one more than the last line of the sheet", () => {
    const { table } = moment("play");
    expect(handNumber(table, "a hand in play")).toBe(14);
    // Once the sheet has the line of the hand, the line says its number.
    expect(handNumber(moment("show").table, "moment")).toBe(14);
    expect(handNumber(table, null)).toBe(13);
    expect(handNumber(moment("before").table, null)).toBe(1);
  });

  test("my line first, then the others in play order, then who left", () => {
    const rows = sheetRows(moment("play").table, "ali");
    expect(rows.map((row) => row.name)).toEqual([
      "Ali",
      "Neda",
      "Dariush",
      "Hamid",
      "Sara",
      "Omid",
      "Leila",
    ]);
    expect(rows[0]).toMatchObject({
      mine: true,
      boughtIn: 200,
      chips: 230,
      net: 30,
    });
    expect(rows[6]).toMatchObject({
      left: true,
      boughtIn: 200,
      chips: 44,
      net: -156,
    });
    // The sheet of the table adds up to zero.
    expect(rows.reduce((sum, row) => sum + row.net, 0)).toBe(0);
  });

  test("the line of the bots comes after the people at the table", () => {
    const rows = sheetRows(moment("before").table, "ali");
    expect(rows.map((row) => row.name)).toEqual(["Ali", "Dariush", null]);
  });

  test("the last hands, newest first", () => {
    expect(lastHands(moment("play").table)).toEqual([
      {
        number: 13,
        winners: [{ seat: 2, name: "Dariush" }],
        pot: 44,
        hand: "flush",
      },
      { number: 12, winners: [{ seat: 0, name: "Ali" }], pot: 18, hand: null },
      {
        number: 11,
        winners: [{ seat: 5, name: "Sara" }],
        pot: 96,
        hand: "two-pair",
      },
      {
        number: 10,
        winners: [{ seat: 3, name: "Hamid" }],
        pot: 31,
        hand: "pair",
      },
    ]);
    // The hand that just ended is on the sheet with both winners.
    expect(lastHands(moment("show").table)[0]).toMatchObject({
      number: 14,
      pot: 586,
      winners: [
        { seat: 3, name: "Hamid" },
        { seat: 2, name: "Dariush" },
      ],
      hand: "three-of-a-kind",
    });
  });
});
