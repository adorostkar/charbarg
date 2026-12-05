import { beforeAll, describe, expect, it } from "vitest";
import {
  cloneData,
  createRng,
  IllegalActionError,
  seedRng,
  shuffle,
  standardDeck,
  startTwentyOneRound,
  twentyOne,
  twentyOneShoeAfterRound,
  twentyOneShoeCards,
  type Card,
  type Rng,
  type Seat,
  type TwentyOneAction,
  type TwentyOneEvent,
  type TwentyOneHand,
  type TwentyOneLegal,
  type TwentyOneOutcome,
  type TwentyOneResult,
  type TwentyOneShoe,
  type TwentyOneState,
  type Viewer,
} from "../../../src/index.ts";
import {
  carefulPlayer,
  randomPlayer,
  splitter,
  wildPlayer,
  type Player,
} from "./players.ts";
import { allCards } from "./support.ts";

// A session is one table that plays many rounds in a row. The shoe and the
// chips go from round to round, and players come and go between rounds.
const ROUNDS_PER_SESSION = 100;
// The kinds of table, and how many sessions each kind plays.
const TABLES: { name: string; sessions: number; players: Player[] }[] = [
  { name: "careful", sessions: 10, players: [carefulPlayer] },
  { name: "random", sessions: 10, players: [randomPlayer] },
  { name: "wild", sessions: 4, players: [wildPlayer] },
  {
    name: "mixed",
    sessions: 6,
    players: [carefulPlayer, randomPlayer, wildPlayer, splitter, randomPlayer],
  },
];
const SESSIONS = TABLES.reduce((sum, table) => sum + table.sessions, 0);
// In the first sessions of each kind, a list of legal and illegal actions
// is tried for every seat on every step.
const PROBED_SESSIONS = 2;

const SEATS: Seat[] = [0, 1, 2, 3, 4];
const VIEWERS: Viewer[] = [...SEATS, "spectator"];
// 5 bets, 5 insurance answers, and far more hits than 20 hands can take.
const MAX_STEPS = 300;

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
const SHOE = [...twentyOneShoeCards()].sort().join();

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
const sorted = (cards: Card[]) => [...cards].sort().join();

// The test has its own way to count a hand, so it does not just repeat
// the code under test.
const points = (card: Card) =>
  card[0] === "A" ? 11 : "TJQK".includes(card[0]!) ? 10 : Number(card[0]);

