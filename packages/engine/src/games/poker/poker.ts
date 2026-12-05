import { isCard, standardDeck, type Card } from "../../core/cards.ts";
import { cloneData } from "../../core/clone.ts";
import {
  IllegalActionError,
  type Game,
  type Seat,
  type Viewer,
} from "../../core/game.ts";
import { createRng, seedRng } from "../../core/rng.ts";
import { shuffle } from "../../core/shuffle.ts";
import {
  bestHand,
  bestOmahaHand,
  evaluateFive,
  type PokerHand,
} from "./hand.ts";
import {
  awardPots,
  buildPots,
  uncalledBet,
  type PokerPotResult,
  type PotEntry,
} from "./pots.ts";
import { checkPokerOptions } from "./setup.ts";
import {
  POKER_DRAW_MAX,
  POKER_MAX_SEATS,
  POKER_MIN_SEATS,
  type PokerAction,
  type PokerBlind,
  type PokerEvent,
  type PokerLegal,
  type PokerSeatState,
  type PokerState,
  type PokerStreet,
  type PokerTypes,
  type PokerVariant,
} from "./types.ts";

interface VariantRules {
  /** How many hole cards each seat gets. */
  holeCards: number;
  /** With a pot limit, a bet or a raise can be no more than the pot. */
  potLimit: boolean;
  /** True for a game with a draw and no board. */
  draw: boolean;
}

const VARIANTS: Record<PokerVariant, VariantRules> = {
  holdem: { holeCards: 2, potLimit: false, draw: false },
  omaha: { holeCards: 4, potLimit: true, draw: false },
  "five-card-draw": { holeCards: 5, potLimit: false, draw: true },
};

/** The cards that come on the board when each street starts. */
const STREETS: { phase: PokerStreet; cards: number }[] = [
  { phase: "flop", cards: 3 },
  { phase: "turn", cards: 1 },
  { phase: "river", cards: 1 },
];

function seatAt(state: PokerState, seat: Seat): PokerSeatState {
  const found = state.seats[seat];
  if (!found) throw new Error(`seat ${seat} is not in the hand`);
  return found;
}

/**
 * The seats with cards, in play order. The seat after `seat` is first,
 * and `seat` itself is last.
 */
function seatsAfter(state: PokerState, seat: Seat): Seat[] {
  const count = state.seats.length;
  const order: Seat[] = [];
  for (let i = 1; i <= count; i++) {
    const next = (seat + i) % count;
    if (state.seats[next]) order.push(next);
  }
  return order;
}

/** The seats that did not fold, in play order from the seat after the button. */
function seatsInHand(state: PokerState): Seat[] {
  return seatsAfter(state, state.button).filter(
    (seat) => !seatAt(state, seat).folded,
  );
}

/** True if the seat did not fold and still has chips to bet. */
function canBet(state: PokerState, seat: Seat): boolean {
  const { folded, stack } = seatAt(state, seat);
  return !folded && stack > 0;
}

/** True if a seat other than `seat` can still answer a bet. */
function othersCanBet(state: PokerState, seat: Seat): boolean {
  return seatsInHand(state).some(
    (other) => other !== seat && canBet(state, other),
  );
}

/**
 * The chips `seat` must add to stay in. It is never more than what the
 * other seats in the hand can match. This matters when a big blind is
 * all-in for less than a full blind.
 */
function toCall(state: PokerState, seat: Seat): number {
  const others = seatsInHand(state)
    .filter((other) => other !== seat)
    .map((other) => seatAt(state, other))
    .map((other) => other.bet + other.stack);
  const toMatch = Math.min(state.currentBet, Math.max(0, ...others));
  return Math.max(0, toMatch - seatAt(state, seat).bet);
}

/** True if the betting round cannot end before `seat` acts. */
function mustAct(state: PokerState, seat: Seat): boolean {
  if (!canBet(state, seat)) return false;
  if (toCall(state, seat) > 0) return true;
  return seatAt(state, seat).actedAt === null && othersCanBet(state, seat);
}

/**
 * The lowest and highest amount `seat` may bet or raise to, or `null` if
 * it may not raise. A seat that has acted may raise again only when it
 * faces a full raise: an all-in for less does not open the betting again.
 */
