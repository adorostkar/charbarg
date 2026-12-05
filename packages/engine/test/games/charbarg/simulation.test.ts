import { beforeAll, describe, expect, it } from "vitest";
import {
  charbarg,
  charbargBot,
  cloneData,
  createRng,
  IllegalActionError,
  seedRng,
  shuffle,
  standardDeck,
  type Card,
  type CharbargAction,
  type CharbargEvent,
  type CharbargResult,
  type CharbargState,
  type CharbargView,
  type Rng,
  type Seat,
  type Viewer,
} from "../../../src/index.ts";
import { allCards } from "./support.ts";

type Player = (view: CharbargView, rng: Rng) => CharbargAction;

const randomPlayer: Player = (view, rng) =>
  view.legalActions[rng.int(view.legalActions.length)]!;

/** The same player, but it never says "per shodam". */
const quiet =
  (player: Player): Player =>
  (view, rng) => {
    const { type, card, capture } = player(view, rng);
    return { type, card, capture };
  };

interface Table {
  name: string;
  matches: number;
  players: Player[];
  /**
   * The match points of every side at the start, for a match that is
   * close to its end. Left out for a match that starts at 0.
   */
  lead?: (match: number) => number;
}

// The kinds of table. Each kind plays this many matches with 2, with 3
// and with 4 players. The "late" matches start close to 62 points, so
// that "per shodam" and level sides come up often. The quiet players
// make hands that are played to the end with 62 points on the sheet.
const TABLES: Table[] = [
  { name: "bots", matches: 30, players: [charbargBot] },
  { name: "quiet", matches: 15, players: [quiet(charbargBot)] },
  { name: "random", matches: 15, players: [randomPlayer] },
  { name: "mixed", matches: 15, players: [charbargBot, randomPlayer] },
  {
    name: "late",
    matches: 40,
    players: [
      randomPlayer,
      quiet(charbargBot),
      randomPlayer,
      quiet(randomPlayer),
    ],
    lead: (match) => 48 + (match % 6) * 2,
  },
  {
    // Every side starts with 60 to 64 points. With 62 or more they are
    // level, so the first hand must be played out.
    name: "level",
    matches: 30,
    players: [quiet(charbargBot), randomPlayer],
    lead: (match) => 60 + (match % 5),
  },
];
const SEAT_COUNTS = [2, 3, 4];
const MATCHES =
  SEAT_COUNTS.length * TABLES.reduce((sum, table) => sum + table.matches, 0);
// In the first matches of each kind, many actions that are not legal are
// tried on every step, to see that they are refused.
const PROBED_MATCHES = 2;
// Far more hands than a match can take. A hand has 48 plays.
const MAX_STEPS = 60 * 48;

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

const DECK = standardDeck();
const DECK_SET = new Set<unknown>(DECK);
const OTHER_RNG = seedRng("another");

/** Every card found anywhere inside the data. */
function cardsIn(value: unknown, found: Card[] = []): Card[] {
  if (typeof value === "string") {
    if (DECK_SET.has(value)) found.push(value as Card);
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) cardsIn(item, found);
  }
  return found;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const sorted = (cards: readonly Card[]) => [...cards].sort().join();

// The test has its own small version of the rules, so it does not just
// repeat the code under test.
const sideOf = (seat: Seat, seatCount: number) =>
  seatCount === 4 ? seat % 2 : seat;
const sideCount = (seatCount: number) => (seatCount === 4 ? 2 : seatCount);
const isFace = (card: Card) => "JQK".includes(card[0]!);
const numberOf = (card: Card) =>
  card[0] === "A" ? 1 : card[0] === "T" ? 10 : Number(card[0]);

/** In how many ways the card can capture from the table. */
function waysToCapture(card: Card, table: readonly Card[]): number {
  const rank = card[0]!;
  if (rank === "K" || rank === "Q") {
    return table.filter((other) => other[0] === rank).length;
  }
  if (rank === "J") {
    return table.some((other) => other[0] !== "K" && other[0] !== "Q") ? 1 : 0;
  }
  const target = 11 - numberOf(card);
  const ways = Array.from({ length: target + 1 }, () => 0);
  ways[0] = 1;
  for (const other of table) {
    if (isFace(other)) continue;
    for (let sum = target; sum >= numberOf(other); sum--) {
      ways[sum]! += ways[sum - numberOf(other)]!;
    }
  }
  return ways[target]!;
}

