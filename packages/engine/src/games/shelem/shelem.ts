import {
  aceHighValue,
  rankOf,
  standardDeck,
  suitOf,
  SUITS,
  type Card,
  type Suit,
} from "../../core/cards.ts";
import { cloneData } from "../../core/clone.ts";
import {
  IllegalActionError,
  type Game,
  type Seat,
  type Viewer,
} from "../../core/game.ts";
import { createRng, seedRng, type Rng } from "../../core/rng.ts";
import { shuffle } from "../../core/shuffle.ts";
import { lowestCard, pickCard } from "../../trick/choose.ts";
import { sortedCards, tablePack } from "../../trick/pack.ts";
import { otherTeam, teamOf } from "../../trick/teams.ts";
import { followSuitCards, nextSeat, winningPlay } from "../../trick/trick.ts";
import {
  scoreShelemHand,
  SHELEM_HAND_POINTS,
  SHELEM_TRICK_POINTS,
  shelemMatchWinner,
  shelemPointsIn,
  shelemRules,
  type ShelemBid,
} from "./scoring.ts";
import {
  SHELEM_BID_STEP,
  SHELEM_HAND_SIZE,
  SHELEM_MIN_BID,
  SHELEM_REDEAL_LIMIT,
  SHELEM_SEATS,
  SHELEM_WIDOW_SIZE,
  type ShelemAction,
  type ShelemCall,
  type ShelemEvent,
  type ShelemHandSummary,
  type ShelemLegal,
  type ShelemResult,
  type ShelemState,
  type ShelemTypes,
} from "./types.ts";

/** Every bid there is, from the lowest to the highest. */
export const SHELEM_BIDS: readonly ShelemBid[] = [
  ...Array.from(
    { length: (SHELEM_HAND_POINTS - SHELEM_MIN_BID) / SHELEM_BID_STEP + 1 },
    (_, i) => SHELEM_MIN_BID + i * SHELEM_BID_STEP,
  ),
  "shelem",
  "blindShelem",
];

function handOf(state: ShelemState, seat: Seat): Card[] {
  const hand = Number.isInteger(seat) ? state.hands[seat] : undefined;
  if (!hand) throw new Error(`no such seat: ${seat}`);
  return hand;
}

/** The highest bid so far and the seat that made it. */
function highestCall(bidding: readonly ShelemCall[]) {
  const call = bidding.findLast((item) => item.bid !== "pass");
  return call ? { seat: call.seat, bid: call.bid as ShelemBid } : null;
}

/** The seats that have not passed, in seat order. */
function biddersLeft(bidding: readonly ShelemCall[]): Seat[] {
  const passed = new Set(
    bidding.filter((call) => call.bid === "pass").map((call) => call.seat),
  );
  return [0, 1, 2, 3].filter((seat) => !passed.has(seat));
}

/**
 * True if the first two seats passed and nobody has bid. The seat in turn,
 * the one before the dealer, makes the last call: if it passes too, the
 * cards are dealt again and the dealer is not asked.
 */
export function isShelemLastCall(bidding: readonly ShelemCall[]): boolean {
  return (
    bidding.length === SHELEM_SEATS - 2 &&
    bidding.every((item) => item.bid === "pass")
  );
}

/**
 * How many times the cards of this hand were dealt again. A match that was
 * stored before this rule has no count yet.
 */
function redealsOf(state: ShelemState): number {
  return state.redeals ?? 0;
}

/**
 * With a light shuffle the cards are dealt 4 at a time, three times round
 * the table. The last 4 cards of the pack are the widow. The pack is cut
 * at a random place, so it makes no difference when the widow is dealt.
 */
const SHELEM_PACKETS = [4, 4, 4];

/**
 * Shuffle, deal 12 cards to every seat and 4 to the widow. The dealer
 * deals, and the bidding starts with the seat after the dealer.
 */