function raiseRange(
  state: PokerState,
  seat: Seat,
): { min: number; max: number } | null {
  const { stack, bet, actedAt } = seatAt(state, seat);
  const allIn = bet + stack;
  if (stack <= toCall(state, seat) || allIn <= state.currentBet) return null;
  if (!othersCanBet(state, seat)) return null;
  if (actedAt !== null && state.currentBet - actedAt < state.minRaise) {
    return null;
  }
  // Pot limit: the seat first calls, and may then raise by all the chips
  // that are in the middle after that call.
  const call = state.currentBet - bet;
  const potLimit = state.currentBet + totalPot(state) + call;
  const max = VARIANTS[state.variant].potLimit
    ? Math.min(allIn, potLimit)
    : allIn;
  // A seat with too few chips for a full raise may still go all-in.
  const min = Math.min(state.currentBet + state.minRaise, max);
  return { min, max };
}

function legalActions(state: PokerState, seat: Seat): PokerLegal[] {
  if (state.turn === null || seat !== state.turn) return [];
  if (state.phase === "draw") return [{ type: "draw", max: POKER_DRAW_MAX }];
  const legal: PokerLegal[] = [{ type: "fold" }];
  const call = toCall(state, seat);
  if (call === 0) {
    legal.push({ type: "check" });
  } else {
    const amount = Math.min(call, seatAt(state, seat).stack);
    legal.push({ type: "call", amount });
  }
  const range = raiseRange(state, seat);
  if (range) {
    legal.push({ type: state.currentBet === 0 ? "bet" : "raise", ...range });
  }
  return legal;
}

/**
 * The legal action that `given` means, or `null`. `given` may be any data
 * from a browser. `cards` are the hole cards of the seat.
 */
function chosenAction(
  legal: readonly PokerLegal[],
  given: unknown,
  cards: readonly Card[],
): PokerAction | null {
  if (typeof given !== "object" || given === null) return null;
  const action = given as Record<string, unknown>;
  const match = legal.find((item) => item.type === action.type);
  if (!match) return null;
  if (match.type === "draw") {
    // The cards to throw away: each one once, and all from the own hand.
    const { discard } = action;
    if (!Array.isArray(discard) || discard.length > match.max) return null;
    if (new Set(discard).size !== discard.length) return null;
    if (!discard.every((card) => isCard(card) && cards.includes(card))) {
      return null;
    }
    return { type: "draw", discard: [...discard] };
  }
  if (match.type !== "bet" && match.type !== "raise") {
    return { type: match.type };
  }
  const { amount } = action;
  if (typeof amount !== "number" || !Number.isInteger(amount)) return null;
  if (amount < match.min || amount > match.max) return null;
  return { type: match.type, amount };
}

/** All chips in the middle: the pots and the bets of this round. */
function totalPot(state: PokerState): number {
  return state.seats.reduce((sum, entry) => sum + (entry?.committed ?? 0), 0);
}

function potEntries(state: PokerState): PotEntry[] {
  return state.seats.flatMap((entry, seat) =>
    entry ? [{ seat, committed: entry.committed, folded: entry.folded }] : [],
  );
}

/** Move chips from the stack of a seat to its bet. */
function putIn(state: PokerState, seat: Seat, chips: number): void {
  const entry = seatAt(state, seat);
  entry.stack -= chips;
  entry.bet += chips;
  entry.committed += chips;
}

function postBlind(
  state: PokerState,
  seat: Seat,
  blind: PokerBlind,
  events: PokerEvent[],
): void {
  const entry = seatAt(state, seat);
  const full = blind === "small" ? state.smallBlind : state.bigBlind;
  // A seat with too few chips puts in all it has.
  const amount = Math.min(full, entry.stack);
  putIn(state, seat, amount);
  events.push({
    type: "blindPosted",
    seat,
    blind,
    amount,
    allIn: entry.stack === 0,
  });
}

/** The best hand of a seat, with the board if the game has one. */
function handOf(state: PokerState, seat: Seat): PokerHand {
  const { cards } = seatAt(state, seat);
  if (state.variant === "five-card-draw") return evaluateFive(cards);
  return state.variant === "omaha"
    ? bestOmahaHand(cards, state.board)
    : bestHand([...cards, ...state.board]);
}

/**
 * The hand a seat holds right now. `null` if the seat has no cards, or
 * fewer than five cards with the board.
 */
function handNow(state: PokerState, seat: Seat): PokerHand | null {
  const { cards } = seatAt(state, seat);
  if (cards.length === 0 || cards.length + state.board.length < 5) return null;
  return handOf(state, seat);
}

