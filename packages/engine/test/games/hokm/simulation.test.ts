import { beforeAll, describe, expect, it } from "vitest";
import {
  cloneData,
  createRng,
  hokm,
  hokmBot,
  IllegalActionError,
  seedRng,
  shuffle,
  standardDeck,
  SUITS,
  type Card,
  type HokmAction,
  type HokmEvent,
  type HokmOptions,
  type HokmResult,
  type HokmState,
  type HokmView,
  type Rng,
  type Seat,
  type Viewer,
} from "../../../src/index.ts";
import { allCards } from "./support.ts";

// How many full matches each kind of player plays.
const BOT_MATCHES = 150;
const RANDOM_MATCHES = 50;
// Bots play this many matches at each level of a lighter shuffle.
const LIGHT_MATCHES = 20;
// In the first matches of each kind, every action that is not legal is
// tried on every step, to see that it is refused.
const PROBED_MATCHES = 5;

const SEATS: Seat[] = [0, 1, 2, 3];
const VIEWERS: Viewer[] = [...SEATS, "spectator"];
// A match has at most 13 hands, and a hand has at most 1 + 52 actions.
const MAX_STEPS = 13 * 53;

const EVERY_ACTION: HokmAction[] = [
  ...SUITS.map((suit): HokmAction => ({ type: "chooseTrump", suit })),
  ...standardDeck().map((card): HokmAction => ({ type: "playCard", card })),
];

type Player = (view: HokmView, rng: Rng) => HokmAction;

const randomPlayer: Player = (view, rng) =>
  view.legalActions[rng.int(view.legalActions.length)]!;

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

/** Cards on the table or in won tricks. Everyone has seen them. */
function publicCards(state: HokmState): Card[] {
  return [
    ...state.trick.map((play) => play.card),
    ...state.completedTricks.flatMap((t) => t.plays.map((play) => play.card)),
  ];
}

/** Cards the viewer must not see: the stock and the hands of other seats. */
function hiddenCards(state: HokmState, viewer: Viewer): Card[] {
  return [
    ...state.stock,
    ...state.hands.flatMap((hand, seat) => (seat === viewer ? [] : hand)),
  ];
}

const OTHER_RNG = seedRng("another");

/** The same state, but with the hidden cards dealt in another way. */
function withOtherHiddenCards(state: HokmState, viewer: Viewer, rng: Rng) {
  const other = cloneData(state);
  const pool = shuffle(hiddenCards(state, viewer), rng);
  other.rng = OTHER_RNG;
  other.stock = pool.splice(0, other.stock.length);
  other.hands = other.hands.map((hand, seat) =>
    seat === viewer ? hand : pool.splice(0, hand.length),
  );
  return other;
}

/** The shuffled deck of a new hand, in the order it was dealt. */
function dealOf(state: HokmState): string {
  const hands = SEATS.map((i) => state.hands[(state.hakem + i) % 4]!);
  return [...hands.flat(), ...state.stock].join();
}

function checkCards(state: HokmState) {
  const cards = allCards(state);
  check(cards.length === 52, `${cards.length} cards in the game`);
  check(new Set(cards).size === 52, "a card is in the game twice");
  check(
    cards.every((card) => DECK.has(card)),
    "something is not a card",
  );
}

/** The score sheet: one line per finished hand, and no cards at all. */
function checkHistory(state: HokmState) {
  const finished = state.handNumber - (state.phase === "finished" ? 0 : 1);
  check(state.history.length === finished, "a hand is missing in the history");
  check(cardsIn(state.history).length === 0, "the history holds cards");
  const points = [0, 0];
  for (const hand of state.history) points[hand.winner]! += hand.points;
  check(same(points, state.score), "the history does not add up to the score");
}

/**
 * Check what every viewer sees. `probeViewer` gets one more check: its view
 * must stay the same when the hidden cards are dealt in another way.
 */
