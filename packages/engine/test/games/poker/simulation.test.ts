import { beforeAll, describe, expect, it } from "vitest";
import {
  cloneData,
  createRng,
  IllegalActionError,
  nextPokerButton,
  poker,
  pokerBot,
  POKER_HAND_CATEGORIES,
  seedRng,
  shuffle,
  standardDeck,
  type Card,
  type PokerAction,
  type PokerEvent,
  type PokerLegal,
  type PokerOptions,
  type PokerResult,
  type PokerState,
  type PokerVariant,
  type PokerView,
  type Rng,
  type Seat,
  type Viewer,
} from "../../../src/index.ts";
import { compareValues, slowBest, slowFive, slowOmaha } from "./slow.ts";
import { allCards, allChips } from "./support.ts";

// Each table plays this many hands in a row. The stacks go from one hand
// to the next. Players leave, sit down and buy in again between hands.
const HANDS_PER_TABLE = 120;
// Tables where the bot plays every seat, tables where every seat picks
// any legal action at random, and one full table where every seat stays
// in every hand to the end.
const BOT_TABLES = 8;
const RANDOM_TABLES = 4;
const STAY_TABLES = 1;
// In the first hands of each table, many actions that are not legal are
// tried on every step, to see that they are refused.
const PROBED_HANDS = 10;
// No hand has this many actions.
const MAX_STEPS = 600;

interface VariantSetup {
  variant: PokerVariant;
  /** The number of seats of each table. The list is used again and again. */
  seatCounts: number[];
  /** True if a bet or a raise can be no more than the pot. */
  potLimit: boolean;
  /** True for a game with a draw and no board. */
  draw: boolean;
  /** The value of the best hand of a seat, by the slow evaluator. */
  slowHand: (hole: Card[], board: Card[]) => number[];
}

const VARIANTS: VariantSetup[] = [
  {
    variant: "holdem",
    seatCounts: [9, 6, 2, 3],
    potLimit: false,
    draw: false,
    slowHand: (hole, board) => slowBest([...hole, ...board]),
  },
  {
    variant: "omaha",
    seatCounts: [9, 6, 2, 4],
    potLimit: true,
    draw: false,
    slowHand: slowOmaha,
  },
  {
    variant: "five-card-draw",
    seatCounts: [6, 4, 2, 5],
    potLimit: false,
    draw: true,
    slowHand: (hole) => slowFive(hole),
  },
];

/** The blinds of each table. The list is used again and again. */
const BLINDS = [
  { smallBlind: 50, bigBlind: 100 },
  { smallBlind: 1, bigBlind: 3 },
  { smallBlind: 5, bigBlind: 10 },
  { smallBlind: 20, bigBlind: 20 },
];

type Player = (view: PokerView, rng: Rng) => PokerAction;

/** Picks any legal action. It folds less often than it does other things. */
const randomPlayer: Player = (view, rng) => {
  const legal = view.legalActions;
  if (legal.some((action) => action.type === "draw")) {
    // Any number of cards, and more often all five, so the deck runs out.
    const count = rng.int(3) === 0 ? 5 : rng.int(6);
    return { type: "draw", discard: shuffle(view.cards, rng).slice(0, count) };
  }
  const range = legal.find(
    (action) => action.type === "bet" || action.type === "raise",
  );
  const roll = rng.int(20);
  if (range && roll < 6) {
    // The lowest amount, the highest, or any amount between them.
    const amount =
      roll < 2
        ? range.min
        : roll < 3
          ? range.max
          : range.min + rng.int(range.max - range.min + 1);
    return { type: range.type, amount };
  }
  const canCheck = legal.some((action) => action.type === "check");
  if (roll === 19 || (!canCheck && roll >= 16)) return { type: "fold" };
  return { type: canCheck ? "check" : "call" };
};

/**
 * Never folds and never raises, so many seats reach the showdown. In the
 * draw it changes all its cards, so the deck runs out at a full table.
 */
const stayPlayer: Player = (view) => {
  const types = view.legalActions.map((action) => action.type);
  if (types.includes("draw")) return { type: "draw", discard: view.cards };
  return { type: types.includes("check") ? "check" : "call" };
};

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** After this, any try to change the data throws. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const DECK = new Set<unknown>(standardDeck());

