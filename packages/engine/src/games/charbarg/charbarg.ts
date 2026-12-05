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
import { charbargCaptures, charbargNumber } from "./capture.ts";
import { charbargPointsSoFar, scoreCharbargHand } from "./scoring.ts";
import {
  CHARBARG_MAX_SEATS,
  CHARBARG_MIN_SEATS,
  CHARBARG_POINTS_TO_WIN,
  CHARBARG_ROUND_CARDS,
  CHARBARG_SUR_LIMIT,
  type CharbargAction,
  type CharbargEvent,
  type CharbargHandSummary,
  type CharbargResult,
  type CharbargState,
  type CharbargSur,
  type CharbargTypes,
} from "./types.ts";

/** How many sides a match with this many seats has. */
export function charbargSideCount(seatCount: number): number {
  return seatCount === 4 ? 2 : seatCount;
}

/**
 * The side of a seat. With 4 seats, the seats across the table are a team:
 * 0 and 2 are side 0, 1 and 3 are side 1. With 2 or 3 seats every seat is
 * its own side.
 */
export function charbargSideOf(seat: Seat, seatCount: number): number {
  return seat % charbargSideCount(seatCount);
}

function sideOf(state: CharbargState, seat: Seat): number {
  return charbargSideOf(seat, state.hands.length);
}

function nextSeat(state: CharbargState, seat: Seat): Seat {
  return (seat + 1) % state.hands.length;
}

function handOf(state: CharbargState, seat: Seat): Card[] {
  const hand = Number.isInteger(seat) ? state.hands[seat] : undefined;
  if (!hand) throw new Error(`no such seat: ${seat}`);
  return hand;
}

/**
 * True if these may be the first 4 cards on the table: no jack, and at
 * most two queens and two kings. A jack would take the whole table at
 * once, and three queens or kings can never all be taken.
 */
export function isCharbargFirstTable(table: readonly Card[]): boolean {
  const count = (rank: string) =>
    table.filter((card) => rankOf(card) === rank).length;
  return count("J") === 0 && count("Q") <= 2 && count("K") <= 2;
}

/**
 * Shuffle and deal the start of a hand: 4 cards to every seat, 4 cards to
 * the table, the rest is the stock. One jack among the table cards goes
 * back into the stock at a random place, and the top card of the stock
 * takes its place. If the table is still not allowed, all cards are
 * shuffled and dealt again.
 */
function dealHand(seatCount: number, rng: Rng) {
  for (;;) {
    const deck = shuffle(standardDeck(), rng);
    const hands = Array.from({ length: seatCount }, () =>
      deck.splice(0, CHARBARG_ROUND_CARDS),
    );
    const table = deck.splice(0, CHARBARG_ROUND_CARDS);
    const jacks = table.filter((card) => rankOf(card) === "J");
    if (jacks.length === 1) {
      const jack = jacks[0]!;
      table[table.indexOf(jack)] = deck.shift()!;
      deck.splice(rng.int(deck.length + 1), 0, jack);
    }
    if (isCharbargFirstTable(table)) return { hands, table, stock: deck };
  }
}

/** Give 4 cards from the stock to every seat. The seat after the dealer is first. */
function dealRound(state: CharbargState, events: CharbargEvent[]): void {
  const firstSeat = nextSeat(state, state.dealer);
  let seat = firstSeat;
  for (let i = 0; i < state.hands.length; i++) {
    handOf(state, seat).push(...state.stock.splice(0, CHARBARG_ROUND_CARDS));
    seat = nextSeat(state, seat);
  }
  events.push({ type: "dealt", firstSeat, count: CHARBARG_ROUND_CARDS });
}

function startHand(
  state: CharbargState,
  dealer: Seat,
  mustPlayOut: boolean,
  rng: Rng,
  events: CharbargEvent[],
): void {
  const seatCount = state.hands.length;
  const sides = charbargSideCount(seatCount);
  const { hands, table, stock } = dealHand(seatCount, rng);
  state.handNumber += 1;
  state.dealer = dealer;
  state.turn = nextSeat(state, dealer);
  // The seat after the dealer got the first 4 cards of the deck.
  state.hands = hands.map(
    (_, seat) => hands[(seat - state.turn! + seatCount) % seatCount]!,
  );
  state.table = table;
  state.stock = stock;
  state.captured = Array.from({ length: sides }, () => []);
  state.surs = Array.from({ length: sides }, () => 0);
  state.lastCapturer = null;
  state.mustPlayOut = mustPlayOut;
  events.push({
    type: "handStarted",
    handNumber: state.handNumber,
    dealer,
    table: [...table],
  });
  events.push({
    type: "dealt",
    firstSeat: state.turn,
    count: CHARBARG_ROUND_CARDS,
  });
}

