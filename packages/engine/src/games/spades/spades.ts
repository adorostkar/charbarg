import { rankOf, standardDeck, suitOf, type Card } from "../../core/cards.ts";
import { cloneData } from "../../core/clone.ts";
import {
  IllegalActionError,
  type Game,
  type Seat,
  type Viewer,
} from "../../core/game.ts";
import { createRng, seedRng, type Rng } from "../../core/rng.ts";
import { shuffle } from "../../core/shuffle.ts";
import { lowestCard } from "../../trick/choose.ts";
import { teamOf } from "../../trick/teams.ts";
import { followSuitCards, nextSeat, winningPlay } from "../../trick/trick.ts";
import {
  canBidSpadesBlindNil,
  scoreSpadesHand,
  spadesMatchWinner,
  type SpadesBid,
} from "./scoring.ts";
import {
  SPADES_HAND_SIZE,
  SPADES_MAX_BID,
  SPADES_SEATS,
  type SpadesAction,
  type SpadesEvent,
  type SpadesHandSummary,
  type SpadesResult,
  type SpadesState,
  type SpadesTypes,
} from "./types.ts";

/** The bids a seat may make once it has looked at its cards. */
const OPEN_BIDS: readonly SpadesBid[] = [
  "nil",
  ...Array.from({ length: SPADES_MAX_BID }, (_, i) => i + 1),
];

function handOf(state: SpadesState, seat: Seat): Card[] {
  const hand = Number.isInteger(seat) ? state.hands[seat] : undefined;
  if (!hand) throw new Error(`no such seat: ${seat}`);
  return hand;
}

/** Shuffle and deal 13 cards to every seat. */
function startHand(
  state: SpadesState,
  dealer: Seat,
  rng: Rng,
  events: SpadesEvent[],
): void {
  const firstSeat = nextSeat(dealer, SPADES_SEATS);
  const deck = shuffle(standardDeck(), rng);
  state.handNumber += 1;
  state.dealer = dealer;
  state.phase = "bidding";
  // The seat after the dealer gets the first cards and bids first.
  state.turn = firstSeat;
  state.hands = [[], [], [], []];
  let seat = firstSeat;
  for (let i = 0; i < SPADES_SEATS; i++) {
    handOf(state, seat).push(...deck.splice(0, SPADES_HAND_SIZE));
    seat = nextSeat(seat, SPADES_SEATS);
  }
  // The cards of a seat that may bid Blind Nil stay face down for now.
  state.looked = state.hands.map(
    (_, seat) => !canBidSpadesBlindNil(state.score, seat),
  );
  state.bids = [null, null, null, null];
  state.spadesBroken = false;
  state.trick = [];
  state.completedTricks = [];
  state.tricksWon = [0, 0, 0, 0];
  events.push({ type: "handStarted", handNumber: state.handNumber, dealer });
  events.push({ type: "dealt", firstSeat, count: SPADES_HAND_SIZE });
}

function look(state: SpadesState, seat: Seat, events: SpadesEvent[]): void {
  state.looked[seat] = true;
  events.push({ type: "looked", seat });
}

function bid(
  state: SpadesState,
  seat: Seat,
  amount: SpadesBid,
  events: SpadesEvent[],
): void {
  state.bids[seat] = amount;
  // A seat that bid Blind Nil may look at its cards now.
  state.looked[seat] = true;
  events.push({ type: "bid", seat, bid: amount });
  const next = nextSeat(seat, SPADES_SEATS);
  if (state.bids[next] === null) {
    state.turn = next;
    return;
  }
  // Every seat has bid. The seat after the dealer leads the first trick.
  state.phase = "play";
  state.turn = nextSeat(state.dealer, SPADES_SEATS);
}

