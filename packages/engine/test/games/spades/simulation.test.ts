import { beforeAll, describe, expect, it } from "vitest";
import {
  cloneData,
  createRng,
  IllegalActionError,
  seedRng,
  shuffle,
  spades,
  spadesBot,
  spadesMatchWinner,
  standardDeck,
  type Card,
  type Rng,
  type Seat,
  type SpadesAction,
  type SpadesBid,
  type SpadesEvent,
  type SpadesResult,
  type SpadesState,
  type SpadesView,
  type Viewer,
} from "../../../src/index.ts";
import {
  cardsIn,
  check,
  checkFullDeck,
  deepFreeze,
  same,
} from "../../support/simulation.ts";
import { allCards } from "./support.ts";

// How many full matches each kind of player plays.
const BOT_MATCHES = 100;
const BOLD_MATCHES = 20;
const RANDOM_MATCHES = 60;
// In the first matches of each kind, every action that is not legal is
// tried on every step, to see that it is refused.
const PROBED_MATCHES = 3;

const SEATS: Seat[] = [0, 1, 2, 3];
const VIEWERS: Viewer[] = [...SEATS, "spectator"];
// A hand has at most 8 actions in the bidding and 52 cards.
const MAX_STEPS = 20_000;

const OPEN_BIDS: SpadesBid[] = [
  "nil",
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  8,
  9,
  10,
  11,
  12,
  13,
];

// Every action there is, and two bids that are never legal.
const EVERY_ACTION: SpadesAction[] = [
  { type: "look" },
  ...[...OPEN_BIDS, "blindNil" as const, 0, 14].map((bid): SpadesAction => ({
    type: "bid",
    bid,
  })),
  ...standardDeck().map((card): SpadesAction => ({ type: "playCard", card })),
];

type Player = (view: SpadesView, rng: Rng) => SpadesAction;

/**
 * A player with no plan. It does not bid more than 5 tricks: with higher
 * bids both teams fail in every hand, and each match is over at once.
 */
const randomPlayer: Player = (view, rng) => {
  const legal = view.legalActions.filter(
    (action) =>
      action.type !== "bid" ||
      typeof action.bid !== "number" ||
      action.bid <= 5,
  );
  return legal[rng.int(legal.length)]!;
};

/** The bot, but it bids Blind Nil whenever it may. */
const boldPlayer: Player = (view, rng) =>
  view.legalActions.find(
    (action) => action.type === "bid" && action.bid === "blindNil",
  ) ?? spadesBot(view, rng);

/** What the seat in turn may do by the rules, worked out in a plain way. */
function wantedLegal(state: SpadesState, turn: Seat): SpadesAction[] {
  if (state.phase === "bidding") {
    if (!state.looked[turn]) {
      return [{ type: "bid", bid: "blindNil" }, { type: "look" }];
    }
    return OPEN_BIDS.map((bid) => ({ type: "bid", bid }));
  }
  const hand = state.hands[turn]!;
  const led = state.trick[0]?.card[1];
  const isSpadePlayed = publicCards(state).some((card) => card[1] === "S");
  let cards = hand.filter((card) => card[1] === led);
  if (cards.length === 0 && led === undefined && !isSpadePlayed) {
    cards = hand.filter((card) => card[1] !== "S");
  }
  if (cards.length === 0) cards = hand;
  return cards.map((card) => ({ type: "playCard", card }));
}

/** Cards on the table or in won tricks. Everyone has seen them. */
function publicCards(state: SpadesState): Card[] {
  return [
    ...state.trick.map((play) => play.card),
    ...state.completedTricks.flatMap((t) => t.plays.map((play) => play.card)),
  ];
}

/** True if the viewer is a seat that has looked at its cards. */
const seesOwnHand = (state: SpadesState, viewer: Viewer) =>
  viewer !== "spectator" && state.looked[viewer] === true;

/**
 * Cards the viewer must not see: the hands of other seats, and its own
 * hand as long as it lies face down.
 */