/** True if the card may take exactly these cards from the table. */
function isValidPlay(
  card: Card,
  captured: readonly Card[],
  table: readonly Card[],
) {
  if (captured.length === 0) return waysToCapture(card, table) === 0;
  const onTable = captured.every((other) => table.includes(other));
  if (!onTable || new Set(captured).size !== captured.length) return false;
  const rank = card[0]!;
  if (rank === "K" || rank === "Q") {
    return captured.length === 1 && captured[0]![0] === rank;
  }
  if (rank === "J") {
    const all = table.filter((other) => other[0] !== "K" && other[0] !== "Q");
    return sorted(captured) === sorted(all);
  }
  const sum = captured.reduce((n, other) => n + numberOf(other), 0);
  return (
    captured.every((other) => !isFace(other)) && numberOf(card) + sum === 11
  );
}

/** The points of each side for a hand, counted the way a player would. */
function countPoints(piles: readonly Card[][], surs: readonly number[]) {
  const clubs = piles.map((pile) => pile.filter((c) => c[1] === "C").length);
  let clubsWinner: number;
  if (piles.length === 2) {
    clubsWinner = clubs[0]! >= 7 ? 0 : 1;
  } else {
    const [a, b, c] = clubs as [number, number, number];
    if (a === b) clubsWinner = 2;
    else if (a === c) clubsWinner = 1;
    else if (b === c) clubsWinner = 0;
    else clubsWinner = clubs.indexOf(Math.max(a, b, c));
  }
  return piles.map((pile, side) => {
    let total = side === clubsWinner ? 7 : 0;
    for (const card of pile) {
      if (card === "TD") total += 3;
      if (card === "2C") total += 2;
      if (card[0] === "A" || card[0] === "J") total += 1;
    }
    return { clubs: clubs[side]!, total: total + 5 * surs[side]! };
  });
}

/** The points a side has for sure before a hand is over. */
function countSoFar(pile: readonly Card[], surs: number) {
  const clubs = pile.filter((card) => card[1] === "C").length;
  let total = clubs >= 7 ? 7 : 0;
  for (const card of pile) {
    if (card === "TD") total += 3;
    if (card === "2C") total += 2;
    if (card[0] === "A" || card[0] === "J") total += 1;
  }
  return { clubs, total: total + 5 * surs };
}

/** True if the play ends the hand: it is the last card, and no stock is left. */
const isLastCard = (state: CharbargState) =>
  state.stock.length === 0 && state.hands.flat().length === 1;

/**
 * The score sheet of someone who only watches the events. It must always
 * agree with the state. The names in `seen` say which rare cases came up.
 */
interface Sheet {
  table: Card[];
  piles: Card[][];
  surs: number[];
  score: number[];
  lastCapturer: Seat | null;
  /** True if nobody may say "per shodam" in this hand. */
  mustPlayOut: boolean;
  /** The seat that just stopped the hand, until the hand is counted. */
  stoppedBy: Seat | null;
  seen: Set<string>;
}

/**
 * True if the seat in turn may say "per shodam" with this play, worked
 * out from the sheet.
 */
function mayStop(
  sheet: Sheet,
  state: CharbargState,
  card: Card,
  captured: readonly Card[],
) {
  if (sheet.mustPlayOut || isLastCard(state)) return false;
  const side = sideOf(state.turn!, state.hands.length);
  let pile = sheet.piles[side]!;
  let surs = sheet.surs[side]!;
  if (captured.length > 0) {
    pile = [...pile, card, ...captured];
    const isSur =
      captured.length === sheet.table.length &&
      card[0] !== "J" &&
      state.stock.length > 0 &&
      sheet.score[side]! < 50 &&
      sheet.surs.every((n, other) => other === side || n === 0);
    if (isSur) surs += 1;
  }
  return sheet.score[side]! + countSoFar(pile, surs).total >= 62;
}