function deal(state: ShelemState, rng: Rng, events: ShelemEvent[]): void {
  const firstSeat = nextSeat(state.dealer, SHELEM_SEATS);
  const level = state.options.shuffle;
  // After a full shuffle it makes no difference how the cards are dealt:
  // every seat gets its 12 cards at once.
  const deck = level
    ? tablePack(rng, level, SHELEM_PACKETS)
    : shuffle(standardDeck(), rng);
  const packets = level ? SHELEM_PACKETS : [SHELEM_HAND_SIZE];
  state.phase = "bidding";
  // The seat after the dealer gets the first cards and makes the first call.
  state.turn = firstSeat;
  state.hands = [[], [], [], []];
  for (const size of packets) {
    let seat = firstSeat;
    for (let i = 0; i < SHELEM_SEATS; i++) {
      handOf(state, seat).push(...deck.splice(0, size));
      seat = nextSeat(seat, SHELEM_SEATS);
    }
  }
  state.widow = deck;
  if (level) {
    // The order in which the cards came says something about the pack.
    state.hands = state.hands.map(sortedCards);
    state.widow = sortedCards(state.widow);
  }
  state.discard = [];
  state.bidding = [];
  state.declarer = null;
  state.bid = null;
  state.trump = null;
  state.trick = [];
  state.completedTricks = [];
  state.tricksWon = [0, 0];
  state.trickPoints = [0, 0];
  events.push({
    type: "dealt",
    firstSeat,
    count: SHELEM_HAND_SIZE,
    widow: SHELEM_WIDOW_SIZE,
  });
}

/** Start the next hand of the match: `dealer` deals. */
function startHand(
  state: ShelemState,
  dealer: Seat,
  rng: Rng,
  events: ShelemEvent[],
): void {
  state.handNumber += 1;
  state.dealer = dealer;
  state.redeals = 0;
  events.push({ type: "handStarted", handNumber: state.handNumber, dealer });
  deal(state, rng, events);
}

/**
 * Nobody bid. The same dealer deals the same hand again, with a new
 * shuffle. The score and the hand number do not change.
 */
function redeal(state: ShelemState, events: ShelemEvent[]): void {
  state.redeals = redealsOf(state) + 1;
  events.push({
    type: "allPassed",
    handNumber: state.handNumber,
    dealer: state.dealer,
    redeals: state.redeals,
  });
  const rng = createRng(state.rng);
  deal(state, rng, events);
  state.rng = rng.state();
}

function endBidding(
  state: ShelemState,
  declarer: Seat,
  bid: ShelemBid,
  events: ShelemEvent[],
): void {
  state.declarer = declarer;
  state.bid = bid;
  state.turn = declarer;
  events.push({ type: "biddingEnded", declarer, bid });
  if (bid === "blindShelem") {
    // The widow stays face down. The declarer leads at once.
    state.phase = "play";
    return;
  }
  const count = state.widow.length;
  handOf(state, declarer).push(...state.widow);
  state.widow = [];
  state.phase = "discard";
  events.push({ type: "widowTaken", seat: declarer, count });
}

function call(
  state: ShelemState,
  seat: Seat,
  bid: ShelemBid | "pass",
  events: ShelemEvent[],
): void {
  state.bidding.push({ seat, bid });
  events.push(
    bid === "pass" ? { type: "passed", seat } : { type: "bid", seat, bid },
  );

  const high = highestCall(state.bidding);
  const left = biddersLeft(state.bidding);
  // The bidding is over when one bidder is left, or when no bid can be higher.
  if (high && (left.length === 1 || high.bid === SHELEM_BIDS.at(-1))) {
    endBidding(state, high.seat, high.bid, events);
    return;
  }
  // The three seats after the dealer passed. The dealer is not asked. A
  // match stored under the old rule may have the dealer as the fourth pass.
  if (!high && left.length <= 1) {
    redeal(state, events);
    return;
  }
  let next = nextSeat(seat, SHELEM_SEATS);
  while (!left.includes(next)) next = nextSeat(next, SHELEM_SEATS);
  state.turn = next;
}

function discard(
  state: ShelemState,
  seat: Seat,
  cards: readonly Card[],
  events: ShelemEvent[],
): void {
  const hand = handOf(state, seat);
  for (const card of cards) hand.splice(hand.indexOf(card), 1);
  state.discard = [...cards];
  state.phase = "play";
  // The declarer leads the first trick.
  state.turn = seat;
  events.push({ type: "discarded", seat, count: cards.length });
}

function endHand(state: ShelemState, events: ShelemEvent[]): void {
  const { declarer, bid, trump } = state;
  if (declarer === null || bid === null || trump === null) {
    throw new Error("a hand ended with no declarer, bid or trump");
  }
  const declarerTeam = teamOf(declarer);
  // The 4 cards that were not played count as one more trick for the
  // declarer's team: the cards put down, or the widow in a Blind Shelem.
  const made: [number, number] = [...state.trickPoints];
  made[declarerTeam] +=
    SHELEM_TRICK_POINTS + shelemPointsIn([...state.discard, ...state.widow]);
  const { success, points } = scoreShelemHand({
    declarerTeam,
    bid,
    defenderPoints: made[otherTeam(declarerTeam)],
    totals: state.score,
    rules: state.options,
  });
  state.score = [state.score[0] + points[0], state.score[1] + points[1]];
  const summary: ShelemHandSummary = {
    handNumber: state.handNumber,
    dealer: state.dealer,
    redeals: redealsOf(state),
    declarer,
    bid,
    trump,
    made,
    success,
    points,
    score: [...state.score],
  };
  state.history.push(summary);
  events.push({ type: "handEnded", ...cloneData(summary) });

  const winner = shelemMatchWinner(state.score);
  if (winner !== null) {
    state.phase = "finished";
    state.turn = null;
    events.push({ type: "matchEnded", winner, score: [...state.score] });
    return;
  }

  // The deal passes to the next seat after every hand.
  const rng = createRng(state.rng);
  startHand(state, nextSeat(state.dealer, SHELEM_SEATS), rng, events);
  state.rng = rng.state();
}

