import {
  charbarg,
  charbargSideCount,
  seedRng,
  type Card,
  type CharbargEvent,
  type CharbargState,
} from "../../../src/index.ts";

/**
 * A state in the middle of a hand. If not said otherwise: two players,
 * seat 1 is the dealer, seat 0 is to play, and the stock still has cards,
 * so it is not the last round.
 */
export function handState(
  overrides: Partial<CharbargState> = {},
): CharbargState {
  const hands = overrides.hands ?? [[], []];
  const sides = charbargSideCount(hands.length);
  return {
    rng: seedRng("test"),
    phase: "play",
    handNumber: 1,
    dealer: hands.length - 1,
    turn: 0,
    hands,
    stock: ["2H", "3H", "4H", "5H", "6H", "7H", "8H", "9H"],
    table: [],
    captured: Array.from({ length: sides }, () => []),
    surs: Array.from({ length: sides }, () => 0),
    lastCapturer: null,
    mustPlayOut: false,
    score: Array.from({ length: sides }, () => 0),
    history: [],
    ...overrides,
  };
}

/** A play: the card, or the card and the table cards it takes. */
export type Play = Card | [Card, ...Card[]];

/** Each play is made by the seat whose turn it is. */
export function play(start: CharbargState, ...plays: Play[]) {
  let state = start;
  const events: CharbargEvent[] = [];
  for (const item of plays) {
    const [card, ...capture] = typeof item === "string" ? [item] : item;
    const step = charbarg.apply(state, state.turn!, {
      type: "play",
      card,
      capture,
    });
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/** Every card in the state, wherever it is. */
export function allCards(state: CharbargState): Card[] {
  return [
    ...state.hands.flat(),
    ...state.stock,
    ...state.table,
    ...state.captured.flat(),
  ];
}

export function eventsOf<T extends CharbargEvent["type"]>(
  events: CharbargEvent[],
  type: T,
) {
  return events.filter((event) => event.type === type) as Extract<
    CharbargEvent,
    { type: T }
  >[];
}