/** Pay the pots, and end the hand. */
function payOut(
  state: PokerState,
  pots: PokerPotResult[],
  events: PokerEvent[],
): void {
  pots.forEach(({ amount, winners }, pot) => {
    for (const share of winners)
      seatAt(state, share.seat).stack += share.amount;
    events.push({ type: "potWon", pot, amount, winners: cloneData(winners) });
  });
  state.phase = "finished";
  state.turn = null;
  state.result = {
    seats: state.seats.map(
      (entry) =>
        entry && { stack: entry.stack, net: entry.stack - entry.startStack },
    ),
    pots,
  };
  events.push({ type: "handEnded", seats: cloneData(state.result.seats) });
}

/**
 * End a betting round. A bet that nobody called goes back, and the other
 * bets go into the pots.
 */
function collectBets(state: PokerState, events: PokerEvent[]): void {
  const back = uncalledBet(potEntries(state));
  if (back) {
    const entry = seatAt(state, back.seat);
    entry.stack += back.amount;
    entry.committed -= back.amount;
    events.push({ type: "uncalledBetReturned", ...back });
  }
  for (const entry of state.seats) {
    if (!entry) continue;
    entry.bet = 0;
    entry.actedAt = null;
  }
  state.currentBet = 0;
  state.minRaise = state.bigBlind;
  events.push({ type: "betsCollected", pots: buildPots(potEntries(state)) });
}

/**
 * The showdown. The last seat that bet or raised in the last round shows
 * first. If nobody did, the first seat after the button shows first. The
 * others follow in play order. A seat must show to win. A seat that
 * cannot win any pot against the hands shown so far mucks without showing.
 */
function showdown(state: PokerState, events: PokerEvent[]): void {
  const inHand = seatsInHand(state);
  const first = Math.max(0, inHand.indexOf(state.lastAggressor ?? -1));
  const showOrder = [...inHand.slice(first), ...inHand.slice(0, first)];
  const hands = new Map(inHand.map((seat) => [seat, handOf(state, seat)]));
  const score = (seat: Seat) => hands.get(seat)!.score;
  const pots = buildPots(potEntries(state));

  const faceUp: Seat[] = [];
  for (const seat of showOrder) {
    const entry = seatAt(state, seat);
    const canWin = pots.some(
      (pot) =>
        pot.eligible.includes(seat) &&
        faceUp.every(
          (other) =>
            !pot.eligible.includes(other) || score(other) <= score(seat),
        ),
    );
    if (!entry.shown && !canWin) {
      events.push({ type: "mucked", seat });
      continue;
    }
    entry.shown = true;
    faceUp.push(seat);
    const hand = cloneData(hands.get(seat)!);
    events.push({ type: "showed", seat, cards: [...entry.cards], hand });
  }

  const shownScore = (seat: Seat) => (faceUp.includes(seat) ? score(seat) : -1);
  const order = seatsAfter(state, state.button);
  payOut(state, awardPots(pots, shownScore, order), events);
}

/**
 * Start a betting round after the first one. The first seat after the
 * button that can bet acts first. Returns false, and starts nothing, if
 * no bets can be made because all seats but one are all-in.
 */
function startRound(state: PokerState): boolean {
  const bettors = seatsInHand(state).filter((seat) => canBet(state, seat));
  state.lastAggressor = null;
  if (bettors.length < 2) return false;
  state.turn = bettors[0]!;
  return true;
}

/** The next seat that must still change cards, or the second round. */
function nextToDraw(state: PokerState, events: PokerEvent[]): void {
  const next = seatsInHand(state).find(
    (seat) => seatAt(state, seat).drew === null,
  );
  if (next !== undefined) {
    state.phase = "draw";
    state.turn = next;
    return;
  }
  state.phase = "afterDraw";
  if (!startRound(state)) showdown(state, events);
}

/**
 * A seat throws cards away and gets as many new ones. If the deck runs
 * out, the cards that were folded or thrown away before are shuffled and
 * are the new deck. The cards this seat throws away now are not among
 * them, so a seat never gets its own cards back.
 */
function drawCards(
  state: PokerState,
  seat: Seat,
  discard: readonly Card[],
  events: PokerEvent[],
): void {
  const entry = seatAt(state, seat);
  entry.cards = entry.cards.filter((card) => !discard.includes(card));
  for (let i = 0; i < discard.length; i++) {
    if (state.deck.length === 0) {
      const rng = createRng(state.rng);
      state.deck = shuffle(state.muck, rng);
      state.muck = [];
      state.rng = rng.state();
      events.push({ type: "deckReshuffled", count: state.deck.length });
    }
    const [card] = state.deck.splice(0, 1);
    if (!card) throw new Error("no cards left for the draw");
    entry.cards.push(card);
  }
  state.muck.push(...discard);
  entry.drew = discard.length;
  events.push({ type: "drew", seat, count: discard.length });
  nextToDraw(state, events);
}