function playCard(
  state: ShelemState,
  seat: Seat,
  card: Card,
  events: ShelemEvent[],
): void {
  const hand = handOf(state, seat);
  hand.splice(hand.indexOf(card), 1);
  state.trick.push({ seat, card });
  events.push({ type: "cardPlayed", seat, card });
  if (state.trump === null) {
    // The first card of the hand, led by the declarer, makes trump.
    state.trump = suitOf(card);
    events.push({ type: "trumpChosen", seat, suit: state.trump });
  }

  if (state.trick.length < SHELEM_SEATS) {
    state.turn = nextSeat(seat, SHELEM_SEATS);
    return;
  }

  const winner = winningPlay(state.trick, state.trump).seat;
  const team = teamOf(winner);
  const points =
    SHELEM_TRICK_POINTS + shelemPointsIn(state.trick.map((play) => play.card));
  state.tricksWon[team] += 1;
  state.trickPoints[team] += points;
  state.completedTricks.push({ plays: state.trick, winner, points });
  events.push({
    type: "trickWon",
    seat: winner,
    team,
    plays: cloneData(state.trick),
    points,
    tricksWon: [...state.tricksWon],
    trickPoints: [...state.trickPoints],
  });
  state.trick = [];

  // Every trick is played, also when the bid is already made or lost.
  if (state.completedTricks.length === SHELEM_HAND_SIZE) {
    endHand(state, events);
  } else {
    // The winner of a trick leads the next one.
    state.turn = winner;
  }
}

function legalActions(state: ShelemState, seat: Seat): ShelemLegal[] {
  if (state.turn === null || seat !== state.turn) return [];
  if (state.phase === "bidding") {
    const high = highestCall(state.bidding);
    const bids = SHELEM_BIDS.slice(
      high ? SHELEM_BIDS.indexOf(high.bid) + 1 : 0,
    );
    const legal: ShelemLegal[] = bids.map((bid) => ({ type: "bid", bid }));
    // Every seat may pass. The dealer is asked only after a bid: if the
    // three seats before it pass, the cards are dealt again.
    legal.push({ type: "pass" });
    return legal;
  }
  if (state.phase === "discard") {
    const from = [...handOf(state, seat)];
    return [{ type: "discard", count: SHELEM_WIDOW_SIZE, from }];
  }
  return followSuitCards(handOf(state, seat), state.trick).map((card) => ({
    type: "playCard",
    card,
  }));
}

/**
 * The action that `given` (which may be any data from a browser) means, if
 * it fits the legal entry. `null` if it does not fit.
 */
function toAction(legal: ShelemLegal, given: unknown): ShelemAction | null {
  if (typeof given !== "object" || given === null) return null;
  const action = given as Record<string, unknown>;
  if (action.type !== legal.type) return null;
  switch (legal.type) {
    case "pass":
      return legal;
    case "bid":
      return action.bid === legal.bid ? legal : null;
    case "playCard":
      return action.card === legal.card ? legal : null;
    case "discard": {
      const cards: unknown = action.cards;
      const from: readonly unknown[] = legal.from;
      const fits =
        Array.isArray(cards) &&
        cards.length === legal.count &&
        new Set(cards).size === legal.count &&
        cards.every((card) => from.includes(card));
      return fits ? { type: "discard", cards: [...cards] as Card[] } : null;
    }
  }
}

function result(state: ShelemState): ShelemResult | null {
  if (state.phase !== "finished") return null;
  const winner = shelemMatchWinner(state.score);
  if (winner === null) throw new Error("a finished match has no winner");
  return { winner, score: [...state.score] };
}

/**
 * The suit a hand would like most as trump: the suit with the most cards.
 * Ties go to the suit with the higher cards.
 */