function totalOf(cards: Card[]): number {
  let total = cards.reduce((sum, card) => sum + points(card), 0);
  let aces = cards.filter((card) => card[0] === "A").length;
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

const isNatural = (cards: Card[]) =>
  cards.length === 2 && totalOf(cards) === 21;
const isBlackjack = (hand: TwentyOneHand) =>
  !hand.fromSplit && isNatural(hand.cards);

function playersOf(state: TwentyOneState) {
  return state.seats.flatMap((player, seat) =>
    player ? [{ seat, player }] : [],
  );
}

function handsOf(state: TwentyOneState): TwentyOneHand[] {
  return playersOf(state).flatMap(({ player }) => player.hands);
}

/** The cards everyone can see: all hands, and the dealer's face-up cards. */
function publicCards(state: TwentyOneState): Card[] {
  const { cards, holeHidden } = state.dealer;
  return [
    ...handsOf(state).flatMap((hand) => hand.cards),
    ...(holeHidden ? cards.slice(0, 1) : cards),
  ];
}

/** The same state, but with other cards in the shoe and under the up card. */
function withOtherHiddenCards(state: TwentyOneState, rng: Rng) {
  const other = cloneData(state);
  const hole = other.dealer.holeHidden ? [other.dealer.cards[1]!] : [];
  const pool = shuffle(
    [...other.shoe.cards, ...other.shoe.discards, ...hole],
    rng,
  );
  if (other.dealer.holeHidden) other.dealer.cards[1] = pool.pop()!;
  other.shoe.cards = pool.splice(0, other.shoe.cards.length);
  other.shoe.discards = pool;
  other.rng = seedRng("another");
  return other;
}

function checkCards(state: TwentyOneState) {
  check(sorted(allCards(state)) === SHOE, "the cards are not 6 whole decks");
}

/** The chips a player has, in the stack and on the table. */
function chipsOf(player: NonNullable<TwentyOneState["seats"][number]>) {
  const onHands = player.hands.reduce((sum, hand) => sum + hand.bet, 0);
  return player.stack + onHands + (player.insurance ?? 0);
}

/** While a round is going, no chip may appear or get lost. */
function checkChips(state: TwentyOneState, stacks: (number | null)[]) {
  for (const { seat, player } of playersOf(state)) {
    const numbers = [
      player.stack,
      player.bet ?? 0,
      player.insurance ?? 0,
      ...player.hands.map((hand) => hand.bet),
    ];
    check(
      numbers.every((n) => Number.isInteger(n) && n >= 0),
      `seat ${seat} has a chip count that is not a whole number from 0 up`,
    );
    for (const hand of player.hands) {
      check(
        hand.bet === (player.bet ?? 0) * (hand.doubled ? 2 : 1),
        `seat ${seat} has a hand with a wrong bet`,
      );
    }
    if (state.phase === "finished") continue;
    // In the bet phase the chips of the first bet are still in `bet` only.
    const firstBet = state.phase === "bet" ? (player.bet ?? 0) : 0;
    check(
      chipsOf(player) + firstBet === stacks[seat],
      `seat ${seat} has ${chipsOf(player) + firstBet} chips, not ${stacks[seat]}`,
    );
  }
}

/** Check what every viewer sees. */
function checkViews(state: TwentyOneState, rng: Rng) {
  const shown = sorted(publicCards(state));
  const other = withOtherHiddenCards(state, rng);
  for (const viewer of VIEWERS) {
    const view = twentyOne.view(state, viewer);
    // Each card on the table is in the view once, and no other card is.
    check(
      sorted(cardsIn(view)) === shown,
      `view of ${viewer} does not hold just the cards on the table`,
    );
    const text = JSON.stringify(view);
    for (const key of ["shoe", "discards", "rng"]) {
      check(!text.includes(`"${key}"`), `view of ${viewer} has a ${key}`);
    }
    check(
      view.dealer.cards.length ===
        state.dealer.cards.length - (state.dealer.holeHidden ? 1 : 0),
      `view of ${viewer} has a wrong count of dealer cards`,
    );
    const isSeat = viewer !== "spectator";
    check(
      same(
        view.legalActions,
        isSeat ? twentyOne.legalActions(state, viewer) : [],
      ),
      `view of ${viewer} has wrong legal actions`,
    );
    for (const [seat, player] of view.seats.entries()) {
      for (const hand of player?.hands ?? []) {
        check(
          hand.total === totalOf(hand.cards),
          `view of ${viewer} has a wrong total at seat ${seat}`,
        );
      }
    }
    // The view must not depend on hidden cards in any way.
    check(
      same(twentyOne.view(other, viewer), view),
      `view of ${viewer} changes when hidden cards change`,
    );
  }
}

/**
 * Events go to everyone. They must name every card that was turned face up
 * in this step, once, and no other card.
 */
function checkEvents(
  events: TwentyOneEvent[],
  before: TwentyOneState,
  after: TwentyOneState,
) {
  const turned = publicCards(after);
  for (const card of publicCards(before)) {
    const at = turned.indexOf(card);
    check(at >= 0, `card ${card} left the table during a round`);
    turned.splice(at, 1);
  }
  check(
    sorted(cardsIn(events)) === sorted(turned),
    `events show ${sorted(cardsIn(events))}, but ${sorted(turned)} was turned`,
  );
  const text = JSON.stringify(events);
  for (const key of ["shoe", "discards", "rng"]) {
    check(!text.includes(`"${key}"`), `an event has a ${key}`);
  }
}

/** True if the action is one of the legal entries. */
function isAllowed(legal: TwentyOneLegal[], action: TwentyOneAction) {
  return legal.some((item) => {
    if (item.type !== action.type) return false;
    if (item.type === "bet" && action.type === "bet") {
      return (
        action.amount >= item.min &&
        action.amount <= item.max &&
        action.amount % item.step === 0
      );
    }
    return same(item, action);
  });
}

/** What the rules allow, worked out by the test on its own. */
function expectedLegal(state: TwentyOneState, seat: Seat): TwentyOneLegal[] {
  const player = state.seats[seat];
  if (!player) return [];
  if (state.phase === "bet") {
    if (player.bet !== null) return [];
    const max = Math.min(500, player.stack - (player.stack % 10));
    return [{ type: "bet", min: 10, max, step: 10 }, { type: "sitOut" }];
  }
  if (state.phase === "insurance") {
    if (player.hands.length === 0 || player.insurance !== null) return [];
    return [
      { type: "insurance", take: true },
      { type: "insurance", take: false },
    ];
  }
  if (state.phase !== "play" || state.turn?.seat !== seat) return [];
  const hand = player.hands[state.turn.hand]!;
  const legal: TwentyOneLegal[] = [{ type: "hit" }, { type: "stand" }];
  if (hand.cards.length === 2 && player.stack >= hand.bet) {
    legal.push({ type: "double" });
    const pair = points(hand.cards[0]!) === points(hand.cards[1]!);
    if (pair && player.hands.length < 4) legal.push({ type: "split" });
  }
  return legal;
}

/** Actions to try on a seat: some are legal now, most are not. */
function probes(stack: number): TwentyOneAction[] {
  const amounts = [0, 5, 10, 15, 20, 250, 500, 510, 1000];
  const whole = stack - (stack % 10);
  return [
    ...[...amounts, whole - 10, whole, whole + 10, stack].map(
      (amount): TwentyOneAction => ({ type: "bet", amount }),
    ),
    { type: "sitOut" },
    { type: "insurance", take: true },
    { type: "insurance", take: false },
    { type: "hit" },
    { type: "stand" },
    { type: "double" },
    { type: "split" },
  ];
}

/** True if the engine takes the action. It must refuse in the right way. */
function isAccepted(
  state: TwentyOneState,
  seat: Seat,
  action: TwentyOneAction,
) {
  try {
    twentyOne.apply(state, seat, action);
    return true;
  } catch (error) {
    check(error instanceof IllegalActionError, `wrong error: ${error}`);
    return false;
  }
}

/** Check who may act and what they may do. Gives back the seats to act. */
function checkTurn(state: TwentyOneState, probe: boolean): Seat[] {
  const toAct = twentyOne.seatsToAct(state);
  check(toAct.length > 0, "no seat can act, but the round is not over");

  if (state.phase === "play") {
    // The turn is at the first hand, in seat order, that still takes cards.
    const open = playersOf(state).flatMap(({ seat, player }) =>
      player.hands.flatMap((hand, index) =>
        hand.done ? [] : [{ seat, hand: index }],
      ),
    );
    check(same(state.turn, open[0]), "the turn is at the wrong hand");
    for (const hand of handsOf(state)) {
      check(
        hand.done || (totalOf(hand.cards) < 21 && !hand.doubled),
        "a hand that must stop can still take cards",
      );
    }
  } else {
    check(state.turn === null, "a turn outside the play phase");
  }

  for (const seat of SEATS) {
    const legal = twentyOne.legalActions(state, seat);
    check(
      same(legal, expectedLegal(state, seat)),
      `seat ${seat} has legal actions ${JSON.stringify(legal)}`,
    );
    check(
      toAct.includes(seat) === legal.length > 0,
      `seat ${seat} is wrong in the list of seats to act`,
    );
    if (legal.length > 0) {
      const fallback = twentyOne.defaultAction(state, seat);
      check(
        isAllowed(legal, fallback) && isAccepted(state, seat, fallback),
        `default action ${JSON.stringify(fallback)} is not legal`,
      );
    }
    if (!probe) continue;
    for (const action of probes(state.seats[seat]?.stack ?? 1000)) {
      const allowed = isAllowed(legal, action);
      check(
        isAccepted(state, seat, action) === allowed,
        `seat ${seat}: ${JSON.stringify(action)} should have legal=${allowed}`,
      );
    }
  }
  return toAct;
}

/** What a hand wins or loses, worked out by the test on its own. */
function expectedOutcome(hand: TwentyOneHand, dealer: Card[]) {
  const total = totalOf(hand.cards);
  const dealerTotal = totalOf(dealer);
  let outcome: TwentyOneOutcome;
  if (total > 21) outcome = "bust";
  else if (isBlackjack(hand))
    outcome = isNatural(dealer) ? "push" : "blackjack";
  else if (isNatural(dealer)) outcome = "lose";
  else if (dealerTotal > 21 || total > dealerTotal) outcome = "win";
  else outcome = total === dealerTotal ? "push" : "lose";
  const factor = { blackjack: 1.5, win: 1, push: 0, lose: -1, bust: -1 };
  return { outcome, net: hand.bet * factor[outcome] };
}

/** Check the end of a round: the dealer, every payout and every stack. */
function checkEnd(
  state: TwentyOneState,
  events: TwentyOneEvent[],
  stacks: (number | null)[],
) {
  const result = twentyOne.result(state);
  check(result !== null, "a finished round has no result");
  check(twentyOne.seatsToAct(state).length === 0, "a seat can still act");
  check(cardsIn(result).length === 0, "the result holds a card");
  check(
    same(events.at(-1), { type: "roundEnded", seats: result.seats }),
    "the last event is not the result",
  );

  const dealer = state.dealer.cards;
  const hands = handsOf(state);
  if (hands.length === 0) {
    check(dealer.length === 0, "the dealer got cards with no player in");
  } else {
    check(!state.dealer.holeHidden, "the hole card is still face down");
    const mustDraw = hands.some(
      (hand) => totalOf(hand.cards) <= 21 && !isBlackjack(hand),
    );
    const before = totalOf(dealer.slice(0, -1));
    if (isNatural(dealer)) {
      // The dealer peeked, so no player got to act.
      check(
        hands.every((hand) => hand.cards.length === 2),
        "a player took cards against a dealer's Blackjack",
      );
    } else if (mustDraw) {
      check(totalOf(dealer) >= 17, "the dealer stopped under 17");
      check(
        dealer.length === 2 || before < 17,
        "the dealer drew on 17 or more",
      );
    } else {
      check(dealer.length === 2, "the dealer drew with no hand left to beat");
    }
  }

  for (const seat of SEATS) {
    const player = state.seats[seat];
    const seatResult = result.seats[seat];
    if (!player) {
      check(seatResult === null && stacks[seat] === null, `seat ${seat}`);
      continue;
    }
    check(seatResult !== null && seatResult !== undefined, `seat ${seat}`);
    let net = 0;
    for (const hand of player.hands) {
      const expected = expectedOutcome(hand, dealer);
      check(
        hand.outcome === expected.outcome && hand.net === expected.net,
        `seat ${seat}: ${hand.cards} against ${dealer} gave ${hand.outcome} ` +
          `${hand.net}, not ${expected.outcome} ${expected.net}`,
      );
      net += hand.net;
    }
    if (player.insurance) {
      net += isNatural(dealer) ? player.insurance * 2 : -player.insurance;
    }
    // The events must tell the same story as the state.
    const fromEvents = events
      .filter(
        (event) =>
          (event.type === "handSettled" || event.type === "insuranceSettled") &&
          event.seat === seat,
      )
      .reduce((sum, event) => sum + ("net" in event ? event.net : 0), 0);
    check(seatResult.net === net, `seat ${seat}: net is ${seatResult.net}`);
    check(
      fromEvents === net,
      `seat ${seat}: the events add up to ${fromEvents}`,
    );

    const start = stacks[seat]!;
    const refill = start + net < 10 ? 1000 - (start + net) : 0;
    check(
      seatResult.refill === refill,
      `seat ${seat}: refill ${seatResult.refill}`,
    );
    check(
      seatResult.stack === start + net + refill &&
        player.stack === seatResult.stack,
      `seat ${seat}: stack ${seatResult.stack} after ${start} and ${net}`,
    );
    check(
      Number.isInteger(seatResult.stack) && seatResult.stack >= 10,
      `seat ${seat}: cannot bet in the next round`,
    );
  }
}

interface RoundRecord {
  seed: string;
  stacks: (number | null)[];
  actions: { seat: Seat; action: TwentyOneAction }[];
  events: TwentyOneEvent[];
  state: TwentyOneState;
  result: TwentyOneResult;
}

/** Play one round to the end and check everything on every step. */
function playRoundChecked(
  seed: string,
  stacks: (number | null)[],
  shoe: TwentyOneShoe | null,
  players: Player[],
  probe: boolean,
  rng: Rng,
): RoundRecord {
  const start = startTwentyOneRound(deepFreeze({ stacks, shoe, seed }));
  const actions: RoundRecord["actions"] = [];
  const events = [...start.events];
  let state = deepFreeze(start.state);

  // The shoe goes on from the round before, or all cards are shuffled.
  if (shoe && shoe.cards.length >= 78) {
    check(start.events.length === 0, "an event at the start of a round");
    check(same(state.shoe, shoe), "the shoe did not carry over");
  } else {
    check(
      same(start.events, [{ type: "shuffled", midRound: false }]),
      "no shuffle event for a new shoe",
    );
    check(state.shoe.cards.length === 312, "a new shoe is not full");
    check(!shoe || !same(state.shoe.cards, shoe.cards), "the shoe is not new");
  }
  checkCards(state);
  checkChips(state, stacks);
  checkViews(state, rng);

  while (twentyOne.result(state) === null) {
    check(actions.length < MAX_STEPS, "the round does not end");
    const before = state;
    const toAct = checkTurn(before, probe);
    // When several seats must act at once, any of them may be first.
    const seat = toAct[rng.int(toAct.length)]!;
    const view = deepFreeze(twentyOne.view(before, seat));
    const action = players[seat % players.length]!(view, rng);
    check(
      isAllowed(twentyOne.legalActions(before, seat), action),
      `player chose ${JSON.stringify(action)}, which is not legal`,
    );

    const step = twentyOne.apply(before, seat, action);
    // Go on from a copy that went through JSON, as a stored game would.
    state = deepFreeze(JSON.parse(JSON.stringify(step.state)));
    checkEvents(step.events, before, state);
    checkCards(state);
    checkChips(state, stacks);
    checkViews(state, rng);
    actions.push({ seat, action });
    events.push(...step.events);
  }

  checkEnd(state, events, stacks);
  return {
    seed,
    stacks,
    actions,
    events,
    state,
    result: twentyOne.result(state)!,
  };
}

interface SessionRecord {
  name: string;
  rounds: RoundRecord[];
}

/** Play many rounds at one table. Players come and go between rounds. */
function playSession(name: string, players: Player[], probe: boolean) {
  const rng = createRng(seedRng(`players-${name}`));
  const rounds: RoundRecord[] = [];
  let stacks: (number | null)[] = SEATS.map((seat) => (seat < 3 ? 1000 : null));
  let shoe: TwentyOneShoe | null = null;

  for (let i = 0; i < ROUNDS_PER_SESSION; i++) {
    const seed = `${name}-round-${i}`;
    try {
      const round = playRoundChecked(seed, stacks, shoe, players, probe, rng);
      rounds.push(round);
      // The server stores the shoe and the chips between rounds.
      shoe = JSON.parse(JSON.stringify(twentyOneShoeAfterRound(round.state)));
      stacks = round.result.seats.map((seat) => seat?.stack ?? null);
    } catch (error) {
      throw new Error(`${seed}: ${String(error)}`, { cause: error });
    }
    // A player may leave, and a new player may take an empty seat.
    stacks = stacks.map((stack) => {
      if (stack === null) return rng.int(6) === 0 ? 1000 : null;
      return rng.int(15) === 0 ? null : stack;
    });
    const empty = stacks.every((stack) => stack === null);
    if (empty) stacks = stacks.with(rng.int(5), 1000);
  }
  return { name, rounds };
}

/** Play a session again from its seeds, its seats and its actions. */
function replay(session: SessionRecord) {
  let shoe: TwentyOneShoe | null = null;
  return session.rounds.map(({ seed, stacks, actions }) => {
    let { state, events } = startTwentyOneRound({ stacks, shoe, seed });
    for (const { seat, action } of actions) {
      const step = twentyOne.apply(state, seat, action);
      state = step.state;
      events = [...events, ...step.events];
    }
    shoe = twentyOneShoeAfterRound(state);
    return { state, events };
  });
}

describe("21 simulation", () => {
  let sessions: SessionRecord[];
  let rounds: RoundRecord[];
  let events: TwentyOneEvent[];

  beforeAll(() => {
    sessions = TABLES.flatMap(({ name, sessions: count, players }) =>
      Array.from({ length: count }, (_, i) =>
        playSession(`${name}-${i}`, players, i < PROBED_SESSIONS),
      ),
    );
    rounds = sessions.flatMap((session) => session.rounds);
    events = rounds.flatMap((round) => round.events);
  }, 120_000);

  it("plays every round to a valid end, with all checks on every step", () => {
    expect(rounds).toHaveLength(SESSIONS * ROUNDS_PER_SESSION);
    for (const { state } of rounds) expect(state.phase).toBe("finished");
  });

  it("gives the same rounds again from the same seeds and actions", () => {
    for (const session of sessions) {
      const again = replay(session);
      session.rounds.forEach((round, i) => {
        expect(again[i]!.state).toEqual(round.state);
        expect(again[i]!.events).toEqual(round.events);
      });
    }
  });

  it("gives a different shoe for a different seed", () => {
    const shoes = sessions.map((session) =>
      startTwentyOneRound({
        ...session.rounds[0]!,
        shoe: null,
      }).state.shoe.cards.join(),
    );
    expect(new Set(shoes).size).toBe(SESSIONS);
  });

  it("carries the shoe on, and shuffles when the cut card comes out", () => {
    for (const session of sessions) {
      const shuffles = session.rounds.filter((round) =>
        round.events.some((event) => event.type === "shuffled"),
      );
      // 100 rounds use far more than one shoe, and far less than 100.
      expect(shuffles.length).toBeGreaterThan(1);
      expect(shuffles.length).toBeLessThan(ROUNDS_PER_SESSION / 2);
      // Each shuffle of a session gives another order.
      const orders = shuffles.map((round) =>
        startTwentyOneRound({ ...round, shoe: null }).state.shoe.cards.join(),
      );
      expect(new Set(orders).size).toBe(shuffles.length);
    }
  });

  it("covers every way a hand can end and every kind of event", () => {
    const outcomes = rounds.flatMap((round) =>
      round.state.seats.flatMap((player) =>
        (player?.hands ?? []).map((hand) => hand.outcome),
      ),
    );
    expect(new Set(outcomes)).toEqual(
      new Set(["blackjack", "win", "push", "lose", "bust"]),
    );
    const types = new Set(events.map((event) => event.type));
    expect(types).toEqual(
      new Set([
        "shuffled",
        "betPlaced",
        "satOut",
        "cardDealt",
        "insuranceChosen",
        "dealerPeeked",
        "hit",
        "stood",
        "doubled",
        "split",
        "holeCardShown",
        "dealerDrew",
        "handSettled",
        "insuranceSettled",
        "refilled",
        "roundEnded",
      ]),
    );
  });

  it("covers the rare cases", () => {
    const has = (test: (round: RoundRecord) => boolean) =>
      expect(rounds.some(test)).toBe(true);
    const seats = (round: RoundRecord) =>
      round.state.seats.flatMap((player) => (player ? [player] : []));

    // A dealer's Blackjack, seen by the peek, with and without insurance.
    has((r) => r.events.some((e) => e.type === "dealerPeeked" && e.blackjack));
    has((r) =>
      r.events.some((e) => e.type === "insuranceSettled" && e.net > 0),
    );
    has((r) =>
      r.events.some((e) => e.type === "insuranceSettled" && e.net < 0),
    );
    // A Blackjack on both sides.
    has((r) =>
      seats(r).some((p) =>
        p.hands.some((h) => h.outcome === "push" && isBlackjack(h)),
      ),
    );
    // Four hands at one seat, a double after a split, and split aces.
    has((r) => seats(r).some((p) => p.hands.length === 4));
    has((r) =>
      seats(r).some((p) => p.hands.some((h) => h.fromSplit && h.doubled)),
    );
    has((r) =>
      seats(r).some((p) =>
        p.hands.some((h) => h.fromSplit && h.cards[0]![0] === "A"),
      ),
    );
    // The dealer goes bust, and the dealer takes no card.
    has((r) => totalOf(r.state.dealer.cards) > 21);
    has(
      (r) =>
        r.state.dealer.cards.length === 2 && !isNatural(r.state.dealer.cards),
    );
    // Nobody plays, a full table, a table with one player.
    has((r) => r.state.dealer.cards.length === 0);
    has((r) => seats(r).length === 5);
    has((r) => seats(r).length === 1);
    // A player who is too poor for insurance is not asked.
    has((r) =>
      seats(r).some((p) => p.insurance === 0 && p.stack < (p.bet ?? 0) / 2),
    );
  });

  it("keeps the chips right over a whole session", () => {
    for (const session of sessions) {
      session.rounds.slice(1).forEach((round, i) => {
        const before = session.rounds[i]!.result.seats;
        round.stacks.forEach((stack, seat) => {
          // A stack is the stack of the round before, or 1000 for a new player.
          const carried = before[seat]?.stack;
          expect(stack === null || stack === carried || stack === 1000).toBe(
            true,
          );
        });
      });
    }
  });
});
