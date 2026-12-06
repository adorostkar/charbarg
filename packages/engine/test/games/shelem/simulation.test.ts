import { beforeAll, describe, expect, it } from "vitest";
import {
  cloneData,
  createRng,
  IllegalActionError,
  seedRng,
  shelem,
  SHELEM_BIDS,
  SHELEM_REDEAL_LIMIT,
  shelemBot,
  shelemMatchWinner,
  shuffle,
  standardDeck,
  type Card,
  type Rng,
  type Seat,
  type ShelemAction,
  type ShelemEvent,
  type ShelemLegal,
  type ShelemOptions,
  type ShelemResult,
  type ShelemState,
  type ShelemView,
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
const BOT_MATCHES = 30;
const SHY_MATCHES = 6;
// Bots play this many matches at each level of a lighter shuffle.
const LIGHT_MATCHES = 3;
const RANDOM_MATCHES = 60;
// In the first matches of each kind, every action that is not legal is
// tried on every step, to see that it is refused.
const PROBED_MATCHES = 2;

const SEATS: Seat[] = [0, 1, 2, 3];
const VIEWERS: Viewer[] = [...SEATS, "spectator"];
// A long match of bots has about 60 hands of at most 70 actions, and a few
// more for each redeal.
const MAX_STEPS = 20_000;

// The table options change from match to match.
const OPTIONS: ShelemOptions[] = [
  {},
  { strictMode: true },
  { triplePenalty: false },
  { strictMode: true, triplePenalty: false },
];

const CALLS_AND_PLAYS: ShelemAction[] = [
  ...SHELEM_BIDS.map((bid): ShelemAction => ({ type: "bid", bid })),
  { type: "pass" },
  ...standardDeck().map((card): ShelemAction => ({ type: "playCard", card })),
];

type Player = (view: ShelemView, rng: Rng) => ShelemAction;

/**
 * A player with no plan. It passes half of the time, so that the bidding
 * does not always end with the highest bid.
 */
const randomPlayer: Player = (view, rng) => {
  const legal = view.legalActions;
  const pass = legal.find((action) => action.type === "pass");
  if (pass && rng.int(2) === 0) return pass;
  const chosen = legal[rng.int(legal.length)]!;
  if (chosen.type !== "discard") return chosen;
  const cards = shuffle(chosen.from, rng).slice(0, chosen.count);
  return { type: "discard", cards };
};

/**
 * Bots that never want to bid: in the bidding they pass. Only the seat
 * before the dealer lets the bot call, and only once the hand was dealt
 * again as often as the bot allows. So every hand shows that the bot ends
 * the passes.
 */
const shyPlayer: Player = (view, rng) => {
  const isLastCall =
    view.bidding.length === 2 && view.bidding.every((c) => c.bid === "pass");
  const mayCall = isLastCall && view.redeals >= SHELEM_REDEAL_LIMIT;
  return view.phase === "bidding" && !mayCall
    ? { type: "pass" }
    : shelemBot(view, rng);
};

/** True if the action is what the entry in the list of legal actions allows. */
function fits(legal: ShelemLegal, action: ShelemAction): boolean {
  if (legal.type === "discard") {
    return (
      action.type === "discard" &&
      action.cards.length === legal.count &&
      new Set(action.cards).size === legal.count &&
      action.cards.every((card) => legal.from.includes(card))
    );
  }
  return same(legal, action);
}

/** What the seat in turn may do by the rules, worked out in a plain way. */
function wantedLegal(state: ShelemState, turn: Seat): ShelemLegal[] {
  const hand = state.hands[turn]!;
  if (state.phase === "discard") {
    return [{ type: "discard", count: 4, from: hand }];
  }
  if (state.phase === "play") {
    const led = state.trick[0]?.card[1];
    const follow = hand.filter((card) => card[1] === led);
    const cards = follow.length > 0 ? follow : hand;
    return cards.map((card) => ({ type: "playCard", card }));
  }
  const bids = state.bidding.flatMap((call) =>
    call.bid === "pass" ? [] : [call.bid],
  );
  const high = bids.length > 0 ? SHELEM_BIDS.indexOf(bids.at(-1)!) : -1;
  const legal: ShelemLegal[] = SHELEM_BIDS.slice(high + 1).map((bid) => ({
    type: "bid",
    bid,
  }));
  // Every seat may pass. If all four pass, the cards are dealt again.
  legal.push({ type: "pass" });
  return legal;
}

/** Cards on the table or in won tricks. Everyone has seen them. */
function publicCards(state: ShelemState): Card[] {
  return [
    ...state.trick.map((play) => play.card),
    ...state.completedTricks.flatMap((t) => t.plays.map((play) => play.card)),
  ];
}

/**
 * Cards the viewer must not see: the hands of other seats, the widow, and
 * the cards put down if the viewer is not the declarer.
 */
function hiddenCards(state: ShelemState, viewer: Viewer): Card[] {
  return [
    ...state.widow,
    ...(viewer === state.declarer ? [] : state.discard),
    ...state.hands.flatMap((hand, seat) => (seat === viewer ? [] : hand)),
  ];
}

const OTHER_RNG = seedRng("another");

/** The same state, but with the hidden cards dealt in another way. */
function withOtherHiddenCards(state: ShelemState, viewer: Viewer, rng: Rng) {
  const other = cloneData(state);
  const pool = shuffle(hiddenCards(state, viewer), rng);
  other.rng = OTHER_RNG;
  other.widow = pool.splice(0, other.widow.length);
  if (viewer !== state.declarer) {
    other.discard = pool.splice(0, other.discard.length);
  }
  other.hands = other.hands.map((hand, seat) =>
    seat === viewer ? hand : pool.splice(0, hand.length),
  );
  return other;
}

/** The shuffled deck of a new hand, in the order it was dealt. */
function dealOf(state: ShelemState): string {
  const hands = SEATS.map((i) => state.hands[(state.dealer + 1 + i) % 4]!);
  return [...hands.flat(), ...state.widow].join();
}

/** Check that every card is in the place where the phase wants it. */
function checkCards(state: ShelemState) {
  checkFullDeck(allCards(state));
  const sizes = state.hands.map((hand) => hand.length);
  const down = `${state.widow.length} + ${state.discard.length}`;
  if (state.phase === "bidding") {
    check(same(sizes, [12, 12, 12, 12]), `hands of ${sizes} in the bidding`);
    check(down === "4 + 0", `${down} cards face down in the bidding`);
  } else if (state.phase === "discard") {
    const wanted = SEATS.map((seat) => (seat === state.declarer ? 16 : 12));
    check(same(sizes, wanted), `hands of ${sizes} before the discard`);
    check(down === "0 + 0", `${down} cards face down before the discard`);
  } else {
    const blind = state.bid === "blindShelem";
    check(down === (blind ? "4 + 0" : "0 + 4"), `${down} cards face down`);
    const points = state.completedTricks.reduce((sum, t) => sum + t.points, 0);
    check(
      state.trickPoints[0] + state.trickPoints[1] === points,
      "the trick points do not add up",
    );
  }
}

/**
 * Check what every viewer sees. `probeViewer` gets one more check: its view
 * must stay the same when the hidden cards are dealt in another way.
 */
function checkViews(state: ShelemState, probeViewer: Viewer, rng: Rng) {
  for (const viewer of VIEWERS) {
    const view = shelem.view(state, viewer);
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
      same(view.discard, viewer === state.declarer ? state.discard : []),
      `view of ${viewer} has wrong cards put down`,
    );
    check(
      same(view.legalActions, isSeat ? shelem.legalActions(state, viewer) : []),
      `view of ${viewer} has wrong legal actions`,
    );
    if (viewer !== probeViewer) continue;
    check(
      same(view.bidding, state.bidding) && same(view.history, state.history),
      `view of ${viewer} has a wrong bidding or score sheet`,
    );
    check(view.redeals === state.redeals, `view of ${viewer}: wrong redeals`);
    // The view must not depend on hidden cards in any way.
    const other = withOtherHiddenCards(state, viewer, rng);
    check(
      same(shelem.view(other, viewer), view),
      `view of ${viewer} changes when hidden cards change`,
    );
  }
}

