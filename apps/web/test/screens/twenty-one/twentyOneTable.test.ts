import { twentyOne, type TwentyOneState } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import {
  ME,
  sampleBetState,
  sampleEndState,
  sampleInsuranceState,
  sampleMessage,
  samplePlayState,
  sampleRefillState,
  sampleRound,
  sampleSplitState,
  sampleStep,
} from "../../../src/sample/twenty-one/game.ts";
import {
  clampBet,
  handEnd,
  isThinking,
  myMove,
  mySeat,
  newCards,
  nowLine,
  otherSeats,
  seatState,
  shownTotal,
  timedOutMove,
} from "../../../src/screens/table/twenty-one/twentyOneTable.ts";

const viewOf = (state: TwentyOneState, viewer: number | "spectator" = 4) =>
  twentyOne.view(state, viewer);

describe("my seat in a round", () => {
  test("a player of the round sees it from their seat", () => {
    expect(mySeat(viewOf(sampleBetState()))).toBe(4);
  });

  test("a person who watches, and a person who sat down after the round began, have none", () => {
    expect(mySeat(viewOf(sampleBetState(), "spectator"))).toBeNull();
    // Seat 3 is empty in this round.
    expect(mySeat(viewOf(sampleBetState(), 3))).toBeNull();
  });
});

describe("what a seat does now", () => {
  test("betting: a bet, still choosing, or sitting out", () => {
    const view = viewOf(sampleBetState());
    expect(seatState(view, 0)).toEqual({ kind: "bet", amount: 100 });
    expect(seatState(view, 1)).toEqual({ kind: "choosing" });
    expect(isThinking(view, 1)).toBe(true);
    expect(isThinking(view, 0)).toBe(false);
    const out = sampleBetState();
    out.seats[2] = { ...out.seats[2]!, bet: 0 };
    expect(seatState(viewOf(out), 2)).toEqual({ kind: "out" });
  });

  test("insurance: insured, deciding, or not in the round", () => {
    const view = viewOf(sampleInsuranceState());
    expect(seatState(view, 0)).toEqual({ kind: "insured" });
    expect(seatState(view, 1)).toEqual({ kind: "deciding" });
    expect(seatState(view, 2)).toEqual({ kind: "out" });
    expect(isThinking(view, 1)).toBe(true);
    const said = sampleStep(sampleRound(sampleInsuranceState(), 9), 1, {
      type: "insurance",
      take: false,
    });
    expect(seatState(viewOf(said.state), 1)).toEqual({ kind: "noInsurance" });
  });

  test("playing: the hands say it all, and the seat in turn is marked", () => {
    const view = viewOf(samplePlayState());
    expect(seatState(view, 0)).toEqual({ kind: "hands" });
    expect(isThinking(view, 4)).toBe(true);
    expect(isThinking(view, 0)).toBe(false);
  });
});

describe("what the table asks of me", () => {
  test("a bet in the range of the rules, never more than my chips", () => {
    expect(myMove(viewOf(sampleBetState()))).toEqual({
      kind: "bet",
      min: 10,
      max: 500,
      step: 10,
    });
    const poor = sampleBetState();
    poor.seats[4] = { ...poor.seats[4]!, stack: 75 };
    expect(myMove(viewOf(poor))).toMatchObject({ kind: "bet", max: 70 });
  });

  test("insurance costs half my bet", () => {
    expect(myMove(viewOf(sampleInsuranceState()))).toEqual({
      kind: "insurance",
      cost: 25,
    });
  });

  test("two eights: hit, stand, double or split", () => {
    expect(myMove(viewOf(samplePlayState()))).toEqual({
      kind: "play",
      hand: 0,
      hands: 1,
      actions: ["hit", "stand", "double", "split"],
    });
  });

  test("the third of four hands, with chips for one more bet: no split", () => {
    expect(myMove(viewOf(sampleSplitState()))).toEqual({
      kind: "play",
      hand: 2,
      hands: 4,
      actions: ["hit", "stand", "double"],
    });
  });

  test("nothing when another seat plays, when the round is over, or when I watch", () => {
    expect(myMove(viewOf(samplePlayState(), 0))).toBeNull();
    expect(myMove(viewOf(sampleEndState()))).toBeNull();
    expect(myMove(viewOf(sampleBetState(), "spectator"))).toBeNull();
  });

  test("a bet is kept in the range, in whole steps", () => {
    const range = { min: 10, max: 500, step: 10 };
    expect(clampBet(0, range)).toBe(10);
    expect(clampBet(505, range)).toBe(500);
    expect(clampBet(57, range)).toBe(60);
    expect(clampBet(50, { ...range, max: 40 })).toBe(40);
  });
});

