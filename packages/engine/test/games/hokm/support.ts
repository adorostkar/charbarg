import {
  hokm,
  seedRng,
  type Card,
  type HokmEvent,
  type HokmState,
} from "../../../src/index.ts";

/** A state in the play phase. Spades are trump and seat 0 is the Hakem. */
export function playState(overrides: Partial<HokmState> = {}): HokmState {
  return {
    rng: seedRng("test"),
    phase: "play",
    handNumber: 1,
    hakem: 0,
    trump: "S",
    turn: 0,
    hands: [[], [], [], []],
    stock: [],
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0],
    score: [0, 0],
    history: [],
    ...overrides,
  };
}

/** Each card is played by the seat whose turn it is. */
export function play(start: HokmState, ...cards: Card[]) {
  let state = start;
  const events: HokmEvent[] = [];
  for (const card of cards) {
    const step = hokm.apply(state, state.turn!, { type: "playCard", card });
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/** Every card in the state, wherever it is. */
export function allCards(state: HokmState): Card[] {
  return [
    ...state.hands.flat(),
    ...state.stock,
    ...state.trick.map((p) => p.card),
    ...state.completedTricks.flatMap((t) => t.plays.map((p) => p.card)),
  ];
}