/** Count the points of the hand. Then end the match or start a new hand. */
function endHand(state: CharbargState, events: CharbargEvent[]): void {
  if (state.table.length > 0) {
    // The last seat that captured takes what is left. If nobody captured
    // in the whole hand, the dealer takes it. This is never a sur.
    const seat = state.lastCapturer ?? state.dealer;
    state.captured[sideOf(state, seat)]!.push(...state.table);
    events.push({ type: "tableTaken", seat, cards: state.table });
    state.table = [];
  }

  const points = scoreCharbargHand(state.captured, state.surs);
  points.forEach((side, index) => {
    state.score[index]! += side.total;
  });
  const summary: CharbargHandSummary = {
    handNumber: state.handNumber,
    dealer: state.dealer,
    points,
    score: [...state.score],
  };
  state.history.push(summary);
  events.push({ type: "handEnded", ...cloneData(summary) });

  const winner = matchWinner(state.score);
  if (winner !== null) {
    state.phase = "finished";
    state.turn = null;
    events.push({ type: "matchEnded", winner, score: [...state.score] });
    return;
  }

  // The deal goes to the next seat. If the best sides are level at 62 or
  // more, the next hand is played to its last card.
  const level = Math.max(...state.score) >= CHARBARG_POINTS_TO_WIN;
  const rng = createRng(state.rng);
  startHand(state, nextSeat(state, state.dealer), level, rng, events);
  state.rng = rng.state();
}

/**
 * A seat said "per shodam": count what every side has for sure. The side
 * with the most points wins the match. If the best sides are level, the
 * count is dropped and the hand goes on. True if the match is over.
 */
function countNow(
  state: CharbargState,
  seat: Seat,
  events: CharbargEvent[],
): boolean {
  const points = state.captured.map((cards, side) =>
    charbargPointsSoFar(cards, state.surs[side]!),
  );
  const score = state.score.map((n, side) => n + points[side]!.total);
  const winner = matchWinner(score);
  events.push({
    type: "perShodam",
    seat,
    points: cloneData(points),
    score: [...score],
    winner,
  });
  if (winner === null) {
    state.mustPlayOut = true;
    return false;
  }

  // The cards in the hands, on the table and in the stock stay where they
  // are. They count for nobody.
  state.score = score;
  const summary: CharbargHandSummary = {
    handNumber: state.handNumber,
    dealer: state.dealer,
    points,
    score: [...score],
    stoppedBy: seat,
  };
  state.history.push(summary);
  events.push({ type: "handEnded", ...cloneData(summary) });
  state.phase = "finished";
  state.turn = null;
  events.push({ type: "matchEnded", winner, score: [...score] });
  return true;
}

/**
 * The side that has won the match, or `null`. A side wins with 62 points
 * or more and more points than every other side. If the best sides are
 * level, nobody has won yet and another hand is played.
 */
function matchWinner(score: readonly number[]): number | null {
  const best = Math.max(...score);
  if (best < CHARBARG_POINTS_TO_WIN) return null;
  const leaders = score.flatMap((points, side) =>
    points === best ? [side] : [],
  );
  return leaders.length === 1 ? leaders[0]! : null;
}

/**
 * What a capture does to the surs. A sur is a capture that clears the
 * table: not with a jack, not in the last round of the hand, and not by a
 * side that has 50 points or more. It first takes away a sur of another
 * side, if there is one.
 */
function surOf(
  state: CharbargState,
  side: number,
  card: Card,
  cleared: boolean,
): CharbargSur {
  const isSur =
    cleared &&
    rankOf(card) !== "J" &&
    state.stock.length > 0 &&
    state.score[side]! < CHARBARG_SUR_LIMIT;
  if (!isSur) return "none";
  const othersHave = state.surs.some((n, index) => index !== side && n > 0);
  return othersHave ? "cancelled" : "scored";
}