function followEvents(
  sheet: Sheet,
  events: CharbargEvent[],
  before: CharbargState | null,
  seatCount: number,
) {
  const sides = sideCount(seatCount);
  for (const event of events) {
    if (event.type === "handStarted") {
      sheet.table = [...event.table];
      sheet.piles = Array.from({ length: sides }, () => []);
      sheet.surs = Array.from({ length: sides }, () => 0);
      sheet.lastCapturer = null;
      // The match goes on with 62 points or more: the best are level.
      sheet.mustPlayOut = Math.max(...sheet.score) >= 62;
      if (sheet.mustPlayOut) sheet.seen.add("a hand that must be played out");
    } else if (event.type === "cardPlayed") {
      check(before !== null, "a card was played before the match began");
      const { seat, card, captured } = event;
      const side = sideOf(seat, seatCount);
      check(
        isValidPlay(card, captured, sheet.table),
        `${card} may not take ${captured} from ${sheet.table}`,
      );
      let sur = "none";
      if (captured.length === 0) {
        sheet.table.push(card);
      } else {
        sheet.table = sheet.table.filter((other) => !captured.includes(other));
        sheet.piles[side]!.push(card, ...captured);
        sheet.lastCapturer = seat;
        if (sheet.table.length === 0) {
          // A clear table is a sur, but for three cases.
          if (card[0] === "J") sheet.seen.add("clear with a jack");
          else if (before.stock.length === 0)
            sheet.seen.add("clear in the last round");
          else if (sheet.score[side]! >= 50)
            sheet.seen.add("clear with 50 points");
          else {
            const other = sheet.surs.findIndex((n, s) => s !== side && n > 0);
            if (other >= 0) sheet.surs[other]! -= 1;
            else sheet.surs[side]! += 1;
            sur = other >= 0 ? "cancelled" : "scored";
            sheet.seen.add(`sur ${sur}`);
          }
        }
      }
      check(event.sur === sur, `the play was sur=${event.sur}, not ${sur}`);
      check(same(event.surs, sheet.surs), "the event has wrong surs");
      check(
        sheet.surs.filter((n) => n > 0).length <= 1,
        "two sides have surs at the same time",
      );
    } else if (event.type === "perShodam") {
      check(before !== null, "per shodam before the match began");
      const side = sideOf(event.seat, seatCount);
      check(event.seat === before.turn, "the wrong seat said per shodam");
      check(!sheet.mustPlayOut, "per shodam in a hand that must be played out");
      check(!isLastCard(before), "per shodam with the last card of a hand");
      const points = sheet.piles.map((pile, index) =>
        countSoFar(pile, sheet.surs[index]!),
      );
      const score = sheet.score.map((n, index) => n + points[index]!.total);
      points.forEach((counted, index) => {
        const given = event.points[index]!;
        check(
          given.total === counted.total && given.clubs === counted.clubs,
          `side ${index} has ${given.total} points so far, not ${counted.total}`,
        );
      });
      check(same(event.score, score), "per shodam with a wrong score");
      check(score[side]! >= 62, `per shodam with ${score[side]} points`);
      const best = Math.max(...score);
      const leaders = score.flatMap((n, index) => (n === best ? [index] : []));
      const winner = leaders.length === 1 ? leaders[0]! : null;
      check(event.winner === winner, `per shodam: winner ${event.winner}`);
      if (winner === null) {
        // Nothing is counted, and the hand goes on to its last card.
        sheet.mustPlayOut = true;
        sheet.seen.add("per shodam with level sides");
      } else {
        sheet.stoppedBy = event.seat;
        sheet.seen.add(
          winner === side
            ? "per shodam won by the side that said it"
            : "per shodam won by another side",
        );
      }
    } else if (event.type === "tableTaken") {
      check(before !== null, "the table was taken before the match began");
      check(sheet.table.length > 0, "an empty table was taken");
      check(
        event.seat === (sheet.lastCapturer ?? before.dealer),
        `seat ${event.seat} took the table`,
      );
      check(same(event.cards, sheet.table), "the wrong table cards were taken");
      sheet.piles[sideOf(event.seat, seatCount)]!.push(...sheet.table);
      sheet.table = [];
      sheet.seen.add("table taken");
    } else if (event.type === "handEnded" && sheet.stoppedBy !== null) {
      // A hand that was stopped: the points so far, and no more.
      check(event.stoppedBy === sheet.stoppedBy, "a wrong seat stopped it");
      sheet.piles.forEach((pile, index) => {
        const counted = countSoFar(pile, sheet.surs[index]!);
        const given = event.points[index]!;
        check(
          given.total === counted.total && given.clubs === counted.clubs,
          `side ${index} got ${given.total} points, not ${counted.total}`,
        );
        sheet.score[index]! += counted.total;
      });
      check(same(event.score, sheet.score), "the event has a wrong score");
      sheet.stoppedBy = null;
    } else if (event.type === "handEnded") {
      check(!("stoppedBy" in event), "a full hand says it was stopped");
      check(sheet.table.length === 0, "a hand ended with cards on the table");
      check(
        sorted(sheet.piles.flat()) === sorted(DECK),
        "the piles are not a deck",
      );
      const points = countPoints(sheet.piles, sheet.surs);
      points.forEach((side, index) => {
        const given = event.points[index]!;
        check(
          given.total === side.total && given.clubs === side.clubs,
          `side ${index} got ${given.total} points, not ${side.total}`,
        );
        check(given.surs === sheet.surs[index], `side ${index} has wrong surs`);
        sheet.score[index]! += side.total;
      });
      const total = points.reduce((sum, side) => sum + side.total, 0);
      const surs = sheet.surs.reduce((sum, n) => sum + n, 0);
      check(total === 20 + 5 * surs, `a hand gave ${total} points`);
      check(same(event.score, sheet.score), "the event has a wrong score");
      const clubs = points.map((side) => side.clubs);
      const most = clubs.filter((n) => n === Math.max(...clubs)).length;
      if (most > 1) sheet.seen.add("level for the most clubs");
      const best = Math.max(...sheet.score);
      const leaders = sheet.score.filter((n) => n === best).length;
      if (sheet.score.filter((n) => n >= 62).length > 1) {
        sheet.seen.add("two sides with 62 or more");
      }
      if (best >= 62 && leaders > 1) sheet.seen.add("level at 62 or more");
    } else if (event.type === "matchEnded") {
      const best = Math.max(...sheet.score);
      check(best >= 62, "the match ended under 62 points");
      check(
        sheet.score.filter((n) => n === best).length === 1 &&
          sheet.score[event.winner] === best,
        "the winner does not have the most points",
      );
      check(same(event.score, sheet.score), "the match ended on a wrong score");
    }
  }
}