/** Every card found anywhere inside the data. */
function cardsIn(value: unknown, found: Card[] = []): Card[] {
  if (typeof value === "string") {
    if (DECK.has(value)) found.push(value as Card);
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) cardsIn(item, found);
  }
  return found;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** The seats that have cards in this hand. */
function dealtIn(state: PokerState): Seat[] {
  return state.seats.flatMap((entry, seat) => (entry ? [seat] : []));
}

/** Cards that everyone may see: the board and the hands turned face up. */
function publicCards(state: PokerState): Card[] {
  return [
    ...state.board,
    ...state.seats.flatMap((entry) => (entry?.shown ? entry.cards : [])),
  ];
}

/** Cards the viewer must not see. */
function hiddenCards(state: PokerState, viewer: Viewer): Card[] {
  return [
    ...state.deck,
    ...state.muck,
    ...state.seats.flatMap((entry, seat) =>
      !entry || entry.shown || seat === viewer ? [] : entry.cards,
    ),
  ];
}

/** The same state, but with the hidden cards dealt in another way. */
function withOtherHiddenCards(state: PokerState, viewer: Viewer, rng: Rng) {
  const other = cloneData(state);
  const pool = shuffle(hiddenCards(state, viewer), rng);
  other.deck = pool.splice(0, other.deck.length);
  other.muck = pool.splice(0, other.muck.length);
  other.seats.forEach((entry, seat) => {
    if (!entry || entry.shown || seat === viewer) return;
    entry.cards = pool.splice(0, entry.cards.length);
  });
  return other;
}

function checkCards(state: PokerState) {
  const cards = allCards(state);
  check(cards.length === 52, `${cards.length} cards in the game`);
  check(new Set(cards).size === 52, "a card is in the game twice");
  check(
    cards.every((card) => DECK.has(card)),
    "something is not a card",
  );
}

/**
 * Check what every viewer sees. `probeViewer` gets one more check: its view
 * must stay the same when the hidden cards are dealt in another way.
 */
function checkViews(
  setup: VariantSetup,
  state: PokerState,
  probeViewer: Viewer,
  rng: Rng,
) {
  const viewers: Viewer[] = [...state.seats.keys(), "spectator"];
  for (const viewer of viewers) {
    const view = poker.view(state, viewer);
    const hidden = new Set(hiddenCards(state, viewer));
    for (const card of cardsIn(view)) {
      check(!hidden.has(card), `view of ${viewer} shows hidden card ${card}`);
    }
    const own = viewer === "spectator" ? null : state.seats[viewer];
    check(
      same(view.cards, own?.cards ?? []),
      `view of ${viewer} has wrong hole cards`,
    );
    check(
      same(
        view.legalActions,
        viewer === "spectator" ? [] : poker.legalActions(state, viewer),
      ),
      `view of ${viewer} has wrong legal actions`,
    );
    state.seats.forEach((entry, seat) => {
      const shown = view.seats[seat]?.cards ?? null;
      check(
        same(shown, entry?.shown ? entry.cards : null),
        `view of ${viewer} has wrong face-up cards for seat ${seat}`,
      );
      // A hand has a name for everyone only when its cards are face up.
      check(
        !view.seats[seat]?.hand || entry?.shown === true,
        `view of ${viewer} names the hidden hand of seat ${seat}`,
      );
    });
    // The viewer's own hand is named for the viewer alone. It is made of
    // the viewer's own cards and the board, and of nothing else.
    const known = [...(own?.cards ?? []), ...state.board];
    const hasHand = !!own && own.cards.length > 0 && known.length >= 5;
    check(
      (view.hand !== null) === hasHand,
      `view of ${viewer}: own hand is ${JSON.stringify(view.hand)}`,
    );
    if (view.hand && own) {
      check(
        view.hand.cards.every((card) => known.includes(card)),
        `view of ${viewer}: own hand uses a card the viewer cannot see`,
      );
    }
    // The chips the view shows must be all the chips of the hand.
    const stacks = sum(view.seats.map((seat) => seat?.stack ?? 0));
    const bets = sum(view.seats.map((seat) => seat?.bet ?? 0));
    const pots = sum(view.pots.map((pot) => pot.amount));
    check(view.totalPot === pots + bets, `view of ${viewer}: wrong total pot`);
    check(
      stacks + view.totalPot === allChips(state),
      `view of ${viewer} does not show all the chips`,
    );
    if (viewer !== probeViewer) continue;
    if (view.hand && own) {
      const slow = setup.slowHand(own.cards, state.board);
      check(
        view.hand.category === POKER_HAND_CATEGORIES[slow[0]!],
        `view of ${viewer}: own hand has a wrong name`,
      );
    }
    // The view must not depend on hidden cards in any way.
    const other = withOtherHiddenCards(state, viewer, rng);
    check(
      same(poker.view(other, viewer), view),
      `view of ${viewer} changes when hidden cards change`,
    );
  }
}