function playCard(
  state: CharbargState,
  seat: Seat,
  { card, capture, perShodam }: CharbargAction,
  events: CharbargEvent[],
): void {
  const hand = handOf(state, seat);
  const side = sideOf(state, seat);
  hand.splice(hand.indexOf(card), 1);

  let sur: CharbargSur = "none";
  if (capture.length === 0) {
    state.table.push(card);
  } else {
    state.table = state.table.filter((other) => !capture.includes(other));
    state.captured[side]!.push(card, ...capture);
    state.lastCapturer = seat;
    sur = surOf(state, side, card, state.table.length === 0);
    if (sur === "scored") state.surs[side]! += 1;
    if (sur === "cancelled") {
      const other = state.surs.findIndex((n, index) => index !== side && n > 0);
      state.surs[other]! -= 1;
    }
  }
  events.push({
    type: "cardPlayed",
    seat,
    card,
    captured: [...capture],
    sur,
    surs: [...state.surs],
  });
  if (perShodam && countNow(state, seat, events)) return;

  // The dealer plays last. When all hands are empty, the round is over.
  state.turn = nextSeat(state, seat);
  if (state.hands.some((cards) => cards.length > 0)) return;
  if (state.stock.length > 0) dealRound(state, events);
  else endHand(state, events);
}

/**
 * True if the seat may say "per shodam" with this play: its side then has
 * 62 points or more for sure. The points of the play itself count.
 */
function mayStopWith(
  state: CharbargState,
  seat: Seat,
  { card, capture }: CharbargAction,
): boolean {
  const side = sideOf(state, seat);
  let cards = state.captured[side]!;
  let surs = state.surs[side]!;
  if (capture.length > 0) {
    cards = [...cards, card, ...capture];
    const cleared = capture.length === state.table.length;
    if (surOf(state, side, card, cleared) === "scored") surs += 1;
  }
  const { total } = charbargPointsSoFar(cards, surs);
  return state.score[side]! + total >= CHARBARG_POINTS_TO_WIN;
}

/** True if a seat that plays now may say "per shodam" at all. */
function isStopOpen(state: CharbargState): boolean {
  // The last card of a hand ends it anyway, with the full count.
  const lastCard =
    state.stock.length === 0 &&
    state.hands.reduce((sum, cards) => sum + cards.length, 0) === 1;
  return state.mustPlayOut !== true && !lastCard;
}

function legalActions(state: CharbargState, seat: Seat): CharbargAction[] {
  if (state.turn === null || seat !== state.turn) return [];
  const plays = handOf(state, seat).flatMap((card): CharbargAction[] => {
    const captures = charbargCaptures(card, state.table);
    // A card that can capture must capture. The player picks the group.
    if (captures.length === 0) return [{ type: "play", card, capture: [] }];
    return captures.map((capture) => ({ type: "play", card, capture }));
  });
  if (!isStopOpen(state)) return plays;
  // After the plays, the same plays again with "per shodam", where the
  // seat may say it.
  const stops = plays
    .filter((play) => mayStopWith(state, seat, play))
    .map((play): CharbargAction => ({ ...play, perShodam: true }));
  return [...plays, ...stops];
}

/** True if `given` (which may be any data from a browser) means `legal`. */
function isSameAction(legal: CharbargAction, given: unknown): boolean {
  if (typeof given !== "object" || given === null) return false;
  const action = given as Record<string, unknown>;
  if (action.type !== legal.type || action.card !== legal.card) return false;
  // "Per shodam" is said with `true`. A plain play has no such field, or
  // `false`.
  const said: unknown = action.perShodam;
  if (legal.perShodam ? said !== true : said !== undefined && said !== false) {
    return false;
  }
  const capture: unknown = action.capture;
  // The same cards, in any order.
  return (
    Array.isArray(capture) &&
    capture.length === legal.capture.length &&
    legal.capture.every((card) => capture.includes(card))
  );
}

function result(state: CharbargState): CharbargResult | null {
  if (state.phase !== "finished") return null;
  const winner = matchWinner(state.score);
  if (winner === null) throw new Error("a finished match has no winner");
  const winnerSeats = state.hands.flatMap((_, seat) =>
    sideOf(state, seat) === winner ? [seat] : [],
  );
  const stoppedBy = state.history.at(-1)?.stoppedBy;
  return {
    winner,
    winnerSeats,
    score: [...state.score],
    ...(stoppedBy === undefined ? {} : { stoppedBy }),
  };
}