/** Cards that no one but their owner has seen: the stock and other hands. */
function hiddenCards(state: CharbargState, viewer: Viewer): Card[] {
  return [
    ...state.stock,
    ...state.hands.flatMap((hand, seat) => (seat === viewer ? [] : hand)),
  ];
}

/**
 * The same state, but with the hidden cards dealt in another way. The
 * piles stay as they are: everyone saw each card when it was won, and
 * the points in a pile decide who may say "per shodam".
 */
function withOtherHiddenCards(state: CharbargState, viewer: Viewer, rng: Rng) {
  const other = cloneData(state);
  const pool = shuffle(hiddenCards(state, viewer), rng);
  other.rng = OTHER_RNG;
  other.stock = pool.splice(0, other.stock.length);
  other.hands = other.hands.map((hand, seat) =>
    seat === viewer ? hand : pool.splice(0, hand.length),
  );
  return other;
}

/** The shuffled deck of a new hand, as it lies after the deal. */
function dealOf(state: CharbargState): string {
  return [...state.hands.flat(), ...state.table, ...state.stock].join();
}

function checkCards(state: CharbargState) {
  const cards = allCards(state);
  check(cards.length === 52, `${cards.length} cards in the game`);
  check(sorted(cards) === sorted(DECK), "the cards are not one whole deck");
  const sizes = state.hands.map((hand) => hand.length);
  check(
    Math.max(...sizes) - Math.min(...sizes) <= 1 && Math.max(...sizes) <= 4,
    `the hands have ${sizes} cards`,
  );
  check(
    state.stock.length % (4 * state.hands.length) === 0,
    `${state.stock.length} cards in the stock`,
  );
}

/** A new hand: the right deal, an allowed table, and a clean sheet. */
function checkNewHand(state: CharbargState, dealer: Seat | null) {
  const seatCount = state.hands.length;
  check(
    state.hands.every((hand) => hand.length === 4),
    "a new hand without 4 cards for each seat",
  );
  check(state.table.length === 4, "a new hand without 4 table cards");
  check(state.stock.length === 48 - 4 * seatCount, "a wrong stock");
  const count = (rank: string) =>
    state.table.filter((card) => card[0] === rank).length;
  check(count("J") === 0, "a jack on the first table");
  check(count("Q") <= 2 && count("K") <= 2, "3 queens or kings on the table");
  check(state.captured.flat().length === 0, "a pile is not empty");
  check(
    state.surs.every((n) => n === 0),
    "a sur from the hand before",
  );
  check(state.lastCapturer === null, "a capture from the hand before");
  if (dealer !== null) {
    check(state.dealer === (dealer + 1) % seatCount, "the wrong seat deals");
  }
  check(state.turn === (state.dealer + 1) % seatCount, "the wrong seat starts");
}