function checkViews(state: HokmState, probeViewer: Viewer, rng: Rng) {
  for (const viewer of VIEWERS) {
    const view = hokm.view(state, viewer);
    const hidden = new Set(hiddenCards(state, viewer));
    for (const card of cardsIn(view)) {
      check(!hidden.has(card), `view of ${viewer} shows hidden card ${card}`);
    }
    const isSeat = viewer !== "spectator";
    check(
      same(view.hand, isSeat ? state.hands[viewer] : []),
      `view of ${viewer} has a wrong hand`,
    );
    check(
      same(view.legalActions, isSeat ? hokm.legalActions(state, viewer) : []),
      `view of ${viewer} has wrong legal actions`,
    );
    check(
      same(view.history, state.history),
      `view of ${viewer} has a wrong history`,
    );
    if (viewer !== probeViewer) continue;
    // The view must not depend on hidden cards in any way.
    const other = withOtherHiddenCards(state, viewer, rng);
    check(
      same(hokm.view(other, viewer), view),
      `view of ${viewer} changes when hidden cards change`,
    );
  }
}

/** Events go to everyone, so they may hold public cards only. */
function checkEvents(
  events: HokmEvent[],
  before: HokmState,
  action: HokmAction,
  after: HokmState,
) {
  const visible = new Set([...publicCards(before), ...publicCards(after)]);
  if (action.type === "playCard") visible.add(action.card);
  for (const card of cardsIn(events)) {
    check(visible.has(card), `an event shows hidden card ${card}`);
  }
}

/** True if the engine takes the action. It must refuse in the right way. */
function isAccepted(state: HokmState, seat: Seat, action: HokmAction) {
  try {
    hokm.apply(state, seat, action);
    return true;
  } catch (error) {
    check(error instanceof IllegalActionError, `wrong error: ${error}`);
    return false;
  }
}

/**
 * Check who may act and what they may do. With `probe`, also try every
 * action there is for the seat in turn, and for the other seats every
 * trump choice and every card they hold.
 */
function checkTurn(state: HokmState, probe: boolean) {
  const toAct = hokm.seatsToAct(state);
  check(toAct.length === 1, `${toAct.length} seats to act`);
  const turn = toAct[0]!;

  for (const seat of SEATS) {
    const legal = hokm.legalActions(state, seat);
    if (seat !== turn) {
      check(legal.length === 0, `seat ${seat} may act out of turn`);
    } else {
      check(legal.length > 0, `seat ${seat} has no legal action`);
      const fallback = hokm.defaultAction(state, seat);
      check(
        legal.some((action) => same(action, fallback)),
        `default action ${JSON.stringify(fallback)} is not legal`,
      );
    }
    if (!probe) continue;
    const hand = state.hands[seat]!;
    for (const action of EVERY_ACTION) {
      const isOwnCard =
        action.type === "playCard" && hand.includes(action.card);
      if (seat !== turn && action.type === "playCard" && !isOwnCard) continue;
      const isLegal = legal.some((item) => same(item, action));
      check(
        isAccepted(state, seat, action) === isLegal,
        `seat ${seat}: ${JSON.stringify(action)} should have legal=${isLegal}`,
      );
    }
  }
  return turn;
}

interface MatchRecord {
  seed: string;
  options: HokmOptions;
  actions: { seat: Seat; action: HokmAction }[];
  events: HokmEvent[];
  state: HokmState;
  result: HokmResult;
}

/** Play one match to the end and check everything on every step. */
function playChecked(
  seed: string,
  player: Player,
  probe: boolean,
  options: HokmOptions = {},
) {
  const rng = createRng(seedRng(`players-${seed}`));
  const start = hokm.create({ seatCount: 4, options, seed });
  const record: Omit<MatchRecord, "result"> = {
    seed,
    options,
    actions: [],
    events: [...start.events],
    state: deepFreeze(start.state),
  };
  // At the start, only the cards dealt face up to find the Hakem are shown.
  for (const event of start.events) {
    check(
      event.type === "hakemChosen" || cardsIn(event).length === 0,
      `a ${event.type} event shows cards at the start`,
    );
  }
  checkCards(record.state);
  checkHistory(record.state);
  checkViews(record.state, "spectator", rng);
  // Every hand of a match must get its own shuffle.
  const deals = new Set([dealOf(record.state)]);

  try {
    while (hokm.result(record.state) === null) {
      check(record.actions.length < MAX_STEPS, "the match does not end");
      const before = record.state;
      const seat = checkTurn(before, probe);
      const action = player(deepFreeze(hokm.view(before, seat)), rng);
      check(
        hokm.legalActions(before, seat).some((legal) => same(legal, action)),
        `player chose ${JSON.stringify(action)}, which is not legal`,
      );

      const step = hokm.apply(before, seat, action);
      // Go on from a copy that went through JSON, as a stored game would.
      const after: HokmState = deepFreeze(
        JSON.parse(JSON.stringify(step.state)),
      );
      checkEvents(step.events, before, action, after);
      checkCards(after);
      checkHistory(after);
      checkViews(after, VIEWERS[record.actions.length % VIEWERS.length]!, rng);

      if (after.handNumber > before.handNumber) {
        const deal = dealOf(after);
        check(!deals.has(deal), "a hand got the same deal as an earlier hand");
        deals.add(deal);
      }

      record.actions.push({ seat, action });
      record.events.push(...step.events);
      record.state = after;
    }
  } catch (error) {
    throw new Error(
      `seed ${seed}, step ${record.actions.length}: ${String(error)}`,
      { cause: error },
    );
  }

  const state = record.state;
  const result = hokm.result(state)!;
  const loser = result.winner === 0 ? 1 : 0;
  check(result.score[result.winner] >= 7, `${seed}: winner has under 7`);
  check(result.score[loser] < 7, `${seed}: loser has 7 or more`);
  check(hokm.seatsToAct(state).length === 0, `${seed}: a seat can still act`);
  check(state.handNumber <= 13, `${seed}: ${state.handNumber} hands`);
  return { ...record, result };
}