function endHand(state: SpadesState, events: SpadesEvent[]): void {
  const bids = state.bids.map((seatBid) => {
    if (seatBid === null) throw new Error("a hand ended with a bid missing");
    return seatBid;
  });
  const handScore = scoreSpadesHand({
    bids,
    tricksWon: state.tricksWon,
    bags: state.bags,
  });
  const { points } = handScore;
  state.score = [state.score[0] + points[0], state.score[1] + points[1]];
  state.bags = [...handScore.bags];
  const summary: SpadesHandSummary = {
    handNumber: state.handNumber,
    dealer: state.dealer,
    bids,
    tricksWon: [...state.tricksWon],
    ...handScore,
    score: [...state.score],
  };
  state.history.push(summary);
  events.push({ type: "handEnded", ...cloneData(summary) });

  const winner = spadesMatchWinner(state.score);
  if (winner !== null) {
    state.phase = "finished";
    state.turn = null;
    events.push({ type: "matchEnded", winner, score: [...state.score] });
    return;
  }

  // The deal passes to the next seat after every hand.
  const rng = createRng(state.rng);
  startHand(state, nextSeat(state.dealer, SPADES_SEATS), rng, events);
  state.rng = rng.state();
}

function playCard(
  state: SpadesState,
  seat: Seat,
  card: Card,
  events: SpadesEvent[],
): void {
  const hand = handOf(state, seat);
  hand.splice(hand.indexOf(card), 1);
  state.trick.push({ seat, card });
  events.push({ type: "cardPlayed", seat, card });
  if (suitOf(card) === "S" && !state.spadesBroken) {
    state.spadesBroken = true;
    events.push({ type: "spadesBroken", seat });
  }

  if (state.trick.length < SPADES_SEATS) {
    state.turn = nextSeat(seat, SPADES_SEATS);
    return;
  }

  const winner = winningPlay(state.trick, "S").seat;
  state.tricksWon[winner] = (state.tricksWon[winner] ?? 0) + 1;
  state.completedTricks.push({ plays: state.trick, winner });
  events.push({
    type: "trickWon",
    seat: winner,
    team: teamOf(winner),
    plays: cloneData(state.trick),
    tricksWon: [...state.tricksWon],
  });
  state.trick = [];

  if (state.completedTricks.length === SPADES_HAND_SIZE) {
    endHand(state, events);
  } else {
    // The winner of a trick leads the next one.
    state.turn = winner;
  }
}

/** The cards a seat may play now. */
function playableCards(state: SpadesState, seat: Seat): Card[] {
  const hand = handOf(state, seat);
  if (state.trick.length > 0) return followSuitCards(hand, state.trick);
  if (state.spadesBroken) return [...hand];
  // No spade may be led before a spade is played, if the seat has a choice.
  const others = hand.filter((card) => suitOf(card) !== "S");
  return others.length > 0 ? others : [...hand];
}

function legalActions(state: SpadesState, seat: Seat): SpadesAction[] {
  if (state.turn === null || seat !== state.turn) return [];
  if (state.phase === "bidding") {
    // A seat with its cards face down bids Blind Nil or looks at them.
    if (!state.looked[seat]) {
      return [{ type: "bid", bid: "blindNil" }, { type: "look" }];
    }
    return OPEN_BIDS.map((amount) => ({ type: "bid", bid: amount }));
  }
  return playableCards(state, seat).map((card) => ({ type: "playCard", card }));
}

/** True if `given` (which may be any data from a browser) means `legal`. */
function isSameAction(legal: SpadesAction, given: unknown): boolean {
  if (typeof given !== "object" || given === null) return false;
  const action = given as Record<string, unknown>;
  if (action.type !== legal.type) return false;
  switch (legal.type) {
    case "look":
      return true;
    case "bid":
      return action.bid === legal.bid;
    case "playCard":
      return action.card === legal.card;
  }
}

function result(state: SpadesState): SpadesResult | null {
  if (state.phase !== "finished") return null;
  const winner = spadesMatchWinner(state.score);
  if (winner === null) throw new Error("a finished match has no winner");
  return { winner, score: [...state.score] };
}

/**
 * A simple count of the tricks a hand should win. An ace is a trick. So is
 * the king of spades with one more spade, the queen of spades with two
 * more, and every spade after the third. A king of another suit with one
 * more card of its suit is half a trick.
 */