/** Events go to everyone, so they may hold public cards only. */
function checkEvents(events: PokerEvent[], after: PokerState) {
  const visible = new Set(publicCards(after));
  for (const card of cardsIn(events)) {
    check(visible.has(card), `an event shows hidden card ${card}`);
  }
}

/**
 * True if the list of legal actions allows the action. `cards` are the
 * hole cards of the seat.
 */
function allows(
  legal: PokerLegal[],
  action: PokerAction,
  cards: readonly Card[],
): boolean {
  return legal.some((item) => {
    if (item.type !== action.type) return false;
    if (item.type === "draw") {
      const discard: unknown = (action as { discard: unknown }).discard;
      return (
        Array.isArray(discard) &&
        discard.length <= item.max &&
        new Set(discard).size === discard.length &&
        discard.every((card) => cards.includes(card))
      );
    }
    if (item.type !== "bet" && item.type !== "raise") return true;
    const amount = (action as { amount: number }).amount;
    return Number.isInteger(amount) && amount >= item.min && amount <= item.max;
  });
}

/** True if the engine takes the action. It must refuse in the right way. */
function isAccepted(state: PokerState, seat: Seat, action: PokerAction) {
  try {
    poker.apply(state, seat, action);
    return true;
  } catch (error) {
    check(error instanceof IllegalActionError, `wrong error: ${error}`);
    return false;
  }
}

/** Draws to try for a seat: good ones and bad ones. */
function drawsToTry(state: PokerState, seat: Seat): PokerAction[] {
  const own = state.seats[seat]?.cards ?? [];
  const other = allCards(state).filter((card) => !own.includes(card));
  const discards: unknown[] = [
    [],
    own.slice(0, 1),
    own.slice(1, 4),
    own,
    // Not allowed: a card twice, a card of another seat, too many cards,
    // and things that are no list of cards.
    [own[0], own[0]],
    [other[0]],
    [...own.slice(0, 2), state.deck[0] ?? other[0]],
    [...own, other[0]],
    ["XX"],
    [null],
    "AS",
    null,
  ];
  return discards.map((discard) => ({ type: "draw", discard }) as PokerAction);
}

/** Actions to try: all kinds, with amounts at and around every limit. */
function actionsToTry(state: PokerState, legal: PokerLegal[]): PokerAction[] {
  const amounts = new Set([0, 1, state.bigBlind, state.currentBet, 1e15]);
  for (const item of legal) {
    if (item.type !== "bet" && item.type !== "raise") continue;
    const middle = Math.floor((item.min + item.max) / 2);
    for (const amount of [item.min, middle, item.max]) {
      [-1, -0.5, 0, 0.5, 1].forEach((step) => amounts.add(amount + step));
    }
  }
  return [
    { type: "fold" },
    { type: "check" },
    { type: "call" },
    ...[...amounts].flatMap((amount): PokerAction[] => [
      { type: "bet", amount },
      { type: "raise", amount },
    ]),
  ];
}

/**
 * Check who may act and what they may do. With `probe`, also try many
 * actions for every seat, to see that only the legal ones are taken.
 */
