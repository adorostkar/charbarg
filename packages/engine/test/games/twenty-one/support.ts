import {
  twentyOne,
  twentyOneShoeCards,
  startTwentyOneRound,
  type Card,
  type Seat,
  type TwentyOneAction,
  type TwentyOneEvent,
  type TwentyOneShoe,
  type TwentyOneState,
} from "../../../src/index.ts";

/** A whole shoe that deals the given cards first, in this order. */
export function shoeWith(top: Card[]): TwentyOneShoe {
  const rest = twentyOneShoeCards();
  for (const card of top) {
    const at = rest.indexOf(card);
    if (at < 0) throw new Error(`more than 6 of ${card} asked for`);
    rest.splice(at, 1);
  }
  return { cards: [...top, ...rest], discards: [] };
}

export interface Deal {
  /** The first two cards of each seat, from seat 0 on. */
  players: [Card, Card][];
  /** The dealer's up card, then the hole card. */
  dealer: [Card, Card];
  /** The cards that come out of the shoe after the deal, in order. */
  next?: Card[];
  /** The bet of each seat. 100 if not given. */
  bets?: number[];
  /** The chips of each seat. 1000 if not given. */
  stacks?: number[];
}

/** The order in which the cards of a deal come out of the shoe. */
export function dealOrder({ players, dealer, next = [] }: Deal): Card[] {
  return [
    ...players.map((cards) => cards[0]),
    dealer[0],
    ...players.map((cards) => cards[1]),
    dealer[1],
    ...next,
  ];
}

type ActionOrType = TwentyOneAction | "hit" | "stand" | "double" | "split";

/** Each action is done by the first seat that must act. */
export function act(start: TwentyOneState, ...actions: ActionOrType[]) {
  let state = start;
  const events: TwentyOneEvent[] = [];
  for (const item of actions) {
    const action = typeof item === "string" ? { type: item } : item;
    const seat = twentyOne.seatsToAct(state)[0];
    if (seat === undefined) throw new Error("no seat can act");
    const step = twentyOne.apply(state, seat, action);
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/** Start a round, let every seat bet, and deal the given cards. */
export function dealt(deal: Deal) {
  const start = startTwentyOneRound({
    stacks: deal.stacks ?? deal.players.map(() => 1000),
    shoe: shoeWith(dealOrder(deal)),
    seed: "test",
  });
  const bets = deal.players.map((_, seat): TwentyOneAction => ({
    type: "bet",
    amount: deal.bets?.[seat] ?? 100,
  }));
  const { state, events } = act(start.state, ...bets);
  return { state, events: [...start.events, ...events] };
}

/** Deal the cards and play the actions, each by the seat that must act. */
export function playRound(deal: Deal, ...actions: ActionOrType[]) {
  const start = dealt(deal);
  const { state, events } = act(start.state, ...actions);
  return { state, events: [...start.events, ...events] };
}

/** What the seat won or lost in a round that is over. */
export function netOf(state: TwentyOneState, seat: Seat = 0): number {
  const result = twentyOne.result(state);
  if (!result) throw new Error("the round is not over");
  return result.seats[seat]!.net;
}

/** Every card in the state, wherever it is. */
export function allCards(state: TwentyOneState): Card[] {
  return [
    ...state.shoe.cards,
    ...state.shoe.discards,
    ...state.dealer.cards,
    ...state.seats.flatMap((player) =>
      player ? player.hands.flatMap((hand) => hand.cards) : [],
    ),
  ];
}

export function eventsOf<T extends TwentyOneEvent["type"]>(
  events: TwentyOneEvent[],
  type: T,
) {
  return events.filter((event) => event.type === type) as Extract<
    TwentyOneEvent,
    { type: T }
  >[];
}