export function spadesTrickCount(hand: readonly Card[]): number {
  const lengthOf = (card: Card) =>
    hand.filter((other) => suitOf(other) === suitOf(card)).length;
  let tricks = 0;
  for (const card of hand) {
    const rank = rankOf(card);
    const length = lengthOf(card);
    if (rank === "A") tricks += 1;
    else if (suitOf(card) !== "S")
      tricks += rank === "K" && length > 1 ? 0.5 : 0;
    else if (rank === "K") tricks += length > 1 ? 1 : 0;
    else if (rank === "Q") tricks += length > 2 ? 1 : 0;
  }
  const spades = hand.filter((card) => suitOf(card) === "S").length;
  return tricks + Math.max(0, spades - 3);
}

/**
 * A careful bid for a hand: the tricks it should win, but 1 at least. A
 * half trick does not count, and the bid is never Nil.
 */
export function spadesSimpleBid(hand: readonly Card[]): number {
  return Math.min(
    SPADES_MAX_BID,
    Math.max(1, Math.floor(spadesTrickCount(hand))),
  );
}

export const spades: Game<SpadesTypes> = {
  id: "spades",
  minSeats: SPADES_SEATS,
  maxSeats: SPADES_SEATS,

  create({ seatCount, options, seed }) {
    if (seatCount !== SPADES_SEATS) {
      throw new Error(`Spades needs ${SPADES_SEATS} seats, got ${seatCount}`);
    }
    const isEmpty =
      typeof options === "object" &&
      options !== null &&
      Object.keys(options).length === 0;
    if (!isEmpty) throw new Error("Spades has no options");

    const rng = createRng(seedRng(seed));
    const events: SpadesEvent[] = [];
    const state: SpadesState = {
      rng: rng.state(),
      phase: "bidding",
      handNumber: 0,
      dealer: 0,
      turn: null,
      hands: [[], [], [], []],
      looked: [true, true, true, true],
      bids: [null, null, null, null],
      spadesBroken: false,
      trick: [],
      completedTricks: [],
      tricksWon: [0, 0, 0, 0],
      score: [0, 0],
      bags: [0, 0],
      history: [],
    };
    // The first dealer is chosen at random.
    startHand(state, rng.int(SPADES_SEATS), rng, events);
    state.rng = rng.state();
    return { state, events };
  },

  seatsToAct: (state) => (state.turn === null ? [] : [state.turn]),

  legalActions,

  apply(state, seat, action) {
    if (state.phase === "finished") {
      throw new IllegalActionError("the match is over");
    }
    if (seat !== state.turn) {
      throw new IllegalActionError(`it is not the turn of seat ${seat}`);
    }
    const chosen = legalActions(state, seat).find((legal) =>
      isSameAction(legal, action),
    );
    if (!chosen) {
      throw new IllegalActionError("this action is not allowed now");
    }

    const next = cloneData(state);
    const events: SpadesEvent[] = [];
    switch (chosen.type) {
      case "look":
        look(next, seat, events);
        break;
      case "bid":
        bid(next, seat, chosen.bid, events);
        break;
      case "playCard":
        playCard(next, seat, chosen.card, events);
        break;
    }
    return { state: next, events };
  },

  defaultAction(state, seat) {
    if (state.turn === null || seat !== state.turn) {
      throw new IllegalActionError(`seat ${seat} has nothing to do`);
    }
    if (state.phase === "bidding") {
      if (!state.looked[seat]) return { type: "look" };
      return { type: "bid", bid: spadesSimpleBid(handOf(state, seat)) };
    }
    const cards = playableCards(state, seat);
    return { type: "playCard", card: lowestCard(cards, "S") };
  },

  view(state, viewer: Viewer) {
    const own = viewer === "spectator" ? [] : handOf(state, viewer);
    const hasLooked = viewer !== "spectator" && state.looked[viewer] === true;
    return cloneData({
      viewer,
      phase: state.phase,
      handNumber: state.handNumber,
      dealer: state.dealer,
      turn: state.turn,
      hand: hasLooked ? own : [],
      looked: state.looked,
      cardCounts: state.hands.map((cards) => cards.length),
      bids: state.bids,
      spadesBroken: state.spadesBroken,
      trick: state.trick,
      completedTricks: state.completedTricks,
      tricksWon: state.tricksWon,
      score: state.score,
      bags: state.bags,
      history: state.history,
      legalActions: viewer === "spectator" ? [] : legalActions(state, viewer),
      result: result(state),
    });
  },

  result,
};