function checkTurn(
  setup: VariantSetup,
  state: PokerState,
  ledger: Ledger,
  probe: boolean,
) {
  const toAct = poker.seatsToAct(state);
  check(toAct.length === 1, `${toAct.length} seats to act`);
  const turn = toAct[0]!;
  const entry = state.seats[turn];
  check(!!entry && !entry.folded, "a wrong seat is in turn");
  const inDraw = state.phase === "draw";
  check(inDraw ? entry.drew === null : entry.stack > 0, "a wrong seat acts");
  check(!inDraw || setup.draw, "a draw in a game with no draw");

  const legal = poker.legalActions(state, turn);
  const types = legal.map((action) => action.type);
  check(new Set(types).size === types.length, "a legal action is there twice");
  if (inDraw) {
    // In the draw a seat can only change cards. All-in seats draw too.
    check(same(legal, [{ type: "draw", max: 5 }]), "wrong actions in the draw");
  } else {
    check(types.includes("fold"), "the seat in turn cannot fold");
    check(
      types.includes("check") !== types.includes("call"),
      "the seat in turn needs one of check and call",
    );
  }
  for (const action of legal) {
    if (action.type === "call") {
      check(
        action.amount > 0 && action.amount <= entry.stack,
        `a call of ${action.amount} with a stack of ${entry.stack}`,
      );
    }
    if (action.type === "bet" || action.type === "raise") {
      check(
        Number.isInteger(action.min) &&
          action.min <= action.max &&
          action.min > state.currentBet &&
          action.max <= entry.bet + entry.stack,
        `a wrong range: ${JSON.stringify(action)}`,
      );
      check(
        (action.type === "bet") === (state.currentBet === 0),
        `a ${action.type} with a bet of ${state.currentBet} to match`,
      );
      // The most a seat may bet: all its chips, or the pot after a call.
      // The pot is counted from the events, not from the state.
      const allIn = entry.bet + entry.stack;
      const pot = sum(ledger.paid) + state.currentBet - entry.bet;
      const limit = setup.potLimit ? state.currentBet + pot : allIn;
      check(
        action.max === Math.min(allIn, limit),
        `the highest ${action.type} is ${action.max}, not ${Math.min(allIn, limit)}`,
      );
    }
  }
  const fallback = poker.defaultAction(state, turn);
  check(
    allows(legal, fallback, entry.cards),
    `default action ${JSON.stringify(fallback)} is not legal`,
  );
  const expected: PokerAction = inDraw
    ? { type: "draw", discard: [] }
    : { type: types.includes("check") ? "check" : "fold" };
  check(
    same(fallback, expected),
    `default action is ${JSON.stringify(fallback)}`,
  );

  state.seats.forEach((_, seat) => {
    if (seat === turn) return;
    check(
      poker.legalActions(state, seat).length === 0,
      `seat ${seat} may act out of turn`,
    );
  });
  if (probe) {
    const tries = actionsToTry(state, legal);
    state.seats.forEach((other, seat) => {
      for (const action of [...tries, ...drawsToTry(state, seat)]) {
        const isLegal =
          seat === turn && allows(legal, action, other?.cards ?? []);
        check(
          isAccepted(state, seat, action) === isLegal,
          `seat ${seat}: ${JSON.stringify(action)} should have legal=${isLegal}`,
        );
      }
    });
  }
  return turn;
}

/**
 * The chips each seat put in and won, counted from the events alone. The
 * state must agree with it after every step.
 */
interface Ledger {
  paid: number[];
  won: number[];
}

function bookEvents(ledger: Ledger, events: PokerEvent[]) {
  for (const event of events) {
    if (event.type === "blindPosted") ledger.paid[event.seat]! += event.amount;
    if (event.type === "acted") ledger.paid[event.seat]! += event.added;
    if (event.type === "uncalledBetReturned") {
      ledger.paid[event.seat]! -= event.amount;
    }
    if (event.type === "potWon") {
      for (const { seat, amount } of event.winners) ledger.won[seat]! += amount;
    }
  }
}