/**
 * Go on after a betting round. Deal the next street, or go to the
 * showdown after the last one. When no more bets can be made, because all
 * seats but one are all-in, the hands are turned face up and the rest of
 * the board is dealt at once.
 *
 * In a game with a draw, the draw comes after the first round and the
 * showdown after the second. Hands stay face down until the showdown.
 */
function endRound(state: PokerState, events: PokerEvent[]): void {
  collectBets(state, events);
  if (VARIANTS[state.variant].draw) {
    if (state.phase === "beforeDraw") nextToDraw(state, events);
    else showdown(state, events);
    return;
  }
  const done = STREETS.findIndex((street) => street.phase === state.phase);
  for (const street of STREETS.slice(done + 1)) {
    const canBetOn =
      seatsInHand(state).filter((seat) => canBet(state, seat)).length >= 2;
    if (!canBetOn) {
      for (const seat of seatsInHand(state)) {
        const entry = seatAt(state, seat);
        if (entry.shown) continue;
        entry.shown = true;
        events.push({
          type: "showed",
          seat,
          cards: [...entry.cards],
          hand: null,
        });
      }
    }
    const cards = state.deck.splice(0, street.cards);
    state.board.push(...cards);
    state.phase = street.phase;
    events.push({ type: "boardDealt", street: street.phase, cards });
    if (startRound(state)) return;
  }
  showdown(state, events);
}

/** After an action by `seat`: who is next, or what comes next. */
function advance(state: PokerState, seat: Seat, events: PokerEvent[]): void {
  const inHand = seatsInHand(state);
  if (inHand.length === 1) {
    // All others folded. The last seat wins and need not show its cards.
    collectBets(state, events);
    const order = seatsAfter(state, state.button);
    const pots = buildPots(potEntries(state));
    payOut(
      state,
      awardPots(pots, () => 0, order),
      events,
    );
    return;
  }
  const next = seatsAfter(state, seat).find((other) => mustAct(state, other));
  if (next === undefined) {
    endRound(state, events);
  } else {
    state.turn = next;
  }
}

function act(
  state: PokerState,
  seat: Seat,
  action: PokerAction,
  events: PokerEvent[],
): void {
  if (action.type === "draw") {
    drawCards(state, seat, action.discard, events);
    return;
  }
  const entry = seatAt(state, seat);
  const before = entry.bet;
  if (action.type === "fold") {
    entry.folded = true;
    state.muck.push(...entry.cards.splice(0));
  } else if (action.type === "check" || action.type === "call") {
    putIn(state, seat, Math.min(toCall(state, seat), entry.stack));
    entry.actedAt = state.currentBet;
  } else {
    const raisedBy = action.amount - state.currentBet;
    putIn(state, seat, action.amount - entry.bet);
    // Only a full raise sets the size of the next raise.
    if (raisedBy >= state.minRaise) state.minRaise = raisedBy;
    state.currentBet = action.amount;
    state.lastAggressor = seat;
    entry.actedAt = action.amount;
  }
  events.push({
    type: "acted",
    seat,
    action: action.type,
    added: entry.bet - before,
    bet: entry.bet,
    allIn: !entry.folded && entry.stack === 0,
  });
  advance(state, seat, events);
}

/** True if the viewer is a seat of the table. Throws if it is no seat. */
function isSeat(state: PokerState, viewer: Viewer): viewer is Seat {
  if (viewer === "spectator") return false;
  if (!Number.isInteger(viewer) || !(viewer in state.seats)) {
    throw new Error(`no such seat: ${viewer}`);
  }
  return true;
}