/** The score sheet: one line per finished hand, and no cards at all. */
function checkHistory(state: CharbargState) {
  const finished = state.handNumber - (state.phase === "finished" ? 0 : 1);
  check(state.history.length === finished, "a hand is missing in the history");
  check(cardsIn(state.history).length === 0, "the history holds cards");
  const score = state.score.map(() => 0);
  for (const hand of state.history) {
    hand.points.forEach((side, index) => (score[index]! += side.total));
    check(same(hand.score, score), "a history line has a wrong score");
  }
  check(same(score, state.score), "the history does not add up to the score");
}

/**
 * Check what every viewer sees. `probeViewer` gets one more check: its view
 * must stay the same when the hidden cards are dealt in another way.
 */
function checkViews(state: CharbargState, probeViewer: Viewer, rng: Rng) {
  const viewers: Viewer[] = [...state.hands.keys(), "spectator"];
  for (const viewer of viewers) {
    const view = charbarg.view(state, viewer);
    const isSeat = viewer !== "spectator";
    const own = isSeat ? state.hands[viewer]! : [];
    // The view may hold the viewer's own cards and the table cards only.
    const allowed = new Set([...own, ...state.table]);
    for (const card of cardsIn(view)) {
      check(allowed.has(card), `view of ${viewer} shows hidden card ${card}`);
    }
    const expected = {
      mustPlayOut: state.mustPlayOut ? true : undefined,
      hand: own,
      table: state.table,
      cardCounts: state.hands.map((hand) => hand.length),
      stockCount: state.stock.length,
      capturedCounts: state.captured.map((pile) => pile.length),
      surs: state.surs,
      score: state.score,
      history: state.history,
      turn: state.turn,
      dealer: state.dealer,
      legalActions: isSeat ? charbarg.legalActions(state, viewer) : [],
      result: charbarg.result(state),
    };
    for (const [key, value] of Object.entries(expected)) {
      check(
        same(view[key as keyof CharbargView], value),
        `view of ${viewer} has a wrong ${key}`,
      );
    }
    if (viewer !== probeViewer) continue;
    // The view must not depend on hidden cards in any way.
    const other = withOtherHiddenCards(state, viewer, rng);
    check(
      same(charbarg.view(other, viewer), view),
      `view of ${viewer} changes when hidden cards change`,
    );
  }
}

/** Events go to everyone, so they may hold public cards only. */
function checkEvents(
  events: CharbargEvent[],
  before: CharbargState,
  action: CharbargAction,
  after: CharbargState,
) {
  const visible = new Set([...before.table, ...after.table, action.card]);
  for (const card of cardsIn(events)) {
    check(visible.has(card), `an event shows hidden card ${card}`);
  }
}

/** True if the engine takes the action. It must refuse in the right way. */
function isAccepted(state: CharbargState, seat: Seat, action: unknown) {
  try {
    charbarg.apply(state, seat, action as CharbargAction);
    return true;
  } catch (error) {
    check(error instanceof IllegalActionError, `wrong error: ${error}`);
    return false;
  }
}

/**
 * Check who may act and what they may do. With `probe`, also try a lot of
 * plays that may or may not be legal, for every seat.
 */