function hiddenCards(state: SpadesState, viewer: Viewer): Card[] {
  return state.hands.flatMap((hand, seat) =>
    seat === viewer && seesOwnHand(state, viewer) ? [] : hand,
  );
}

const OTHER_RNG = seedRng("another");

/** The same state, but with the hidden cards dealt in another way. */
function withOtherHiddenCards(state: SpadesState, viewer: Viewer, rng: Rng) {
  const other = cloneData(state);
  const pool = shuffle(hiddenCards(state, viewer), rng);
  other.rng = OTHER_RNG;
  other.hands = other.hands.map((hand, seat) =>
    seat === viewer && seesOwnHand(state, viewer)
      ? hand
      : pool.splice(0, hand.length),
  );
  return other;
}

/** The shuffled deck of a new hand, in the order it was dealt. */
function dealOf(state: SpadesState): string {
  return SEATS.flatMap((i) => state.hands[(state.dealer + 1 + i) % 4]!).join();
}

/** Check the cards, and the counts that follow from the cards played. */
function checkCards(state: SpadesState) {
  checkFullDeck(allCards(state));
  const sizes = state.hands.map((hand) => hand.length);
  const tricks = state.tricksWon.reduce((sum, won) => sum + won, 0);
  check(tricks === state.completedTricks.length, "the tricks do not add up");
  if (state.phase === "bidding") {
    check(same(sizes, [13, 13, 13, 13]), `hands of ${sizes} in the bidding`);
    check(publicCards(state).length === 0, "a card is played in the bidding");
  } else {
    check(!state.bids.includes(null), "a bid is missing in the play");
    check(!state.looked.includes(false), "a hand is face down in the play");
  }
  const isSpadePlayed = publicCards(state).some((card) => card[1] === "S");
  check(state.spadesBroken === isSpadePlayed, "wrong mark for broken spades");
  check(
    state.bags.every((bags) => bags >= 0 && bags <= 9),
    `bags of ${state.bags}`,
  );
}

/** At the start of a hand, only a team 100 or more behind has cards face down. */
function checkNewHand(state: SpadesState) {
  const wanted = SEATS.map(
    (seat) => state.score[(seat + 1) % 2]! - state.score[seat % 2]! < 100,
  );
  check(same(state.looked, wanted), `cards face up: ${state.looked}`);
}

/**
 * Check what every viewer sees. `probeViewer` gets one more check: its view
 * must stay the same when the hidden cards are dealt in another way.
 */
function checkViews(state: SpadesState, probeViewer: Viewer, rng: Rng) {
  for (const viewer of VIEWERS) {
    const view = spades.view(state, viewer);
    const hidden = new Set(hiddenCards(state, viewer));
    for (const card of cardsIn(view)) {
      check(!hidden.has(card), `view of ${viewer} shows hidden card ${card}`);
    }
    const isSeat = viewer !== "spectator";
    const ownHand =
      isSeat && seesOwnHand(state, viewer) ? state.hands[viewer] : [];
    check(same(view.hand, ownHand), `view of ${viewer} has a wrong hand`);
    check(
      same(view.legalActions, isSeat ? spades.legalActions(state, viewer) : []),
      `view of ${viewer} has wrong legal actions`,
    );
    if (viewer !== probeViewer) continue;
    check(
      same(view.bids, state.bids) && same(view.history, state.history),
      `view of ${viewer} has wrong bids or a wrong score sheet`,
    );
    // The view must not depend on hidden cards in any way.
    const other = withOtherHiddenCards(state, viewer, rng);
    check(
      same(spades.view(other, viewer), view),
      `view of ${viewer} changes when hidden cards change`,
    );
  }
}