function checkLedger(ledger: Ledger, state: PokerState) {
  state.seats.forEach((entry, seat) => {
    if (!entry) return;
    check(
      entry.committed === ledger.paid[seat],
      `seat ${seat} paid ${ledger.paid[seat]} but the state says ${entry.committed}`,
    );
    check(
      entry.stack === entry.startStack - ledger.paid[seat]! + ledger.won[seat]!,
      `seat ${seat} has a wrong stack`,
    );
    check(
      entry.stack >= 0 && entry.bet >= 0 && entry.bet <= entry.committed,
      `seat ${seat} has wrong chip counts`,
    );
  });
}

/**
 * What each seat must win, worked out in another way than the engine
 * does it: the chips are taken off layer by layer, from the smallest
 * amount that a seat put in, and the hands are judged by the slow
 * evaluator.
 */
function expectedWinnings(
  setup: VariantSetup,
  state: PokerState,
  paid: number[],
): number[] {
  const seats = dealtIn(state);
  const inHand = seats.filter((seat) => !state.seats[seat]!.folded);
  const left = [...paid];
  const chunks: { amount: number; eligible: Seat[] }[] = [];
  for (;;) {
    const payers = seats.filter((seat) => left[seat]! > 0);
    if (payers.length === 0) break;
    const layer = Math.min(...payers.map((seat) => left[seat]!));
    for (const seat of payers) left[seat]! -= layer;
    const amount = layer * payers.length;
    const eligible = payers.filter((seat) => inHand.includes(seat));
    const last = chunks.at(-1);
    if (last && (eligible.length === 0 || same(eligible, last.eligible))) {
      last.amount += amount;
    } else {
      chunks.push({ amount, eligible });
    }
  }

  const values = new Map(
    inHand.map((seat) => [
      seat,
      inHand.length === 1
        ? [0]
        : setup.slowHand(state.seats[seat]!.cards, state.board),
    ]),
  );
  // The seats in play order, the seat after the button first.
  const count = state.seats.length;
  const distance = (seat: Seat) => (seat - state.button - 1 + count) % count;
  const won = state.seats.map(() => 0);
  for (const { amount, eligible } of chunks) {
    const best = eligible
      .map((seat) => values.get(seat)!)
      .reduce((a, b) => (compareValues(b, a) > 0 ? b : a));
    const winners = eligible
      .filter((seat) => compareValues(values.get(seat)!, best) === 0)
      .sort((a, b) => distance(a) - distance(b));
    const share = Math.floor(amount / winners.length);
    winners.forEach((seat, i) => {
      won[seat]! += share + (i < amount - share * winners.length ? 1 : 0);
    });
  }
  return won;
}

interface HandRecord {
  seed: string;
  seatCount: number;
  options: PokerOptions;
  actions: { seat: Seat; action: PokerAction }[];
  events: PokerEvent[];
  state: PokerState;
  result: PokerResult;
}