function checkTurn(state: CharbargState, sheet: Sheet, probe: boolean) {
  const toAct = charbarg.seatsToAct(state);
  check(toAct.length === 1 && toAct[0] === state.turn, "wrong seats to act");
  const turn = toAct[0]!;
  const { table } = state;

  for (const [seat, hand] of state.hands.entries()) {
    const all = charbarg.legalActions(state, seat);
    // The plain plays come first, then the plays with "per shodam".
    const legal = all.filter((action) => !action.perShodam);
    if (seat !== turn) {
      check(all.length === 0, `seat ${seat} may act out of turn`);
    } else {
      const stops = legal
        .filter(({ card, capture }) => mayStop(sheet, state, card, capture))
        .map((action) => ({ ...action, perShodam: true }));
      check(
        same(all, [...legal, ...stops]),
        `the plays with per shodam are ${JSON.stringify(all.slice(legal.length))}`,
      );
      // Every card of the hand is there with each capture it can make,
      // or once with no capture if it can make none.
      for (const card of hand) {
        const count = legal.filter((action) => action.card === card).length;
        check(
          count === Math.max(1, waysToCapture(card, table)),
          `${card} has ${count} legal plays on ${table}`,
        );
      }
      const keys = legal.map((a) => `${a.card}:${sorted(a.capture)}`);
      check(new Set(keys).size === legal.length, "a legal play is there twice");
      for (const { card, capture } of legal) {
        check(
          hand.includes(card) && isValidPlay(card, capture, table),
          `${card} taking ${capture} is in the legal plays`,
        );
      }
      const fallback = charbarg.defaultAction(state, seat);
      check(
        legal.some((action) => same(action, fallback)),
        `default action ${JSON.stringify(fallback)} is not legal`,
      );
    }
    if (!probe) continue;
    const captures: unknown[] = [
      [],
      table,
      table.filter((card) => card[0] !== "K" && card[0] !== "Q"),
      ...table.map((card) => [card]),
      ...table.slice(1).map((card, i) => [table[i], card]),
      table[0],
      undefined,
    ];
    for (const card of seat === turn ? DECK : hand) {
      // A card of another hand is tried with two captures only.
      const tries = hand.includes(card) ? captures : captures.slice(0, 2);
      for (const capture of tries) {
        const isLegal =
          seat === turn &&
          hand.includes(card) &&
          Array.isArray(capture) &&
          isValidPlay(card, capture, table);
        check(
          isAccepted(state, seat, { type: "play", card, capture }) === isLegal,
          `seat ${seat}: ${card} taking ${JSON.stringify(capture)} should have legal=${isLegal}`,
        );
      }
    }
    // The cards of a capture may come in any order. "Per shodam" is
    // taken with a play only where the seat may say it.
    for (const { card, capture } of legal) {
      const play = { type: "play", card, capture: [...capture].reverse() };
      check(
        isAccepted(state, seat, play),
        `${card} taking ${play.capture} was refused`,
      );
      const stop = mayStop(sheet, state, card, capture);
      check(
        isAccepted(state, seat, { ...play, perShodam: true }) === stop,
        `${card} taking ${capture} with per shodam should have legal=${stop}`,
      );
      check(
        !isAccepted(state, seat, { ...play, perShodam: "yes" }),
        `${card} was taken with a per shodam that is not true`,
      );
    }
  }
  return turn;
}

/**
 * The same state, but as if a hand was played before it: every side
 * already has `lead` match points. The line of that hand holds only the
 * total.
 */
function withLead(state: CharbargState, lead: number): CharbargState {
  const seatCount = state.hands.length;
  const score = state.score.map(() => lead);
  const points = score.map((total) => ({
    clubs: 0,
    clubsPoints: 0,
    aces: 0,
    jacks: 0,
    tenOfDiamonds: 0,
    twoOfClubs: 0,
    surs: 0,
    surPoints: 0,
    total,
  }));
  const dealer = (state.dealer + seatCount - 1) % seatCount;
  return {
    ...state,
    handNumber: 2,
    // Sides that are level at 62 or more play the hand to its last card.
    mustPlayOut: lead >= 62,
    score,
    history: [{ handNumber: 1, dealer, points, score }],
  };
}

/** The first state of a match, and what happened on the way to it. */
function startOf(seed: string, seatCount: number, lead: number | null) {
  const start = charbarg.create({ seatCount, options: {}, seed });
  if (lead === null) return start;
  return { state: withLead(start.state, lead), events: start.events };
}

interface MatchRecord {
  seed: string;
  seatCount: number;
  /** The match points of every side at the start, or `null` for 0. */
  lead: number | null;
  actions: { seat: Seat; action: CharbargAction }[];
  events: CharbargEvent[];
  state: CharbargState;
  result: CharbargResult;
  seen: Set<string>;
}

