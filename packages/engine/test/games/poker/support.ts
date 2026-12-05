import {
  cloneData,
  poker,
  standardDeck,
  type Card,
  type PokerAction,
  type PokerEvent,
  type PokerOptions,
  type PokerState,
  type Seat,
} from "../../../src/index.ts";

/** "AS KD" gives the cards. */
export function cards(text: string): Card[] {
  return text === "" ? [] : (text.split(" ") as Card[]);
}

export interface HandSetup {
  /** The chips of each seat. `null` for a seat that gets no cards. */
  stacks: (number | null)[];
  button?: Seat;
  smallBlind?: number;
  bigBlind?: number;
  variant?: PokerOptions["variant"];
  /** The seats of players who just sat down. */
  newPlayers?: Seat[];
  seed?: string;
}

export function optionsOf(setup: HandSetup): PokerOptions {
  return {
    variant: setup.variant ?? "holdem",
    smallBlind: setup.smallBlind ?? 50,
    bigBlind: setup.bigBlind ?? 100,
    button: setup.button ?? 0,
    seats: setup.stacks.map((stack, seat) =>
      stack === null
        ? null
        : { stack, postsBigBlind: setup.newPlayers?.includes(seat) ?? false },
    ),
  };
}

/** Start a hand. The blinds are 50 and 100 and seat 0 has the button. */
export function newHand(setup: HandSetup) {
  return poker.create({
    seatCount: setup.stacks.length,
    options: optionsOf(setup),
    seed: setup.seed ?? "seed",
  });
}

/**
 * "fold", "check", "call", "bet 300" or "raise 300". For the draw: "draw"
 * to keep all cards, or "draw AS KD" to throw those cards away.
 */
export function action(text: string): PokerAction {
  const [type, amount] = text.split(" ");
  if (type === "draw") {
    return { type, discard: cards(text.slice("draw ".length)) };
  }
  if (type === "bet" || type === "raise") {
    return { type, amount: Number(amount) };
  }
  return { type } as PokerAction;
}

/** Each action is done by the seat whose turn it is. */
export function play(start: PokerState, ...actions: string[]) {
  let state = start;
  const events: PokerEvent[] = [];
  for (const text of actions) {
    const step = poker.apply(state, state.turn!, action(text));
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/**
 * The same hand with other cards. `holes` gives the hole cards of each
 * seat that has cards, by seat number. `board` gives the next cards that
 * come on the board. All other cards go to the deck after them.
 */
export function withCards(
  state: PokerState,
  holes: Record<Seat, string>,
  board = "",
): PokerState {
  const next: PokerState = cloneData(state);
  next.seats.forEach((entry, seat) => {
    if (entry) entry.cards = cards(holes[seat]!);
  });
  const used = new Set([
    ...next.seats.flatMap((entry) => entry?.cards ?? []),
    ...next.board,
    ...next.muck,
    ...cards(board),
  ]);
  next.deck = [
    ...cards(board),
    ...standardDeck().filter((card) => !used.has(card)),
  ];
  return next;
}

/** Every card in the state, wherever it is. */
export function allCards(state: PokerState): Card[] {
  return [
    ...state.seats.flatMap((entry) => entry?.cards ?? []),
    ...state.board,
    ...state.deck,
    ...state.muck,
  ];
}

/** All the chips of the hand: in the stacks and in the middle. */
export function allChips(state: PokerState): number {
  return state.seats.reduce(
    (sum, entry) =>
      sum +
      (entry?.stack ?? 0) +
      (state.phase === "finished" ? 0 : (entry?.committed ?? 0)),
    0,
  );
}

export function eventsOf<T extends PokerEvent["type"]>(
  events: PokerEvent[],
  type: T,
) {
  return events.filter((event) => event.type === type) as Extract<
    PokerEvent,
    { type: T }
  >[];
}

/** The stack of each seat, by seat number. */
export function stacks(state: PokerState) {
  return state.seats.map((entry) => entry && entry.stack);
}

/** What each seat won or lost, by seat number. */
export function nets(state: PokerState) {
  return poker.result(state)!.seats.map((entry) => entry && entry.net);
}