/** Events go to everyone, so they may hold public cards only. */
function checkEvents(
  events: ShelemEvent[],
  before: ShelemState,
  action: ShelemAction,
  after: ShelemState,
) {
  const visible = new Set([...publicCards(before), ...publicCards(after)]);
  if (action.type === "playCard") visible.add(action.card);
  for (const card of cardsIn(events)) {
    check(visible.has(card), `an event shows hidden card ${card}`);
  }
  for (const event of events) {
    if (event.type !== "handEnded") continue;
    const { made, points, score, declarer } = event;
    check(made[0] + made[1] === 165, `the teams made ${made}, not 165`);
    check(
      score[0] === before.score[0] + points[0] &&
        score[1] === before.score[1] + points[1],
      "the score does not add up",
    );
    check(declarer === before.declarer, "the wrong declarer is on the sheet");
    check(event.redeals === before.redeals, "wrong redeals on the sheet");
    check(same(after.history.at(-1), { ...event, type: undefined }), "sheet");
  }
}

/**
 * Check a step of the bidding. If it is the third pass with no bid, the
 * same dealer must deal the same hand again at once, and nothing else may
 * change. If not, the cards must stay where they are.
 */
function checkRedeal(
  events: ShelemEvent[],
  before: ShelemState,
  action: ShelemAction,
  after: ShelemState,
) {
  const allPassed =
    action.type === "pass" &&
    before.bidding.length === 2 &&
    before.bidding.every((call) => call.bid === "pass");
  const types = events.map((event) => event.type);
  if (!allPassed) {
    check(!types.includes("allPassed"), "a redeal with no three passes");
    const sameHand = after.handNumber === before.handNumber;
    check(
      after.redeals === (sameHand ? before.redeals : 0),
      `redeals went from ${before.redeals} to ${after.redeals}`,
    );
    return;
  }
  check(same(types, ["passed", "allPassed", "dealt"]), `events: ${types}`);
  const wanted: ShelemEvent = {
    type: "allPassed",
    handNumber: before.handNumber,
    dealer: before.dealer,
    redeals: before.redeals + 1,
  };
  check(same(events[1], wanted), `event: ${JSON.stringify(events[1])}`);
  check(after.redeals === before.redeals + 1, "the redeal is not counted");
  check(after.phase === "bidding", `phase ${after.phase} after a redeal`);
  check(after.bidding.length === 0, "old calls are left after a redeal");
  check(after.turn === (before.dealer + 1) % 4, "wrong first seat");
  const kept = (state: ShelemState) => ({
    ...state,
    ...{ rng: 0, hands: 0, widow: 0, bidding: 0, turn: 0, redeals: 0 },
  });
  check(same(kept(after), kept(before)), "a redeal changed something else");
  check(!same(after.rng, before.rng), "a redeal with no new shuffle");
}