/** The points a card is worth by itself, without the clubs and the surs. */
export function charbargCardPoints(card: Card): number {
  if (card === "TD") return 3;
  if (card === "2C") return 2;
  return rankOf(card) === "A" || rankOf(card) === "J" ? 1 : 0;
}

/**
 * A simple, safe choice. If a card can capture, take the capture that is
 * worth the most. If not, put down the card that gives the least away.
 * It never says "per shodam": that is for the player to say.
 */
function safeAction(all: readonly CharbargAction[]): CharbargAction {
  const legal = all.filter((action) => !action.perShodam);
  const pick = (
    actions: readonly CharbargAction[],
    value: (action: CharbargAction) => number,
  ) => actions.reduce((best, a) => (value(a) > value(best) ? a : best));

  const captures = legal.filter((action) => action.capture.length > 0);
  if (captures.length > 0) {
    // Points first, then clubs, then the number of cards.
    return pick(captures, ({ card, capture }) => {
      const cards = [card, ...capture];
      const points = cards.reduce((n, c) => n + charbargCardPoints(c), 0);
      const clubs = cards.filter((c) => suitOf(c) === "C").length;
      return points * 100 + clubs * 10 + cards.length;
    });
  }
  // Keep the cards with points, the jacks and the clubs. Of the rest, a
  // king or a queen is the safest, then the highest number card.
  return pick(legal, ({ card }) => {
    const keep =
      charbargCardPoints(card) * 100 +
      (rankOf(card) === "J" ? 50 : 0) +
      (suitOf(card) === "C" ? 20 : 0);
    return (charbargNumber(card) ?? 11) - keep;
  });
}

export const charbarg: Game<CharbargTypes> = {
  id: "charbarg",
  minSeats: CHARBARG_MIN_SEATS,
  maxSeats: CHARBARG_MAX_SEATS,

  create({ seatCount, options, seed }) {
    const isEmpty =
      typeof options === "object" &&
      options !== null &&
      !Array.isArray(options) &&
      Object.keys(options).length === 0;
    if (!isEmpty) throw new Error("Charbarg has no options");
    const isValid =
      Number.isInteger(seatCount) &&
      seatCount >= CHARBARG_MIN_SEATS &&
      seatCount <= CHARBARG_MAX_SEATS;
    if (!isValid) {
      throw new Error(
        `Charbarg needs ${CHARBARG_MIN_SEATS} to ${CHARBARG_MAX_SEATS} seats, got ${seatCount}`,
      );
    }
    const rng = createRng(seedRng(seed));
    const events: CharbargEvent[] = [];
    const sides = charbargSideCount(seatCount);
    const state: CharbargState = {
      rng: rng.state(),
      phase: "play",
      handNumber: 0,
      dealer: 0,
      turn: null,
      hands: Array.from({ length: seatCount }, () => []),
      stock: [],
      table: [],
      captured: [],
      surs: [],
      lastCapturer: null,
      mustPlayOut: false,
      score: Array.from({ length: sides }, () => 0),
      history: [],
    };
    // A random seat deals the first hand.
    startHand(state, rng.int(seatCount), false, rng, events);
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
    const events: CharbargEvent[] = [];
    playCard(next, seat, chosen, events);
    return { state: next, events };
  },

  defaultAction(state, seat) {
    const legal = legalActions(state, seat);
    if (legal.length === 0) {
      throw new IllegalActionError(`seat ${seat} has nothing to do`);
    }
    return cloneData(safeAction(legal));
  },

  view(state, viewer: Viewer) {
    const hand = viewer === "spectator" ? [] : handOf(state, viewer);
    return cloneData({
      viewer,
      phase: state.phase,
      handNumber: state.handNumber,
      dealer: state.dealer,
      turn: state.turn,
      sides: state.hands.map((_, seat) => sideOf(state, seat)),
      hand,
      cardCounts: state.hands.map((cards) => cards.length),
      table: state.table,
      stockCount: state.stock.length,
      capturedCounts: state.captured.map((cards) => cards.length),
      surs: state.surs,
      lastCapturer: state.lastCapturer,
      ...(state.mustPlayOut ? { mustPlayOut: true as const } : {}),
      score: state.score,
      history: state.history,
      legalActions: viewer === "spectator" ? [] : legalActions(state, viewer),
      result: result(state),
    });
  },

  result,
};