/** Play one match to the end and check everything on every step. */
function playChecked(
  seed: string,
  seatCount: number,
  players: Player[],
  probe: boolean,
  lead: number | null,
): MatchRecord {
  const rng = createRng(seedRng(`players-${seed}`));
  const start = startOf(seed, seatCount, lead);
  const actions: MatchRecord["actions"] = [];
  const events = [...start.events];
  let state = deepFreeze(start.state);
  const sheet: Sheet = {
    table: [],
    piles: [],
    surs: [],
    score: [...state.score],
    lastCapturer: null,
    mustPlayOut: false,
    stoppedBy: null,
    seen: new Set(),
  };
  const viewers: Viewer[] = [...state.hands.keys(), "spectator"];

  try {
    // At the start, the events show the 4 table cards and nothing more.
    check(
      sorted(cardsIn(start.events)) === sorted(state.table),
      "the first events do not show just the table cards",
    );
    followEvents(sheet, start.events, null, seatCount);
    checkCards(state);
    checkNewHand(state, null);
    checkHistory(state);
    checkViews(state, "spectator", rng);
    // Every hand of a match must get its own shuffle.
    const deals = new Set([dealOf(state)]);

    while (charbarg.result(state) === null) {
      check(actions.length < MAX_STEPS, "the match does not end");
      const before = state;
      const seat = checkTurn(before, sheet, probe);
      const view = deepFreeze(charbarg.view(before, seat));
      const action = players[seat % players.length]!(view, rng);
      check(
        charbarg
          .legalActions(before, seat)
          .some((legal) => same(legal, action)),
        `player chose ${JSON.stringify(action)}, which is not legal`,
      );

      const step = charbarg.apply(before, seat, action);
      // Go on from a copy that went through JSON, as a stored game would.
      const after: CharbargState = deepFreeze(
        JSON.parse(JSON.stringify(step.state)),
      );
      checkEvents(step.events, before, action, after);
      followEvents(sheet, step.events, before, seatCount);
      checkCards(after);
      checkHistory(after);
      checkViews(after, viewers[actions.length % viewers.length]!, rng);

      // The sheet made from the events alone must agree with the state.
      check(same(sheet.table, after.table), "the events give another table");
      check(same(sheet.surs, after.surs), "the events give other surs");
      check(same(sheet.score, after.score), "the events give another score");
      check(
        same(sheet.piles.map(sorted), after.captured.map(sorted)),
        "the events give other piles",
      );
      check(sheet.lastCapturer === after.lastCapturer, "another last capturer");
      check(
        sheet.mustPlayOut === (after.mustPlayOut === true),
        "the events and the state do not agree on per shodam",
      );
      check(sheet.stoppedBy === null, "a stopped hand was not counted");

      const handsWereEmpty =
        before.hands.flat().length === 1 && after.phase === "play";
      if (action.perShodam && after.phase === "play") {
        // The best sides are level: the hand goes on like after any play.
        check(after.mustPlayOut === true, "per shodam may be said again");
        check(same(after.score, before.score), "level sides got points");
      }
      if (action.perShodam && after.phase === "finished") {
        // The hand stops with its cards where they are.
        check(
          after.history.at(-1)?.stoppedBy === seat,
          "the last hand does not say who stopped it",
        );
        check(after.handNumber === before.handNumber, "a new hand was dealt");
        check(same(after.stock, before.stock), "the stock changed");
        check(
          after.hands.flat().length === before.hands.flat().length - 1,
          "the hands changed",
        );
      } else if (after.handNumber > before.handNumber) {
        check(
          handsWereEmpty && before.stock.length === 0,
          "a hand ended early",
        );
        checkNewHand(after, before.dealer);
        check(
          !deals.has(dealOf(after)),
          "a hand got the deal of an earlier hand",
        );
        deals.add(dealOf(after));
      } else if (handsWereEmpty) {
        // A new round of the same hand: 4 cards each, from the stock.
        check(
          after.hands.every((hand) => hand.length === 4) &&
            after.stock.length === before.stock.length - 4 * seatCount,
          "a wrong deal for a new round",
        );
        check(
          after.turn === (after.dealer + 1) % seatCount,
          "a wrong first seat",
        );
      } else if (after.phase === "play") {
        check(after.turn === (seat + 1) % seatCount, "the turn went wrong");
        check(same(after.stock, before.stock), "the stock changed");
      }

      actions.push({ seat, action });
      events.push(...step.events);
      state = after;
    }

    const result = charbarg.result(state)!;
    const best = Math.max(...result.score);
    check(best >= 62 && result.score[result.winner] === best, "a wrong winner");
    check(
      result.score.filter((points) => points === best).length === 1,
      "two sides have the most points",
    );
    check(
      same(
        result.winnerSeats,
        [...state.hands.keys()].filter(
          (s) => sideOf(s, seatCount) === result.winner,
        ),
      ),
      "the wrong seats won",
    );
    check(
      same(events.at(-1), {
        type: "matchEnded",
        winner: result.winner,
        score: result.score,
      }),
      "the last event is not the end of the match",
    );
    check(
      result.stoppedBy === state.history.at(-1)?.stoppedBy,
      "the result and the last hand do not agree on per shodam",
    );
    check(charbarg.seatsToAct(state).length === 0, "a seat can still act");
    for (const seat of state.hands.keys()) {
      check(charbarg.legalActions(state, seat).length === 0, "a legal action");
    }
    return {
      seed,
      seatCount,
      lead,
      actions,
      events,
      state,
      result,
      seen: sheet.seen,
    };
  } catch (error) {
    throw new Error(`seed ${seed}, step ${actions.length}: ${String(error)}`, {
      cause: error,
    });
  }
}

