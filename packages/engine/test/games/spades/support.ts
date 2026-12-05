import {
  seedRng,
  spades,
  type Card,
  type Seat,
  type SpadesBid,
  type SpadesEvent,
  type SpadesState,
  type SpadesTrick,
} from "../../../src/index.ts";

/**
 * A state at the start of the bidding. Seat 3 is the dealer, so seat 0
 * bids first. Every seat holds 2 cards, to keep the tests short.
 */
export function biddingState(
  overrides: Partial<SpadesState> = {},
): SpadesState {
  return {
    rng: seedRng("test"),
    phase: "bidding",
    handNumber: 1,
    dealer: 3,
    turn: 0,
    hands: [
      ["AS", "KS"],
      ["AH", "KH"],
      ["AD", "KD"],
      ["AC", "KC"],
    ],
    looked: [true, true, true, true],
    bids: [null, null, null, null],
    spadesBroken: false,
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0, 0, 0],
    score: [0, 0],
    bags: [0, 0],
    history: [],
    ...overrides,
  };
}

/** A state in the play phase. Every seat bid 3 and seat 0 is to lead. */
export function playState(overrides: Partial<SpadesState> = {}): SpadesState {
  return biddingState({
    phase: "play",
    hands: [[], [], [], []],
    bids: [3, 3, 3, 3],
    ...overrides,
  });
}

/** Each bid is made by the seat whose turn it is. */
export function bid(start: SpadesState, ...bids: SpadesBid[]) {
  let state = start;
  const events: SpadesEvent[] = [];
  for (const amount of bids) {
    const step = spades.apply(state, state.turn!, { type: "bid", bid: amount });
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/** Each card is played by the seat whose turn it is. */
export function play(start: SpadesState, ...cards: Card[]) {
  let state = start;
  const events: SpadesEvent[] = [];
  for (const card of cards) {
    const step = spades.apply(state, state.turn!, { type: "playCard", card });
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

const SOME_TRICK: SpadesTrick = { plays: [], winner: 0 };

/**
 * Play the last trick of a hand, so that the seats end with `tricksWon`.
 * Seat 0 leads four hearts and `winner` takes the trick.
 */
export function finishHand(
  bids: SpadesBid[],
  tricksWon: number[],
  overrides: Partial<SpadesState> = {},
  winner: Seat = 0,
) {
  const hearts: Card[] = ["8H", "7H", "6H", "4H"];
  hearts[winner] = "9H";
  const before = [...tricksWon];
  before[winner] = before[winner]! - 1;
  const state = playState({
    hands: hearts.map((card) => [card]),
    completedTricks: Array.from({ length: 12 }, () => SOME_TRICK),
    bids,
    tricksWon: before,
    ...overrides,
  });
  return play(state, ...hearts);
}

/** Every card in the state, wherever it is. */
export function allCards(state: SpadesState): Card[] {
  return [
    ...state.hands.flat(),
    ...state.trick.map((p) => p.card),
    ...state.completedTricks.flatMap((t) => t.plays.map((p) => p.card)),
  ];
}