/** Play a match again from its seed and its list of actions. */
function replay(record: MatchRecord) {
  let { state, events } = hokm.create({
    seatCount: 4,
    options: record.options,
    seed: record.seed,
  });
  for (const { seat, action } of record.actions) {
    const step = hokm.apply(state, seat, action);
    state = step.state;
    events = [...events, ...step.events];
  }
  return { state, events };
}

function playMany(
  name: string,
  count: number,
  player: Player,
  options: HokmOptions = {},
) {
  return Array.from({ length: count }, (_, i) =>
    playChecked(`${name}-${i}`, player, i < PROBED_MATCHES, options),
  );
}

describe("Hokm simulation", () => {
  let botMatches: MatchRecord[];
  let matches: MatchRecord[];
  let lightMatches: MatchRecord[];

  beforeAll(() => {
    botMatches = playMany("bots", BOT_MATCHES, hokmBot);
    matches = [
      ...botMatches,
      ...playMany("random", RANDOM_MATCHES, randomPlayer),
    ];
    lightMatches = (["light", "barely"] as const).flatMap((shuffle) =>
      playMany(shuffle, LIGHT_MATCHES, hokmBot, { shuffle }),
    );
  }, 120_000);

  it("plays every match to a valid end, with all checks on every step", () => {
    expect(matches).toHaveLength(BOT_MATCHES + RANDOM_MATCHES);
    for (const { result, state, events } of matches) {
      const ended = events.filter((event) => event.type === "handEnded");
      expect(ended).toEqual(
        state.history.map((hand) => ({ type: "handEnded", ...hand })),
      );
      expect(state.phase).toBe("finished");
      expect(Math.max(...result.score)).toBeGreaterThanOrEqual(7);
    }
  });

  it("gives the same match again from the same seed and actions", () => {
    for (const match of matches) {
      const again = replay(match);
      expect(again.state).toEqual(match.state);
      expect(again.events).toEqual(match.events);
    }
  });

  it("plays matches with a lighter shuffle, with all checks on every step", () => {
    expect(lightMatches).toHaveLength(2 * LIGHT_MATCHES);
    lightMatches.forEach((match, i) => {
      const level = i < LIGHT_MATCHES ? "light" : "barely";
      expect(match.state.shuffle).toBe(level);
      expect(hokm.view(match.state, "spectator").shuffle).toBe(level);
      expect(match.state.phase).toBe("finished");
      const again = replay(match);
      expect(again.state).toEqual(match.state);
      expect(again.events).toEqual(match.events);
    });
  });

  it("gives a different deal for a different seed", () => {
    const deals = botMatches.map((match) =>
      JSON.stringify(replay({ ...match, actions: [] }).state.hands),
    );
    expect(new Set(deals).size).toBe(BOT_MATCHES);
  });

  it("covers all three ways to score a hand, and wins by both teams", () => {
    const hands = matches.flatMap((match) =>
      match.events.filter((event) => event.type === "handEnded"),
    );
    expect(new Set(hands.map((hand) => hand.kot))).toEqual(
      new Set(["none", "kot", "hakemKot"]),
    );
    expect(new Set(matches.map((match) => match.result.winner)).size).toBe(2);
  });
});