describe("the line above my buttons", () => {
  const round = (state: TwentyOneState) => sampleRound(state, 1);

  test("after my bet I wait for the other bets", () => {
    const bet = sampleStep(round(sampleBetState()), 4, {
      type: "bet",
      amount: 50,
    });
    expect(nowLine(viewOf(bet.state))).toEqual({
      kind: "betPlaced",
      amount: 50,
    });
    const out = sampleStep(round(sampleBetState()), 4, { type: "sitOut" });
    expect(nowLine(viewOf(out.state))).toEqual({
      kind: "satOut",
      waiting: true,
    });
  });

  test("after my answer to insurance I wait for the others", () => {
    const yes = sampleStep(round(sampleInsuranceState()), 4, {
      type: "insurance",
      take: true,
    });
    expect(nowLine(viewOf(yes.state))).toEqual({
      kind: "insuranceChosen",
      taken: true,
    });
  });

  test("another seat plays: my own hands wait, or they are played", () => {
    const state = samplePlayState();
    state.seats[0]!.hands[0]!.done = false;
    state.turn = { seat: 0, hand: 0 };
    expect(nowLine(viewOf(state))).toEqual({
      kind: "turnOf",
      seat: 0,
      mine: null,
    });
    // Kian, in seat 1, reads how his own hand stands while I play.
    expect(nowLine(viewOf(samplePlayState(), 1))).toEqual({
      kind: "turnOf",
      seat: 4,
      mine: { kind: "stand", total: 14 },
    });
  });

  test("a player who sits out reads that, while the others play", () => {
    const state = samplePlayState();
    expect(nowLine(viewOf(state, 2))).toEqual({
      kind: "turnOf",
      seat: 4,
      mine: { kind: "out" },
    });
  });

  test("the round is over: the next one comes, or I got free chips", () => {
    expect(nowLine(viewOf(sampleEndState()))).toEqual({
      kind: "over",
      refill: 0,
    });
    expect(nowLine(viewOf(sampleRefillState()))).toEqual({
      kind: "over",
      refill: 1000,
    });
  });

  test("a person who watches reads whose turn it is", () => {
    expect(nowLine(viewOf(samplePlayState(), "spectator"))).toEqual({
      kind: "turnOf",
      seat: 4,
      mine: null,
    });
    expect(nowLine(viewOf(sampleBetState(), "spectator"))).toEqual({
      kind: "none",
    });
  });
});

describe("totals and outcomes", () => {
  test("a soft hand shows both totals, until it has 21", () => {
    expect(shownTotal({ total: 17, soft: true })).toEqual([7, 17]);
    expect(shownTotal({ total: 21, soft: true })).toEqual([21]);
    expect(shownTotal({ total: 16, soft: false })).toEqual([16]);
  });

  test("a hand that is over says how it ended and what it gave", () => {
    const [mine] = viewOf(sampleEndState()).seats[4]!.hands;
    expect(handEnd(mine!)).toEqual({ outcome: "win", net: 100, good: true });
    const [kian] = viewOf(sampleEndState()).seats[1]!.hands;
    expect(handEnd(kian!)).toEqual({ outcome: "bust", net: -40, good: false });
    const [playing] = viewOf(samplePlayState()).seats[4]!.hands;
    expect(handEnd(playing!)).toBeNull();
  });
});

describe("the cards that came with a step", () => {
  test("a hit gives one card to that hand", () => {
    const hit = sampleStep(sampleRound(samplePlayState(), 14), 4, {
      type: "hit",
    });
    expect(newCards(hit.events).hands[4]).toEqual({ 0: 1 });
  });

  test("a split gives one card to each of the two hands", () => {
    const split = sampleStep(sampleRound(samplePlayState(), 14), 4, {
      type: "split",
    });
    expect(newCards(split.events).hands[4]).toEqual({ 0: 1, 1: 1 });
  });

  test("the deal gives two cards to every hand and one face-up card to the dealer", () => {
    // Kian bets and I bet: the cards are dealt.
    let round = sampleRound(sampleBetState(), 8);
    round = sampleStep(round, 1, { type: "bet", amount: 40 });
    round = sampleStep(round, 4, { type: "bet", amount: 50 });
    const fresh = newCards(round.events);
    expect(fresh.hands[0]).toEqual({ 0: 2 });
    expect(fresh.hands[4]).toEqual({ 0: 2 });
    expect(fresh.dealer).toBeGreaterThanOrEqual(1);
  });
});

describe("the row of the other seats", () => {
  const table = (seat: number | null) =>
    ({
      seats: [0, 1, 2, 3, 4].map(() => ({ kind: "empty" })),
      you: { seat },
    }) as unknown as TableInfo;

  test("a player sees the four other seats, in order after their own", () => {
    expect(otherSeats(table(4))).toEqual([0, 1, 2, 3]);
    expect(otherSeats(table(1))).toEqual([2, 3, 4, 0]);
  });

  test("a person who watches sees all five", () => {
    expect(otherSeats(table(null))).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("a turn that ran out", () => {
  /** The step in which the game acts for a seat whose time ran out. */
  const lateStep = (state: TwentyOneState, seat: number) =>
    sampleMessage(
      sampleStep(
        sampleRound(state, 9),
        seat,
        twentyOne.defaultAction(state, seat),
        true,
      ),
      null,
    );

  test("the game places no bet, takes no insurance, and stands", () => {
    expect(timedOutMove(lateStep(sampleBetState(), ME))).toEqual({
      seat: ME,
      did: "satOut",
    });
    expect(timedOutMove(lateStep(sampleInsuranceState(), ME))).toEqual({
      seat: ME,
      did: "noInsurance",
    });
    expect(timedOutMove(lateStep(samplePlayState(), ME))).toEqual({
      seat: ME,
      did: "stood",
    });
  });

  test("what a player did in time is not such a step", () => {
    const stood = sampleStep(sampleRound(samplePlayState(), 14), ME, {
      type: "stand",
    });
    expect(timedOutMove(sampleMessage(stood, null))).toBeNull();
  });
});