/** Events go to everyone, so they may hold public cards only. */
function checkEvents(
  events: SpadesEvent[],
  before: SpadesState,
  action: SpadesAction,
  after: SpadesState,
) {
  const visible = new Set([...publicCards(before), ...publicCards(after)]);
  if (action.type === "playCard") visible.add(action.card);
  for (const card of cardsIn(events)) {
    check(visible.has(card), `an event shows hidden card ${card}`);
  }
  for (const event of events) {
    if (event.type !== "handEnded") continue;
    const { tricksWon, points, score, bids } = event;
    const tricks = tricksWon.reduce((sum, won) => sum + won, 0);
    check(tricks === 13, `${tricks} tricks in a hand`);
    check(
      score[0] === before.score[0] + points[0] &&
        score[1] === before.score[1] + points[1],
      "the score does not add up",
    );
    check(same(bids, before.bids), "wrong bids on the score sheet");
    check(same(after.history.at(-1), { ...event, type: undefined }), "sheet");
  }
}

/** True if the engine takes the action. It must refuse in the right way. */
function isAccepted(state: SpadesState, seat: Seat, action: SpadesAction) {
  try {
    spades.apply(state, seat, action);
    return true;
  } catch (error) {
    check(error instanceof IllegalActionError, `wrong error: ${error}`);
    return false;
  }
}

/**
 * Check who may act and what they may do. With `probe`, also try every
 * action there is for the seat in turn, and for the other seats every
 * bid, the look and every card they hold.
 */