export function shelemTrumpSuit(hand: readonly Card[]): Suit {
  const strength = (suit: Suit) =>
    hand
      .filter((card) => suitOf(card) === suit)
      .reduce((sum, card) => sum + 100 + aceHighValue(card), 0);
  return SUITS.reduce((best, suit) =>
    strength(suit) > strength(best) ? suit : best,
  );
}

/**
 * A simple choice of 4 cards to put down. Their points are safe for the
 * declarer's team, so tens and fives go first, then the lowest cards. Aces
 * and cards of the longest suit are kept as long as possible.
 */
export function shelemDiscard(hand: readonly Card[]): Card[] {
  const trump = shelemTrumpSuit(hand);
  const cost = (card: Card) => {
    const rank = rankOf(card);
    const keep =
      rank === "A"
        ? 100
        : rank === "T"
          ? 0
          : rank === "5"
            ? 1
            : aceHighValue(card);
    return (suitOf(card) === trump ? 200 : 0) + keep;
  };
  return [...hand]
    .sort((a, b) => cost(a) - cost(b))
    .slice(0, SHELEM_WIDOW_SIZE);
}

/** A simple first lead for the declarer: the top card of the longest suit. */
export function shelemFirstLead(hand: readonly Card[]): Card {
  const trump = shelemTrumpSuit(hand);
  return pickCard(
    hand.filter((card) => suitOf(card) === trump),
    (card) => -aceHighValue(card),
  );
}

export const shelem: Game<ShelemTypes> = {
  id: "shelem",
  minSeats: SHELEM_SEATS,
  maxSeats: SHELEM_SEATS,

  create({ seatCount, options, seed }) {
    if (seatCount !== SHELEM_SEATS) {
      throw new Error(`Shelem needs ${SHELEM_SEATS} seats, got ${seatCount}`);
    }
    const rng = createRng(seedRng(seed));
    const events: ShelemEvent[] = [];
    const state: ShelemState = {
      rng: rng.state(),
      options: shelemRules(options),
      phase: "bidding",
      handNumber: 0,
      dealer: 0,
      redeals: 0,
      turn: null,
      hands: [[], [], [], []],
      widow: [],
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
    };
    // The first dealer is chosen at random.
    startHand(state, rng.int(SHELEM_SEATS), rng, events);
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
    let chosen: ShelemAction | null = null;
    for (const legal of legalActions(state, seat)) {
      chosen = toAction(legal, action);
      if (chosen) break;
    }
    if (!chosen) {
      throw new IllegalActionError("this action is not allowed now");
    }

    const next = cloneData(state);
    const events: ShelemEvent[] = [];
    switch (chosen.type) {
      case "bid":
        call(next, seat, chosen.bid, events);
        break;
      case "pass":
        call(next, seat, "pass", events);
        break;
      case "discard":
        discard(next, seat, chosen.cards, events);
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
    const hand = handOf(state, seat);
    if (state.phase === "bidding") {
      // Pass. But the seat before the dealer makes the lowest bid once the
      // hand was dealt again too often: seats that only time out must not
      // pass for ever.
      const endRedeals =
        isShelemLastCall(state.bidding) &&
        redealsOf(state) >= SHELEM_REDEAL_LIMIT;
      return endRedeals
        ? { type: "bid", bid: SHELEM_MIN_BID }
        : { type: "pass" };
    }
    if (state.phase === "discard") {
      return { type: "discard", cards: shelemDiscard(hand) };
    }
    if (state.trump === null) {
      return { type: "playCard", card: shelemFirstLead(hand) };
    }
    const cards = followSuitCards(hand, state.trick);
    return { type: "playCard", card: lowestCard(cards, state.trump) };
  },

  view(state, viewer: Viewer) {
    const hand = viewer === "spectator" ? [] : handOf(state, viewer);
    return cloneData({
      viewer,
      options: state.options,
      phase: state.phase,
      handNumber: state.handNumber,
      dealer: state.dealer,
      redeals: redealsOf(state),
      turn: state.turn,
      hand,
      cardCounts: state.hands.map((cards) => cards.length),
      widowCount: state.widow.length,
      discard: viewer === state.declarer ? state.discard : [],
      discardCount: state.discard.length,
      bidding: state.bidding,
      declarer: state.declarer,
      bid: state.bid,
      trump: state.trump,
      trick: state.trick,
      completedTricks: state.completedTricks,
      tricksWon: state.tricksWon,
      trickPoints: state.trickPoints,
      score: state.score,
      history: state.history,
      legalActions: viewer === "spectator" ? [] : legalActions(state, viewer),
      result: result(state),
    });
  },

  result,
};