/** Check the end of a hand against the events and the slow evaluator. */
function checkEnd(setup: VariantSetup, hand: HandRecord, ledger: Ledger) {
  const { state, result, events } = hand;
  const total = sum(hand.options.seats.map((seat) => seat?.stack ?? 0));
  check(poker.seatsToAct(state).length === 0, "a seat can still act");
  check(same(poker.result(state), result), "the result changed");
  check(
    same(
      result.seats,
      state.seats.map(
        (entry) =>
          entry && { stack: entry.stack, net: entry.stack - entry.startStack },
      ),
    ),
    "the result does not match the stacks",
  );
  check(sum(result.seats.map((seat) => seat?.stack ?? 0)) === total, "chips");
  check(sum(result.seats.map((seat) => seat?.net ?? 0)) === 0, "nets");

  const expected = expectedWinnings(setup, state, ledger.paid);
  check(
    same(ledger.won, expected),
    `seats won ${ledger.won} but should win ${expected}`,
  );
  check(
    same(
      state.seats
        .map(() => 0)
        .map((_, seat) =>
          sum(
            result.pots.flatMap((pot) =>
              pot.winners.filter((w) => w.seat === seat).map((w) => w.amount),
            ),
          ),
        ),
      expected,
    ),
    "the pots of the result do not match what was won",
  );
  for (const pot of result.pots) {
    check(
      sum(pot.winners.map((winner) => winner.amount)) === pot.amount,
      "the shares of a pot do not add up to the pot",
    );
  }

  const inHand = dealtIn(state).filter((seat) => !state.seats[seat]!.folded);
  const view = poker.view(state, "spectator");
  if (inHand.length === 1) {
    // All others folded. Nobody has to show.
    check(publicCards(state).length === state.board.length, "a hand was shown");
    return;
  }
  if (setup.draw) {
    // Every seat that is still in changed cards once, and nobody else.
    state.seats.forEach((entry, seat) => {
      if (!entry) return;
      const draws = events.filter((e) => e.type === "drew" && e.seat === seat);
      check(
        draws.length <= 1 && (entry.drew === null) === (draws.length === 0),
        `seat ${seat} has wrong draws`,
      );
      check(
        !inHand.includes(seat) || entry.drew !== null,
        `seat ${seat} is at the showdown and did not draw`,
      );
    });
    check(state.board.length === 0, "a draw game has a board");
  }
  // A seat must show its cards to win, and a shown hand has a name.
  for (const seat of inHand) {
    const entry = state.seats[seat]!;
    check(expected[seat] === 0 || entry.shown, `seat ${seat} won face down`);
    const mucked = events.some((e) => e.type === "mucked" && e.seat === seat);
    check(entry.shown !== mucked, `seat ${seat}: shown and mucked do not fit`);
    if (!entry.shown) continue;
    const slow = setup.slowHand(entry.cards, state.board);
    check(
      view.seats[seat]!.hand?.category === POKER_HAND_CATEGORIES[slow[0]!],
      `the hand of seat ${seat} has a wrong name`,
    );
  }
}

/** Play one hand to the end and check everything on every step. */
function playChecked(
  setup: VariantSetup,
  seed: string,
  options: PokerOptions,
  player: Player,
  probe: boolean,
  rng: Rng,
): HandRecord {
  const seatCount = options.seats.length;
  const total = sum(options.seats.map((seat) => seat?.stack ?? 0));
  const ledger: Ledger = {
    paid: options.seats.map(() => 0),
    won: options.seats.map(() => 0),
  };
  const start = poker.create({ seatCount, options, seed });
  const record = {
    seed,
    seatCount,
    options,
    actions: [] as HandRecord["actions"],
    events: [...start.events],
    state: deepFreeze(start.state),
  };

  const checkStep = (events: PokerEvent[], state: PokerState) => {
    bookEvents(ledger, events);
    checkLedger(ledger, state);
    checkEvents(events, state);
    checkCards(state);
    check(allChips(state) === total, `${allChips(state)} chips, not ${total}`);
    const viewers: Viewer[] = [...state.seats.keys(), "spectator"];
    const probe = viewers[record.actions.length % viewers.length]!;
    checkViews(setup, state, probe, rng);
    check(
      (poker.result(state) === null) === (state.phase !== "finished"),
      "the result does not fit the phase",
    );
  };

  try {
    checkStep(start.events, record.state);
    while (poker.result(record.state) === null) {
      check(record.actions.length < MAX_STEPS, "the hand does not end");
      const before = record.state;
      const seat = checkTurn(setup, before, ledger, probe);
      const view = deepFreeze(poker.view(before, seat));
      const action = player(view, rng);
      check(
        allows(view.legalActions, action, view.cards),
        `player chose ${JSON.stringify(action)}, which is not legal`,
      );

      const step = poker.apply(before, seat, action);
      // Go on from a copy that went through JSON, as a stored game would.
      const after: PokerState = deepFreeze(
        JSON.parse(JSON.stringify(step.state)),
      );
      record.actions.push({ seat, action });
      record.events.push(...step.events);
      record.state = after;
      checkStep(step.events, after);
    }
    const hand = { ...record, result: poker.result(record.state)! };
    checkEnd(setup, hand, ledger);
    return hand;
  } catch (error) {
    throw new Error(
      `${setup.variant}, seed ${seed}, step ${record.actions.length}: ${String(error)}`,
      { cause: error },
    );
  }
}

