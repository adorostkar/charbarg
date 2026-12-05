import {
  seedRng,
  shelem,
  shelemRules,
  type Card,
  type Seat,
  type ShelemBid,
  type ShelemEvent,
  type ShelemState,
  type ShelemTrick,
} from "../../../src/index.ts";

/**
 * A state at the start of the bidding. Seat 3 is the dealer, so seat 0
 * makes the first call. Every seat holds 2 cards, to keep the tests short.
 */
export function biddingState(
  overrides: Partial<ShelemState> = {},
): ShelemState {
  return {
    rng: seedRng("test"),
    options: shelemRules({}),
    phase: "bidding",
    handNumber: 1,
    dealer: 3,
    redeals: 0,
    turn: 0,
    hands: [
      ["AS", "KS"],
      ["AH", "KH"],
      ["AD", "KD"],
      ["AC", "KC"],
    ],
    widow: ["2S", "3H", "4D", "5C"],
    discard: [],
    bidding: [],
    declarer: null,
    bid: null,
    trump: null,
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0],
    trickPoints: [0, 0],
    score: [0, 0],
    history: [],
    ...overrides,
  };
}

/**
 * A state in the play phase. Seat 0 is the declarer with a bid of 100,
 * spades are trump and seat 0 is to lead.
 */
export function playState(overrides: Partial<ShelemState> = {}): ShelemState {
  return biddingState({
    phase: "play",
    hands: [[], [], [], []],
    widow: [],
    discard: ["2C", "3C", "4C", "6C"],
    bidding: [
      { seat: 0, bid: 100 },
      { seat: 1, bid: "pass" },
      { seat: 2, bid: "pass" },
      { seat: 3, bid: "pass" },
    ],
    declarer: 0,
    bid: 100,
    trump: "S",
    ...overrides,
  });
}

/** Each call is made by the seat whose turn it is. */
export function bid(start: ShelemState, ...calls: (ShelemBid | "pass")[]) {
  let state = start;
  const events: ShelemEvent[] = [];
  for (const call of calls) {
    const step = shelem.apply(
      state,
      state.turn!,
      call === "pass" ? { type: "pass" } : { type: "bid", bid: call },
    );
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/** Each card is played by the seat whose turn it is. */
export function play(start: ShelemState, ...cards: Card[]) {
  let state = start;
  const events: ShelemEvent[] = [];
  for (const card of cards) {
    const step = shelem.apply(state, state.turn!, { type: "playCard", card });
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

const SOME_TRICK: ShelemTrick = { plays: [], winner: 0, points: 5 };

/**
 * Play the last trick of a hand, so that the teams end with `made` points.
 * Seat 0 leads four hearts with no points and `winner` takes the trick.
 * The cards put down have no points, if the test does not give others.
 */
export function finishHand(
  made: [number, number],
  overrides: Partial<ShelemState> = {},
  winner: Seat = 0,
) {
  const hearts: Card[] = ["8H", "7H", "6H", "4H"];
  hearts[winner] = "9H";
  const state = playState({
    hands: hearts.map((card) => [card]),
    completedTricks: Array.from({ length: 11 }, () => SOME_TRICK),
    ...overrides,
  });
  // The last trick and the cards put down are worth 5 each.
  const trickPoints: [number, number] = [...made];
  trickPoints[winner % 2] = trickPoints[winner % 2]! - 5;
  trickPoints[state.declarer! % 2] = trickPoints[state.declarer! % 2]! - 5;
  return play({ ...state, trickPoints }, ...hearts);
}

/** Every card in the state, wherever it is. */
export function allCards(state: ShelemState): Card[] {
  return [
    ...state.hands.flat(),
    ...state.widow,
    ...state.discard,
    ...state.trick.map((p) => p.card),
    ...state.completedTricks.flatMap((t) => t.plays.map((p) => p.card)),
  ];
}
