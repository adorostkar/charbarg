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
import { sortedCards, tablePack } from "../../trick/pack.ts";
import { otherTeam, teamOf, type Team } from "../../trick/teams.ts";
import { followSuitCards, nextSeat, winningPlay } from "../../trick/trick.ts";
import {
  HOKM_POINTS_TO_WIN,
  HOKM_SEATS,
  HOKM_SHUFFLE_LEVELS,
  HOKM_TRICKS_TO_WIN,
  type HokmAction,
  type HokmDraw,
  type HokmEvent,
  type HokmHandSummary,
  type HokmKot,
  type HokmResult,
  type HokmShuffleLevel,
  type HokmState,
  type HokmTypes,
} from "./types.ts";

const KOT_POINTS: Record<HokmKot, number> = { none: 1, kot: 2, hakemKot: 3 };

/** Every seat gets 5 cards, then 4, then 4 more. */
const HOKM_PACKETS = [5, 4, 4];

/**
 * Check the table settings and read the shuffle level from them. A level
 * that is left out means the full shuffle.
 */
function shuffleOf(options: unknown): HokmShuffleLevel {
  if (typeof options !== "object" || options === null) {
    throw new Error("Hokm options must be an object");
  }
  for (const key of Object.keys(options)) {
    if (key !== "shuffle") throw new Error(`unknown Hokm option: ${key}`);
  }
  const value = (options as { shuffle?: unknown }).shuffle;
  if (value === undefined) return "full";
  const level = HOKM_SHUFFLE_LEVELS.find((item) => item === value);
  if (!level) {
    throw new Error(
      `Hokm shuffle must be one of: ${HOKM_SHUFFLE_LEVELS.join(", ")}`,
    );
  }
  return level;
}

/**
 * Choose the first Hakem. Cards are dealt face up, one at a time, in play
 * order from `firstSeat`. The seat that gets the first ace is the Hakem.
 */
export function drawForHakem(
  deck: readonly Card[],
  firstSeat: Seat,
): { hakem: Seat; draws: HokmDraw[] } {
  const draws: HokmDraw[] = [];
  let seat = firstSeat;
  for (const card of deck) {
    draws.push({ seat, card });
    if (rankOf(card) === "A") return { hakem: seat, draws };
    seat = nextSeat(seat, HOKM_SEATS);
  }
  throw new Error("the deck has no ace");
}

function handOf(state: HokmState, seat: Seat): Card[] {
  const hand = Number.isInteger(seat) ? state.hands[seat] : undefined;
  if (!hand) throw new Error(`no such seat: ${seat}`);
  return hand;
}

/** Give `count` cards from the stock to every seat, the Hakem first. */
function deal(state: HokmState, count: number, events: HokmEvent[]): void {
  let seat = state.hakem;
  for (let i = 0; i < HOKM_SEATS; i++) {
    handOf(state, seat).push(...state.stock.splice(0, count));
    seat = nextSeat(seat, HOKM_SEATS);
  }
  // After a light shuffle, the order in which the cards came says
  // something about the pack. So every hand is put in a fixed order.
  if (state.shuffle) state.hands = state.hands.map(sortedCards);
  events.push({ type: "dealt", firstSeat: state.hakem, count });
}

/** Shuffle, deal 5 cards to every seat and wait for the Hakem's trump. */
function startHand(
  state: HokmState,
  hakem: Seat,
  rng: Rng,
  events: HokmEvent[],
): void {
  state.handNumber += 1;
  state.hakem = hakem;
  state.phase = "chooseTrump";
  state.trump = null;
  state.turn = hakem;
  state.hands = [[], [], [], []];
  // The stock is dealt from the front: 5 cards to every seat now, and 4
  // and 4 more once the Hakem has chosen trump.
  state.stock = state.shuffle
    ? tablePack(rng, state.shuffle, HOKM_PACKETS)
    : shuffle(standardDeck(), rng);
  state.trick = [];
  state.completedTricks = [];
  state.tricksWon = [0, 0];
  events.push({ type: "handStarted", handNumber: state.handNumber, hakem });
  deal(state, 5, events);
}

function endHand(state: HokmState, winner: Team, events: HokmEvent[]): void {
  const hakemTeam = teamOf(state.hakem);
  const kot: HokmKot =
    state.tricksWon[otherTeam(winner)] > 0
      ? "none"
      : winner === hakemTeam
        ? "kot"
        : "hakemKot";
  const points = KOT_POINTS[kot];
  state.score[winner] += points;
  if (state.trump === null) throw new Error("a hand ended with no trump");
  const summary: HokmHandSummary = {
    handNumber: state.handNumber,
    hakem: state.hakem,
    trump: state.trump,
    tricksWon: [...state.tricksWon],
    winner,
    kot,
    points,
    score: [...state.score],
  };
  state.history.push(summary);
  events.push({ type: "handEnded", ...cloneData(summary) });

  if (state.score[winner] >= HOKM_POINTS_TO_WIN) {
    state.phase = "finished";
    state.turn = null;
    events.push({ type: "matchEnded", winner, score: [...state.score] });
    return;
  }

  // The Hakem stays if their team won. If not, the next seat is the Hakem.
  const hakem =
    winner === hakemTeam ? state.hakem : nextSeat(state.hakem, HOKM_SEATS);
  const rng = createRng(state.rng);
  startHand(state, hakem, rng, events);
  state.rng = rng.state();
}

function chooseTrump(state: HokmState, suit: Suit, events: HokmEvent[]): void {
  state.trump = suit;
  events.push({ type: "trumpChosen", seat: state.hakem, suit });
  deal(state, 4, events);
  deal(state, 4, events);
  state.phase = "play";
  // The Hakem leads the first trick.
  state.turn = state.hakem;
}