/** Play a hand again from its setup, its seed and its list of actions. */
function replay(hand: HandRecord) {
  const { seatCount, options, seed } = hand;
  let { state, events } = poker.create({ seatCount, options, seed });
  for (const { seat, action } of hand.actions) {
    const step = poker.apply(state, seat, action);
    state = step.state;
    events = [...events, ...step.events];
  }
  return { state, events };
}

interface TableRecord {
  hands: HandRecord[];
  /** How many times a player bought chips at this table. */
  buyIns: number;
}

/**
 * Play many hands at one table, the way the server will: it keeps the
 * stacks, moves the button, and lets players leave, sit down and buy in.
 */
function playTable(
  setup: VariantSetup,
  name: string,
  index: number,
  player: Player,
): TableRecord {
  const rng = createRng(seedRng(`table-${name}`));
  const seatCount = setup.seatCounts[index % setup.seatCounts.length]!;
  const blinds = BLINDS[index % BLINDS.length]!;
  // A buy-in is 10 to 150 big blinds, and not a round number.
  const buyIn = () => blinds.bigBlind * (10 + rng.int(140)) + rng.int(7);

  const stacks: (number | null)[] = Array(seatCount).fill(null);
  const isNew: boolean[] = Array(seatCount).fill(false);
  let button = rng.int(seatCount);
  let boughtIn = 0;
  let cashedOut = 0;
  let buyIns = 0;
  const sitDown = (seat: Seat, posts: boolean) => {
    stacks[seat] = buyIn();
    isNew[seat] = posts;
    boughtIn += stacks[seat];
    buyIns += 1;
  };
  const leave = (seat: Seat) => {
    cashedOut += stacks[seat] ?? 0;
    stacks[seat] = null;
  };

  const hands: HandRecord[] = [];
  for (let n = 0; n < HANDS_PER_TABLE; n++) {
    stacks.forEach((stack, seat) => {
      if (stack === null) {
        // An empty seat stays empty until somebody sits down.
        if (n === 0 || rng.int(6) === 0) sitDown(seat, n > 0);
      } else if (stack === 0) {
        // A player with no chips buys in again or leaves.
        leave(seat);
        if (rng.int(3) > 0) sitDown(seat, false);
      } else if (rng.int(25) === 0) {
        leave(seat);
      }
    });
    // A hand needs two players.
    for (const seat of stacks.keys()) {
      if (stacks.filter((stack) => stack !== null).length >= 2) break;
      if (stacks[seat] === null) sitDown(seat, true);
    }
    button = nextPokerButton(
      button,
      stacks.map((stack) => stack !== null),
    );

    const options: PokerOptions = {
      variant: setup.variant,
      ...blinds,
      button,
      seats: stacks.map((stack, seat) =>
        stack === null ? null : { stack, postsBigBlind: isNew[seat]! },
      ),
    };
    const hand = playChecked(
      setup,
      `${name}-${n}`,
      options,
      player,
      n < PROBED_HANDS,
      rng,
    );
    hands.push(hand);

    // The stacks of the next hand are the stacks of the result.
    hand.result.seats.forEach((seat, i) => {
      stacks[i] = seat ? seat.stack : null;
      isNew[i] = false;
    });
    // The server keeps count of the buy-ins. The chips at the table must
    // always be what was bought minus what left the table.
    check(
      sum(stacks.map((stack) => stack ?? 0)) === boughtIn - cashedOut,
      `${name}: the chips at the table do not match the buy-ins`,
    );
  }
  return { hands, buyIns };
}