function checkTurn(state: SpadesState, probe: boolean) {
  const toAct = spades.seatsToAct(state);
  check(toAct.length === 1, `${toAct.length} seats to act`);
  const turn = toAct[0]!;

  for (const seat of SEATS) {
    const legal = spades.legalActions(state, seat);
    if (seat !== turn) {
      check(legal.length === 0, `seat ${seat} may act out of turn`);
    } else {
      check(
        same(legal, wantedLegal(state, seat)),
        `seat ${seat} has wrong legal actions: ${JSON.stringify(legal)}`,
      );
      const fallback = spades.defaultAction(state, seat);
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
  actions: { seat: Seat; action: SpadesAction }[];
  events: SpadesEvent[];
  state: SpadesState;
  result: SpadesResult;
}

/** Play one match to the end and check everything on every step. */
function playChecked(seed: string, player: Player, probe: boolean) {
  const rng = createRng(seedRng(`players-${seed}`));
  const start = spades.create({ seatCount: 4, options: {}, seed });
  const record: Omit<MatchRecord, "result"> = {
    seed,
    actions: [],
    events: [...start.events],
    state: deepFreeze(start.state),
  };
  // Nothing is face up at the start.
  check(
    cardsIn(start.events).length === 0,
    "an event shows a card at the start",
  );
  checkCards(record.state);
  checkNewHand(record.state);
  checkViews(record.state, "spectator", rng);
  // Every hand of a match must get its own shuffle.
  const deals = new Set([dealOf(record.state)]);

  try {
    while (spades.result(record.state) === null) {
      check(record.actions.length < MAX_STEPS, "the match does not end");
      const before = record.state;
      const seat = checkTurn(before, probe);
      const action = player(deepFreeze(spades.view(before, seat)), rng);
      check(
        spades.legalActions(before, seat).some((legal) => same(legal, action)),
        `player chose ${JSON.stringify(action)}, which is not legal`,
      );

      const step = spades.apply(before, seat, action);
      // Go on from a copy that went through JSON, as a stored game would.
      const after: SpadesState = deepFreeze(
        JSON.parse(JSON.stringify(step.state)),
      );
      checkEvents(step.events, before, action, after);
      checkCards(after);
      checkViews(after, VIEWERS[record.actions.length % VIEWERS.length]!, rng);

      if (after.handNumber > before.handNumber) {
        const deal = dealOf(after);
        check(!deals.has(deal), "a hand got the same deal as an earlier hand");
        deals.add(deal);
        check(after.dealer === (before.dealer + 1) % 4, "wrong next dealer");
        check(after.turn === (after.dealer + 1) % 4, "wrong seat bids first");
        checkNewHand(after);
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
  const result = spades.result(state)!;
  check(result.winner === spadesMatchWinner(state.score), `${seed}: winner`);
  check(same(result.score, state.score), `${seed}: wrong final score`);
  check(same(state.history.at(-1)?.score, state.score), `${seed}: sheet`);
  check(state.history.length === state.handNumber, `${seed}: hands missing`);
  check(spades.seatsToAct(state).length === 0, `${seed}: a seat can still act`);
  return { ...record, result };
}

/** Play a match again from its seed and its list of actions. */
function replay(record: MatchRecord) {
  let { state, events } = spades.create({
    seatCount: 4,
    options: {},
    seed: record.seed,
  });
  for (const { seat, action } of record.actions) {
    const step = spades.apply(state, seat, action);
    state = step.state;
    events = [...events, ...step.events];
  }
  return { state, events };
}

function playMany(name: string, count: number, player: Player) {
  return Array.from({ length: count }, (_, i) =>
    playChecked(`${name}-${i}`, player, i < PROBED_MATCHES),
  );
}

describe("Spades simulation", () => {
  let botMatches: MatchRecord[];
  let matches: MatchRecord[];

  beforeAll(() => {
    botMatches = playMany("bots", BOT_MATCHES, spadesBot);
    matches = [
      ...botMatches,
      ...playMany("bold", BOLD_MATCHES, boldPlayer),
      ...playMany("random", RANDOM_MATCHES, randomPlayer),
    ];
  }, 120_000);

  it("plays every match to a valid end, with all checks on every step", () => {
    expect(matches).toHaveLength(BOT_MATCHES + BOLD_MATCHES + RANDOM_MATCHES);
    for (const { result, state } of matches) {
      expect(state.phase).toBe("finished");
      const [high, low] = [
        Math.max(...result.score),
        Math.min(...result.score),
      ];
      expect(high >= 500 || low <= -200).toBe(true);
      expect(high).toBeGreaterThan(low);
      expect(result.score[result.winner]).toBe(high);
    }
  });

  it("gives the same match again from the same seed and actions", () => {
    for (const match of matches) {
      const again = replay(match);
      expect(again.state).toEqual(match.state);
      expect(again.events).toEqual(match.events);
    }
  });

  it("gives a different deal for a different seed", () => {
    const deals = botMatches.map((match) =>
      JSON.stringify(replay({ ...match, actions: [] }).state.hands),
    );
    expect(new Set(deals).size).toBe(BOT_MATCHES);
  });

  it("covers the ways a hand and a match can go", () => {
    const seen = new Set<string>();
    for (const hand of matches.flatMap((match) => match.state.history)) {
      hand.bids.forEach((bid, seat) => {
        if (typeof bid === "number") return;
        seen.add(`${bid} ${hand.tricksWon[seat] === 0 ? "made" : "lost"}`);
      });
      for (const team of [0, 1]) {
        const seats = [team, team + 2].filter(
          (seat) => typeof hand.bids[seat] === "number",
        );
        const bid = seats.reduce((sum, s) => sum + Number(hand.bids[s]), 0);
        const won = seats.reduce((sum, s) => sum + hand.tricksWon[s]!, 0);
        if (seats.length > 0) seen.add(won >= bid ? "bid made" : "bid lost");
        if (hand.bagPenalty[team]! > 0) seen.add("bag penalty");
      }
    }
    for (const { result } of matches) {
      seen.add(
        Math.max(...result.score) >= 500 ? "won at 500" : "lost at -200",
      );
    }
    expect([...seen].sort()).toEqual([
      "bag penalty",
      "bid lost",
      "bid made",
      "blindNil lost",
      "blindNil made",
      "lost at -200",
      "nil lost",
      "nil made",
      "won at 500",
    ]);
    expect(new Set(matches.map((match) => match.result.winner)).size).toBe(2);
    // Seats looked at cards that were dealt face down.
    expect(
      matches.some((match) => match.events.some((e) => e.type === "looked")),
    ).toBe(true);
  });
});