/** Play a match again from its seed and its list of actions. */
function replay({ seed, seatCount, lead, actions }: MatchRecord) {
  let { state, events } = startOf(seed, seatCount, lead);
  for (const { seat, action } of actions) {
    const step = charbarg.apply(state, seat, action);
    state = step.state;
    events = [...events, ...step.events];
  }
  return { state, events };
}

describe("Charbarg simulation", () => {
  let matches: MatchRecord[];

  beforeAll(() => {
    matches = SEAT_COUNTS.flatMap((seatCount) =>
      TABLES.flatMap(({ name, matches: count, players, lead }) =>
        Array.from({ length: count }, (_, i) =>
          playChecked(
            `${name}-${seatCount}-${i}`,
            seatCount,
            players,
            i < PROBED_MATCHES,
            lead ? lead(i) : null,
          ),
        ),
      ),
    );
  }, 120_000);

  it("plays every match to a valid end, with all checks on every step", () => {
    expect(matches).toHaveLength(MATCHES);
    for (const { result, state, events, lead } of matches) {
      expect(state.phase).toBe("finished");
      expect(Math.max(...result.score)).toBeGreaterThanOrEqual(62);
      const ended = events.filter((event) => event.type === "handEnded");
      // A match with a lead has one line with no event: the hand before.
      const played = state.history.slice(lead === null ? 0 : 1);
      expect(ended).toEqual(
        played.map((hand) => ({ type: "handEnded", ...hand })),
      );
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
    const deals = matches.map((match) =>
      dealOf(replay({ ...match, actions: [] }).state),
    );
    expect(new Set(deals).size).toBe(MATCHES);
  });

  it("lets every seat deal first and every side win", () => {
    for (const seatCount of SEAT_COUNTS) {
      const played = matches.filter((match) => match.seatCount === seatCount);
      const dealers = played.map(
        (match) => replay({ ...match, actions: [] }).state.dealer,
      );
      expect(new Set(dealers).size).toBe(seatCount);
      const winners = played.map((match) => match.result.winner);
      expect(new Set(winners).size).toBe(sideCount(seatCount));
    }
  });

  it("lets the bots stop a match with per shodam, and the quiet ones not", () => {
    const stopped = (name: string) =>
      matches.filter(
        (match) =>
          match.seed.startsWith(`${name}-`) &&
          match.result.stoppedBy !== undefined,
      ).length;
    expect(stopped("bots")).toBeGreaterThan(30);
    expect(stopped("quiet")).toBe(0);
  });

  it("covers the rare cases of the rules", () => {
    const seen = new Set(matches.flatMap((match) => [...match.seen]));
    expect([...seen].sort()).toEqual(
      [
        "sur scored",
        "sur cancelled",
        "clear with a jack",
        "clear in the last round",
        "clear with 50 points",
        "table taken",
        "level for the most clubs",
        "two sides with 62 or more",
        "level at 62 or more",
        "a hand that must be played out",
        "per shodam won by the side that said it",
        "per shodam won by another side",
        "per shodam with level sides",
      ].sort(),
    );
  });
});