describe.each(VARIANTS)("Poker simulation: $variant", (setup) => {
  let botHands: HandRecord[];
  let hands: HandRecord[];
  let tables: TableRecord[];

  beforeAll(() => {
    const play = (kind: string, count: number, player: Player) =>
      Array.from({ length: count }, (_, i) =>
        playTable(setup, `${setup.variant}-${kind}-${i}`, i, player),
      );
    const botTables = play("bots", BOT_TABLES, pokerBot);
    tables = [
      ...botTables,
      ...play("random", RANDOM_TABLES, randomPlayer),
      ...play("stay", STAY_TABLES, stayPlayer),
    ];
    botHands = botTables.flatMap((table) => table.hands);
    hands = tables.flatMap((table) => table.hands);
  }, 120_000);

  it("plays every hand to a valid end, with all checks on every step", () => {
    const tableCount = BOT_TABLES + RANDOM_TABLES + STAY_TABLES;
    expect(hands).toHaveLength(tableCount * HANDS_PER_TABLE);
    for (const { state } of hands) expect(state.phase).toBe("finished");
  });

  it("gives the same hand again from the same seed and actions", () => {
    for (const hand of hands) {
      const again = replay(hand);
      expect(again.state).toEqual(hand.state);
      expect(again.events).toEqual(hand.events);
    }
  });

  it("gives a different deal for a different seed", () => {
    const deals = hands.map((hand) => {
      const { state } = replay({ ...hand, actions: [] });
      return JSON.stringify([state.seats, state.deck]);
    });
    expect(new Set(deals).size).toBe(hands.length);
  });

  it("covers the ways a hand can go", () => {
    const seen = (test: (hand: HandRecord) => boolean) =>
      hands.filter(test).length;
    const has = (hand: HandRecord, type: PokerEvent["type"]) =>
      hand.events.some((event) => event.type === type);
    const pots = (hand: HandRecord) => hand.result.pots;
    const split = (hand: HandRecord) =>
      pots(hand).filter((pot) => pot.winners.length > 1);

    // Hands that end with a fold, and hands that go to a showdown.
    expect(seen((hand) => !has(hand, "showed"))).toBeGreaterThan(20);
    expect(seen((hand) => has(hand, "showed"))).toBeGreaterThan(20);
    expect(seen((hand) => has(hand, "mucked"))).toBeGreaterThan(20);
    expect(seen((hand) => has(hand, "uncalledBetReturned"))).toBeGreaterThan(
      20,
    );
    if (setup.draw) {
      // The draw, also when the deck runs out, and also with all chips in.
      expect(seen((hand) => has(hand, "drew"))).toBeGreaterThan(20);
      expect(seen((hand) => has(hand, "deckReshuffled"))).toBeGreaterThan(0);
      // All chips in before the draw: the showdown comes right after it.
      expect(
        seen((hand) => hand.actions.at(-1)?.action.type === "draw"),
      ).toBeGreaterThan(5);
      for (const hand of hands) {
        expect(has(hand, "boardDealt")).toBe(false);
        // No hand is turned face up before the showdown.
        expect(
          hand.events.some((e) => e.type === "showed" && e.hand === null),
        ).toBe(false);
      }
    } else {
      // All-in before the last card: the hands are turned face up early.
      expect(
        seen((hand) =>
          hand.events.some((e) => e.type === "showed" && e.hand === null),
        ),
      ).toBeGreaterThan(20);
      for (const hand of hands) expect(has(hand, "drew")).toBe(false);
      // Split pots, also with an odd chip. With a board they are common.
      // With five cards of their own, two seats almost never tie.
      expect(seen((hand) => split(hand).length > 0)).toBeGreaterThan(10);
      expect(
        seen((hand) =>
          split(hand).some((pot) => pot.amount % pot.winners.length !== 0),
        ),
      ).toBeGreaterThan(0);
    }
    // One side pot, and more than one.
    expect(seen((hand) => pots(hand).length === 2)).toBeGreaterThan(20);
    expect(seen((hand) => pots(hand).length > 2)).toBeGreaterThan(5);
    // Players who just sat down, players who bought in again, and hands
    // with only two players.
    expect(
      seen((hand) =>
        hand.events.some((e) => e.type === "blindPosted" && e.blind === "post"),
      ),
    ).toBeGreaterThan(20);
    expect(
      seen((hand) => hand.result.seats.some((s) => s?.stack === 0)),
    ).toBeGreaterThan(20);
    for (const table of tables) {
      expect(table.buyIns).toBeGreaterThan(table.hands[0]!.seatCount);
    }
    expect(
      seen((hand) => hand.options.seats.filter(Boolean).length === 2),
    ).toBeGreaterThan(20);
    expect(botHands.length).toBe(BOT_TABLES * HANDS_PER_TABLE);
  });
});