/** True if the engine takes the action. It must refuse in the right way. */
function isAccepted(state: ShelemState, seat: Seat, action: ShelemAction) {
  try {
    shelem.apply(state, seat, action);
    return true;
  } catch (error) {
    check(error instanceof IllegalActionError, `wrong error: ${error}`);
    return false;
  }
}

/** Sets of cards to put down, good and bad ones, for a seat to try. */
function discardsToTry(state: ShelemState, seat: Seat): ShelemAction[] {
  const hand = state.hands[seat]!;
  const notOwn = allCards(state).filter((card) => !hand.includes(card));
  return [
    hand.slice(0, 4),
    hand.slice(-4),
    hand.slice(0, 3),
    hand.slice(0, 5),
    [hand[0]!, hand[0]!, hand[1]!, hand[2]!],
    [...hand.slice(0, 3), notOwn[0]!],
    notOwn.slice(0, 4),
    [],
  ].map((cards) => ({ type: "discard", cards }));
}

/**
 * Check who may act and what they may do. With `probe`, also try every
 * call, every card and some sets of cards to put down for the seat in
 * turn. For the other seats, try the same, but only the cards they hold.
 */
function checkTurn(state: ShelemState, probe: boolean) {
  const toAct = shelem.seatsToAct(state);
  check(toAct.length === 1, `${toAct.length} seats to act`);
  const turn = toAct[0]!;
  if (state.phase === "bidding" && turn === state.dealer) {
    check(
      state.bidding.some((call) => call.bid !== "pass"),
      "the dealer is asked to call when nobody has bid",
    );
  }

  for (const seat of SEATS) {
    const legal = shelem.legalActions(state, seat);
    if (seat !== turn) {
      check(legal.length === 0, `seat ${seat} may act out of turn`);
    } else {
      check(legal.length > 0, `seat ${seat} has no legal action`);
      check(
        same(legal, wantedLegal(state, seat)),
        `seat ${seat} has wrong legal actions: ${JSON.stringify(legal)}`,
      );
      const fallback = shelem.defaultAction(state, seat);
      check(
        legal.some((item) => fits(item, fallback)),
        `default action ${JSON.stringify(fallback)} is not legal`,
      );
    }
    if (!probe) continue;
    const hand = state.hands[seat]!;
    for (const action of [...CALLS_AND_PLAYS, ...discardsToTry(state, seat)]) {
      const isOwnCard =
        action.type === "playCard" && hand.includes(action.card);
      if (seat !== turn && action.type === "playCard" && !isOwnCard) continue;
      const isLegal = legal.some((item) => fits(item, action));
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
  options: ShelemOptions;
  actions: { seat: Seat; action: ShelemAction }[];
  events: ShelemEvent[];
  state: ShelemState;
  result: ShelemResult;
}

/** Play one match to the end and check everything on every step. */
function playChecked(
  seed: string,
  options: ShelemOptions,
  player: Player,
  probe: boolean,
) {
  const rng = createRng(seedRng(`players-${seed}`));
  const start = shelem.create({ seatCount: 4, options, seed });
  const record: Omit<MatchRecord, "result"> = {
    seed,
    options,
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
  checkViews(record.state, "spectator", rng);
  // Every deal of a match must get its own shuffle, a redeal too.
  const deals = new Set([dealOf(record.state)]);

  try {
    while (shelem.result(record.state) === null) {
      check(record.actions.length < MAX_STEPS, "the match does not end");
      const before = record.state;
      const seat = checkTurn(before, probe);
      const action = player(deepFreeze(shelem.view(before, seat)), rng);
      check(
        shelem.legalActions(before, seat).some((legal) => fits(legal, action)),
        `player chose ${JSON.stringify(action)}, which is not legal`,
      );

      const step = shelem.apply(before, seat, action);
      // Go on from a copy that went through JSON, as a stored game would.
      const after: ShelemState = deepFreeze(
        JSON.parse(JSON.stringify(step.state)),
      );
      checkEvents(step.events, before, action, after);
      checkRedeal(step.events, before, action, after);
      checkCards(after);
      checkViews(after, VIEWERS[record.actions.length % VIEWERS.length]!, rng);

      const isNewHand = after.handNumber > before.handNumber;
      if (isNewHand || after.redeals > before.redeals) {
        const deal = dealOf(after);
        check(!deals.has(deal), "a deal is the same as an earlier deal");
        deals.add(deal);
        const dealer = isNewHand ? (before.dealer + 1) % 4 : before.dealer;
        check(after.dealer === dealer, "wrong dealer of the new deal");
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
  const result = shelem.result(state)!;
  check(result.winner === shelemMatchWinner(state.score), `${seed}: winner`);
  check(same(result.score, state.score), `${seed}: wrong final score`);
  check(same(state.history.at(-1)?.score, state.score), `${seed}: sheet`);
  check(state.history.length === state.handNumber, `${seed}: hands missing`);
  check(shelem.seatsToAct(state).length === 0, `${seed}: a seat can still act`);
  return { ...record, result };
}

/** Play a match again from its seed and its list of actions. */
function replay(record: MatchRecord) {
  let { state, events } = shelem.create({
    seatCount: 4,
    options: record.options,
    seed: record.seed,
  });
  for (const { seat, action } of record.actions) {
    const step = shelem.apply(state, seat, action);
    state = step.state;
    events = [...events, ...step.events];
  }
  return { state, events };
}

function playMany(
  name: string,
  count: number,
  player: Player,
  more: ShelemOptions = {},
) {
  return Array.from({ length: count }, (_, i) =>
    playChecked(
      `${name}-${i}`,
      { ...OPTIONS[i % OPTIONS.length]!, ...more },
      player,
      i < PROBED_MATCHES,
    ),
  );
}

describe("Shelem simulation", () => {
  let botMatches: MatchRecord[];
  let shyMatches: MatchRecord[];
  let matches: MatchRecord[];
  let lightMatches: MatchRecord[];

  beforeAll(() => {
    botMatches = playMany("bots", BOT_MATCHES, shelemBot);
    shyMatches = playMany("shy", SHY_MATCHES, shyPlayer);
    matches = [
      ...botMatches,
      ...shyMatches,
      ...playMany("random", RANDOM_MATCHES, randomPlayer),
    ];
    lightMatches = (["light", "barely"] as const).flatMap((shuffle) =>
      playMany(shuffle, LIGHT_MATCHES, shelemBot, { shuffle }),
    );
  }, 120_000);

  it("plays every match to a valid end, with all checks on every step", () => {
    expect(matches).toHaveLength(BOT_MATCHES + SHY_MATCHES + RANDOM_MATCHES);
    for (const { result, state } of matches) {
      expect(state.phase).toBe("finished");
      const [high, low] = [
        Math.max(...result.score),
        Math.min(...result.score),
      ];
      expect(high > 1165 || high - low >= 1165).toBe(true);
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

  it("plays matches with a lighter shuffle, with all checks on every step", () => {
    expect(lightMatches).toHaveLength(2 * LIGHT_MATCHES);
    const levels = lightMatches.map((match) => match.state.options.shuffle);
    expect(levels).toEqual([
      ...["light", "light", "light"],
      ...["barely", "barely", "barely"],
    ]);
    for (const match of lightMatches) {
      expect(match.state.phase).toBe("finished");
      const again = replay(match);
      expect(again.state).toEqual(match.state);
      expect(again.events).toEqual(match.events);
    }
  });

  it("deals again when the three seats after the dealer pass", () => {
    const random = matches.slice(BOT_MATCHES + SHY_MATCHES);
    const redeals = random.flatMap((match) =>
      match.state.history.map((hand) => hand.redeals),
    );
    // Hands were dealt once, again once, and again more than once.
    expect(redeals).toContain(0);
    expect(redeals).toContain(1);
    expect(Math.max(...redeals)).toBeGreaterThan(1);
    for (const match of random) {
      const count = match.events.filter((e) => e.type === "allPassed").length;
      // Redeals of the hand in play when the match ended are not on the sheet.
      expect(count).toBeGreaterThanOrEqual(
        match.state.history.reduce((sum, hand) => sum + hand.redeals, 0),
      );
    }
  });

  it("lets bots pass, but not for ever", () => {
    for (const { state } of shyMatches) {
      // Everyone passed until the bot of the seat before the dealer bid.
      for (const hand of state.history) {
        expect(hand).toMatchObject({
          redeals: SHELEM_REDEAL_LIMIT,
          declarer: (hand.dealer + 3) % 4,
          bid: 90,
        });
      }
    }
    // Bots that play as they like never pass more often than that.
    for (const { state } of botMatches) {
      for (const hand of state.history) {
        expect(hand.redeals).toBeLessThanOrEqual(SHELEM_REDEAL_LIMIT);
      }
    }
  });

  it("covers the ways a hand and a match can go", () => {
    const hands = matches.flatMap((match) => match.state.history);
    const seen = new Set<string>();
    for (const { bid, success, points, declarer } of hands) {
      if (typeof bid !== "number") {
        seen.add(`${bid} ${success ? "made" : "lost"}`);
      } else if (success) {
        seen.add("number made");
      } else {
        seen.add(`number lost ${-points[declarer % 2]! / bid} times`);
      }
    }
    // A Shelem that is made is too rare to wait for. The unit tests have it.
    expect([...seen].sort()).toEqual([
      "blindShelem lost",
      "number lost 1 times",
      "number lost 2 times",
      "number lost 3 times",
      "number made",
      "shelem lost",
    ]);
    // The seat before the dealer bid after two passes, with no redeal
    // before. And a dealer, who is asked last, won a bidding.
    expect(
      matches.some((match) =>
        match.events.some(
          (event, i, events) =>
            event.type === "bid" &&
            [1, 2].every((back) => events[i - back]?.type === "passed") &&
            events[i - 3]?.type === "dealt" &&
            events[i - 4]?.type !== "allPassed",
        ),
      ),
    ).toBe(true);
    expect(hands.some((hand) => hand.declarer === hand.dealer)).toBe(true);
    // Matches ended above 1165 and by a lead of 1165, and both teams won.
    const ends = matches.map(({ result }) => Math.max(...result.score) > 1165);
    expect(new Set(ends).size).toBe(2);
    expect(new Set(matches.map((match) => match.result.winner)).size).toBe(2);
  });
});