export const poker: Game<PokerTypes> = {
  id: "poker",
  minSeats: POKER_MIN_SEATS,
  maxSeats: Math.max(...Object.values(POKER_MAX_SEATS)),

  create({ seatCount, options, seed }) {
    const setup = checkPokerOptions(seatCount, options);
    const rng = createRng(seedRng(seed));
    const deck = shuffle(standardDeck(), rng);
    const rules = VARIANTS[setup.variant];
    const state: PokerState = {
      rng: rng.state(),
      variant: setup.variant,
      smallBlind: setup.smallBlind,
      bigBlind: setup.bigBlind,
      button: setup.button,
      smallBlindSeat: setup.button,
      bigBlindSeat: setup.button,
      phase: rules.draw ? "beforeDraw" : "preflop",
      turn: null,
      seats: setup.seats.map(
        (seat) =>
          seat && {
            startStack: seat.stack,
            stack: seat.stack,
            bet: 0,
            committed: 0,
            folded: false,
            actedAt: null,
            cards: [],
            shown: false,
            drew: null,
          },
      ),
      board: [],
      deck,
      muck: [],
      currentBet: setup.bigBlind,
      minRaise: setup.bigBlind,
      lastAggressor: null,
      result: null,
    };

    // With two seats, the button is the small blind and acts first.
    const order = seatsAfter(state, state.button);
    const small = order.length === 2 ? state.button : order[0]!;
    const big = order.length === 2 ? order[0]! : order[1]!;
    state.smallBlindSeat = small;
    state.bigBlindSeat = big;

    const events: PokerEvent[] = [
      {
        type: "handStarted",
        variant: state.variant,
        button: state.button,
        smallBlindSeat: state.smallBlindSeat,
        bigBlindSeat: state.bigBlindSeat,
        stacks: setup.seats.map((seat) => seat && seat.stack),
      },
    ];
    const isNew = (seat: Seat) => setup.seats[seat]?.postsBigBlind === true;
    postBlind(state, small, isNew(small) ? "post" : "small", events);
    postBlind(state, big, "big", events);
    for (const seat of seatsAfter(state, big)) {
      if (seat !== small && seat !== big && isNew(seat)) {
        postBlind(state, seat, "post", events);
      }
    }

    const count = rules.holeCards;
    for (let i = 0; i < count; i++) {
      for (const seat of order) {
        seatAt(state, seat).cards.push(...state.deck.splice(0, 1));
      }
    }
    events.push({ type: "dealt", seats: order, count });

    // The seat after the big blind acts first.
    advance(state, big, events);
    return { state, events };
  },

  seatsToAct: (state) => (state.turn === null ? [] : [state.turn]),

  legalActions,

  apply(state, seat, action) {
    if (state.phase === "finished") {
      throw new IllegalActionError("the hand is over");
    }
    if (seat !== state.turn) {
      throw new IllegalActionError(`it is not the turn of seat ${seat}`);
    }
    const chosen = chosenAction(
      legalActions(state, seat),
      action,
      seatAt(state, seat).cards,
    );
    if (!chosen) {
      throw new IllegalActionError("this action is not allowed now");
    }
    const next = cloneData(state);
    const events: PokerEvent[] = [];
    act(next, seat, chosen, events);
    return { state: next, events };
  },

  defaultAction(state, seat) {
    const legal = legalActions(state, seat);
    if (legal.length === 0) {
      throw new IllegalActionError(`seat ${seat} has nothing to do`);
    }
    // A seat that ran out of time checks if it can. If not, it folds.
    // In the draw it keeps its cards.
    if (state.phase === "draw") return { type: "draw", discard: [] };
    const canCheck = legal.some((action) => action.type === "check");
    return { type: canCheck ? "check" : "fold" };
  },

  view(state, viewer: Viewer) {
    const seat = isSeat(state, viewer) ? viewer : null;
    const own = seat === null ? null : state.seats[seat];
    const isOver = state.phase === "finished";
    // The chips of the rounds that are over. The bets of this round are
    // still in front of the seats.
    const collected = potEntries(state).map((entry) => ({
      ...entry,
      committed: entry.committed - seatAt(state, entry.seat).bet,
    }));
    return cloneData({
      viewer,
      variant: state.variant,
      smallBlind: state.smallBlind,
      bigBlind: state.bigBlind,
      phase: state.phase,
      button: state.button,
      smallBlindSeat: state.smallBlindSeat,
      bigBlindSeat: state.bigBlindSeat,
      turn: state.turn,
      board: state.board,
      seats: state.seats.map(
        (entry, seat) =>
          entry && {
            stack: entry.stack,
            bet: entry.bet,
            committed: entry.committed,
            folded: entry.folded,
            allIn: !isOver && !entry.folded && entry.stack === 0,
            cardCount: entry.cards.length,
            cards: entry.shown ? entry.cards : null,
            hand: entry.shown ? handNow(state, seat) : null,
            drew: entry.drew,
          },
      ),
      pots: isOver ? [] : buildPots(collected),
      totalPot: isOver ? 0 : totalPot(state),
      currentBet: state.currentBet,
      cards: own ? own.cards : [],
      // Made from the viewer's own cards and the board only.
      hand: own && seat !== null ? handNow(state, seat) : null,
      legalActions: seat === null ? [] : legalActions(state, seat),
      result: state.result,
    });
  },

  result: (state) => cloneData(state.result),
};