function playCard(
  state: HokmState,
  seat: Seat,
  card: Card,
  events: HokmEvent[],
): void {
  const hand = handOf(state, seat);
  hand.splice(hand.indexOf(card), 1);
  state.trick.push({ seat, card });
  events.push({ type: "cardPlayed", seat, card });

  if (state.trick.length < HOKM_SEATS) {
    state.turn = nextSeat(seat, HOKM_SEATS);
    return;
  }

  const winner = winningPlay(state.trick, state.trump).seat;
  const team = teamOf(winner);
  state.tricksWon[team] += 1;
  state.completedTricks.push({ plays: state.trick, winner });
  events.push({
    type: "trickWon",
    seat: winner,
    team,
    plays: cloneData(state.trick),
    tricksWon: [...state.tricksWon],
  });
  state.trick = [];

  if (state.tricksWon[team] >= HOKM_TRICKS_TO_WIN) {
    endHand(state, team, events);
  } else {
    // The winner of a trick leads the next one.
    state.turn = winner;
  }
}

function legalActions(state: HokmState, seat: Seat): HokmAction[] {
  if (state.turn === null || seat !== state.turn) return [];
  if (state.phase === "chooseTrump") {
    return SUITS.map((suit) => ({ type: "chooseTrump", suit }));
  }
  return followSuitCards(handOf(state, seat), state.trick).map((card) => ({
    type: "playCard",
    card,
  }));
}

/** True if `given` (which may be any data from a browser) means `legal`. */
function isSameAction(legal: HokmAction, given: unknown): boolean {
  if (typeof given !== "object" || given === null) return false;
  const action = given as Record<string, unknown>;
  if (action.type !== legal.type) return false;
  return legal.type === "chooseTrump"
    ? action.suit === legal.suit
    : action.card === legal.card;
}

function result(state: HokmState): HokmResult | null {
  if (state.phase !== "finished") return null;
  const winner: Team = state.score[0] > state.score[1] ? 0 : 1;
  return { winner, score: [...state.score] };
}

/** The suit with the most cards. Ties go to the suit with the higher cards. */
export function longestSuit(hand: readonly Card[]): Suit {
  const strength = (suit: Suit) =>
    hand
      .filter((card) => suitOf(card) === suit)
      .reduce((sum, card) => sum + 100 + aceHighValue(card), 0);
  return SUITS.reduce((best, suit) =>
    strength(suit) > strength(best) ? suit : best,
  );
}

/** The lowest card. A trump counts as higher than any other card. */
function lowestCard(cards: readonly Card[], trump: Suit | null): Card {
  const cost = (card: Card) =>
    (suitOf(card) === trump ? 100 : 0) + aceHighValue(card);
  const [first, ...rest] = cards;
  if (!first) throw new Error("no cards to choose from");
  return rest.reduce(
    (best, card) => (cost(card) < cost(best) ? card : best),
    first,
  );
}

export const hokm: Game<HokmTypes> = {
  id: "hokm",
  minSeats: HOKM_SEATS,
  maxSeats: HOKM_SEATS,

  create({ seatCount, options, seed }) {
    if (seatCount !== HOKM_SEATS) {
      throw new Error(`Hokm needs ${HOKM_SEATS} seats, got ${seatCount}`);
    }
    const level = shuffleOf(options);
    const rng = createRng(seedRng(seed));
    const events: HokmEvent[] = [];
    // The search for the first Hakem is not a deal of hands. Its pack gets
    // a full shuffle at every level, so every seat has the same chance.
    const firstSeat = rng.int(HOKM_SEATS);
    const { hakem, draws } = drawForHakem(
      shuffle(standardDeck(), rng),
      firstSeat,
    );
    events.push({ type: "hakemChosen", hakem, draws });

    const state: HokmState = {
      rng: seedRng(seed),
      ...(level === "full" ? {} : { shuffle: level }),
      phase: "chooseTrump",
      handNumber: 0,
      hakem,
      trump: null,
      turn: hakem,
      hands: [[], [], [], []],
      stock: [],
      trick: [],
      completedTricks: [],
      tricksWon: [0, 0],
      score: [0, 0],
      history: [],
    };
    startHand(state, hakem, rng, events);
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
    const events: HokmEvent[] = [];
    if (chosen.type === "chooseTrump") {
      chooseTrump(next, chosen.suit, events);
    } else {
      playCard(next, seat, chosen.card, events);
    }
    return { state: next, events };
  },

  defaultAction(state, seat) {
    if (state.turn === null || seat !== state.turn) {
      throw new IllegalActionError(`seat ${seat} has nothing to do`);
    }
    if (state.phase === "chooseTrump") {
      return { type: "chooseTrump", suit: longestSuit(handOf(state, seat)) };
    }
    const cards = followSuitCards(handOf(state, seat), state.trick);
    return { type: "playCard", card: lowestCard(cards, state.trump) };
  },

  view(state, viewer: Viewer) {
    const hand = viewer === "spectator" ? [] : handOf(state, viewer);
    return cloneData({
      viewer,
      ...(state.shuffle ? { shuffle: state.shuffle } : {}),
      phase: state.phase,
      handNumber: state.handNumber,
      hakem: state.hakem,
      trump: state.trump,
      turn: state.turn,
      hand,
      cardCounts: state.hands.map((cards) => cards.length),
      trick: state.trick,
      completedTricks: state.completedTricks,
      tricksWon: state.tricksWon,
      score: state.score,
      history: state.history,
      legalActions: viewer === "spectator" ? [] : legalActions(state, viewer),
      result: result(state),
    });
  },

  result,
};
