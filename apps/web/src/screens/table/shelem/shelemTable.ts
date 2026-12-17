import {
  SHELEM_SEATS,
  SHELEM_TRICK_POINTS,
  SHELEM_WIDOW_SIZE,
  shelemPointsIn,
  teamOf,
  type Card,
  type Seat,
  type ShelemBid,
  type ShelemEvent,
  type ShelemHandSummary,
  type ShelemView,
  type Suit,
  type Team,
  type TrickPlay,
} from "@charbarg/engine";
import {
  SHELEM_ALL_PASSED,
  TRUMP_SCENE,
  type GameMessage,
} from "@charbarg/protocol";
import { weFirst } from "../common.ts";
import { dealHoldMs, dealingOf, type Dealing } from "../deal.ts";
import { HAND_RESULT_MS, TRICK_HOLD_MS } from "../hokmTable.ts";

/**
 * The `game` message of the table socket, with the Shelem types in place
 * of `unknown`. This is what drives the Shelem table.
 */
export type ShelemGameMessage = Omit<GameMessage, "view" | "events"> & {
  view: ShelemView;
  events: ShelemEvent[];
};

/**
 * The seat the cloth is drawn from. A person who watches sees it from
 * `from`: seat 0, or the seat where a bot plays for them.
 */
export function viewerSeat(view: ShelemView, from: Seat = 0): Seat {
  return view.viewer === "spectator" ? from : view.viewer;
}

/** "We" is the team of the viewer. */
export function ourTeam(view: ShelemView, from: Seat = 0): Team {
  return teamOf(viewerSeat(view, from));
}

/** A call in the bidding: a bid or a pass. */
export type Call = ShelemBid | "pass";

/** The highest bid so far and the seat that made it. `null` before the first bid. */
export function highestCall(
  view: ShelemView,
): { seat: Seat; bid: ShelemBid } | null {
  const call = view.bidding.findLast((one) => one.bid !== "pass");
  return call ? { seat: call.seat, bid: call.bid as ShelemBid } : null;
}

/** One row of the bidding pad: a seat with all its calls so far. */
export interface CallRow {
  seat: Seat;
  calls: { call: Call; highest: boolean }[];
  /** The seat passed: it is out of the bidding. */
  out: boolean;
  /** The seat must call now. */
  turn: boolean;
}

/**
 * The bidding as the pad shows it: one row for each seat, in the order
 * they call. The seat after the dealer calls first.
 */
export function callRows(view: ShelemView): CallRow[] {
  const highest = view.bidding.findLastIndex((one) => one.bid !== "pass");
  return Array.from({ length: SHELEM_SEATS }, (_, index) => {
    const seat = (view.dealer + 1 + index) % SHELEM_SEATS;
    const calls = view.bidding.flatMap((one, at) =>
      one.seat === seat ? [{ call: one.bid, highest: at === highest }] : [],
    );
    return {
      seat,
      calls,
      out: calls.some((one) => one.call === "pass"),
      turn: view.phase === "bidding" && view.turn === seat,
    };
  });
}

/** What the viewer may call now, from the legal actions of the view. */
export interface BidChoices {
  /** The bids in points, lowest first. */
  numbers: number[];
  pass: boolean;
  shelem: boolean;
  blindShelem: boolean;
}

export function bidChoices(view: ShelemView): BidChoices {
  const choices: BidChoices = {
    numbers: [],
    pass: false,
    shelem: false,
    blindShelem: false,
  };
  for (const legal of view.legalActions) {
    if (legal.type === "pass") choices.pass = true;
    else if (legal.type !== "bid") continue;
    else if (legal.bid === "shelem") choices.shelem = true;
    else if (legal.bid === "blindShelem") choices.blindShelem = true;
    else choices.numbers.push(legal.bid);
  }
  choices.numbers.sort((a, b) => a - b);
  return choices;
}

/**
 * The cards the viewer must put down now: how many, and from which cards.
 * `null` when the viewer has nothing to put down.
 */
export function discardChoice(
  view: ShelemView,
): { count: number; from: Card[] } | null {
  for (const legal of view.legalActions) {
    if (legal.type === "discard") return legal;
  }
  return null;
}

/**
 * The cards in my hand that came from the 4 cards. While the declarer
 * puts cards down, they are the last cards of the hand.
 */
export function widowCards(view: ShelemView): Card[] {
  const mine = view.viewer !== "spectator" && view.viewer === view.declarer;
  return mine && view.phase === "discard"
    ? view.hand.slice(-SHELEM_WIDOW_SIZE)
    : [];
}

/** The cards the viewer may play now, from the legal actions of the view. */
export function playableCards(view: ShelemView): Card[] {
  return view.legalActions.flatMap((action) =>
    action.type === "playCard" ? [action.card] : [],
  );
}

/** What some cards are worth: ace 10, ten 10, five 5. */
export function cardPoints(cards: readonly Card[]): number {
  return shelemPointsIn(cards);
}

/** What the trick on the table is worth so far: its cards and 5 for the trick. */
export function trickWorth(plays: readonly TrickPlay[]): number {
  return SHELEM_TRICK_POINTS + shelemPointsIn(plays.map((play) => play.card));
}

/**
 * How many times a failed bid was counted: 1, 2 (double) or 3 (triple).
 * The server decides it. Here it is read from the points of the hand.
 */
export function penaltyTimes(hand: ShelemHandSummary): 1 | 2 | 3 {
  if (hand.success || typeof hand.bid !== "number") return 1;
  const times = Math.round(-hand.points[teamOf(hand.declarer)] / hand.bid);
  return times === 2 || times === 3 ? times : 1;
}

/**
 * One picture of the table. Most of the time it is the view of the last
 * message. Three moments get pictures of their own, held for a while:
 * - When a trick ends, the full trick, with the winning card marked.
 * - When a hand ends, the result of the hand, before the next hand.
 * - When nobody bids, the passes, and then the words that say the cards
 *   are dealt again. The server holds the turn timer for as long: both
 *   read the times from `SHELEM_ALL_PASSED`.
 */
export interface ShelemFrame {
  view: ShelemView;
  /** The winner of the trick that is held on the table. `null` if none is. */
  wonBy: Seat | null;
  /** The last card on the table was just played: it slides in. */
  fresh: boolean;
  /** The hand that just ended. The result layer shows it. */
  handEnded: ShelemHandSummary | null;
  /**
   * Nobody bid, and the cards are dealt again. First the pad shows the
   * passes (`calls`), then the cloth says what happens (`note`), with
   * the new cards already in the hand. `null` at any other time.
   */
  allPassed: "calls" | "note" | null;
  /**
   * The first card of the hand was just played, and its suit is the
   * trump: the step of the scene that shows it, and the seat that led.
   * Left out at any other time.
   */
  trumpScene?: { seat: Seat; suit: Suit; stage: "shown" | "move" };
  /**
   * Cards are dealt: the packets go out from the dealer. Left out at
   * any other time.
   */
  dealing?: Dealing;
  /**
   * How long this picture stays before the next one may show, in
   * milliseconds. 0 for the picture of the game as it is now.
   */
  holdMs: number;
  /** The person may act on this picture. A held picture is not live. */
  live: boolean;
  /**
   * Set by the frame player when this picture comes on show as news.
   * The sounds of the picture play once for it: see `HeldFrame`.
   */
  news?: number;
}

/**
 * How long the first card of a hand lies on the table before the scene
 * of the trump covers it, in milliseconds. It is taken from the time
 * the suit stands in the middle, so the whole scene is as long as the
 * server waits.
 */
export const TRUMP_CARD_MS = 500;

/** A view that nobody can act on. */
function still(view: ShelemView): ShelemView {
  return { ...view, turn: null, legalActions: [] };
}

/** The view before a trick ended, with the cards of this step laid on it. */
function withTrickHeld(
  before: ShelemView,
  played: readonly TrickPlay[],
  won: Extract<ShelemEvent, { type: "trickWon" }>,
  trump: ShelemView["trump"],
): ShelemView {
  const mine = viewerSeat(before);
  const gone = new Set(
    before.viewer === "spectator"
      ? []
      : played.filter((play) => play.seat === mine).map((play) => play.card),
  );
  const cardCounts = [...before.cardCounts];
  for (const play of played) {
    cardCounts[play.seat] = (cardCounts[play.seat] ?? 1) - 1;
  }
  return still({
    ...before,
    hand: before.hand.filter((card) => !gone.has(card)),
    cardCounts,
    trump,
    trick: [...won.plays],
    tricksWon: won.tricksWon,
    trickPoints: won.trickPoints,
  });
}

/**
 * The pictures to show for a new message, in order. `last` is the message
 * before it in the same game, or `null` for the first message.
 */
export function framesFor(
  last: ShelemGameMessage | null,
  message: ShelemGameMessage,
): ShelemFrame[] {
  const before = last?.view ?? null;
  const played: TrickPlay[] = [];
  let won: Extract<ShelemEvent, { type: "trickWon" }> | null = null;
  let handEnded: ShelemHandSummary | null = null;
  let trump = before?.trump ?? null;
  let lastPass: Seat | null = null;
  let allPassed = false;
  for (const event of message.events) {
    if (event.type === "passed") lastPass = event.seat;
    if (event.type === "allPassed") allPassed = true;
    if (event.type === "cardPlayed") {
      played.push({ seat: event.seat, card: event.card });
    } else if (event.type === "trumpChosen") {
      trump = event.suit;
    } else if (event.type === "trickWon") {
      won = event;
    } else if (event.type === "handEnded") {
      // The event is the summary of the hand, plus its type.
      handEnded = event;
    }
  }

  const frames: ShelemFrame[] = [];
  const held = won && before ? withTrickHeld(before, played, won, trump) : null;
  if (won && held) {
    frames.push({
      view: held,
      wonBy: won.seat,
      fresh: true,
      handEnded: null,
      allPassed: null,
      holdMs: TRICK_HOLD_MS,
      live: false,
    });
  }
  const { view } = message;
  // The last hand of a match has no layer of its own: the end of the
  // match shows at once.
  if (handEnded && view.phase !== "finished") {
    // The table of the hand that ended, cleared, with its final numbers.
    const table = still(held ?? view);
    frames.push({
      view: {
        ...table,
        phase: "play",
        hand: [],
        cardCounts: table.cardCounts.map(() => 0),
        bidding: [],
        declarer: handEnded.declarer,
        bid: handEnded.bid,
        trump: handEnded.trump,
        trick: [],
        trickPoints: handEnded.made,
        score: handEnded.score,
      },
      wonBy: null,
      fresh: false,
      handEnded,
      allPassed: null,
      holdMs: HAND_RESULT_MS,
      live: false,
    });
  }
  if (allPassed) {
    const held = { wonBy: null, fresh: false, handEnded: null, live: false };
    // The bidding that ended with the last pass, on the old cards.
    if (before && lastPass !== null) {
      frames.push({
        ...held,
        view: still({
          ...before,
          bidding: [...before.bidding, { seat: lastPass, bid: "pass" }],
        }),
        allPassed: "calls",
        holdMs: SHELEM_ALL_PASSED.callsMs,
      });
    }
    // The cards are gathered. The new ones are dealt after the words.
    frames.push({
      ...held,
      view: still({
        ...view,
        hand: [],
        cardCounts: view.cardCounts.map(() => 0),
      }),
      allPassed: "note",
      holdMs: SHELEM_ALL_PASSED.noteMs,
    });
  }
  // The declarer, a person or a bot, led the first card: its suit is
  // the trump. First the card lands on the table. Then everyone sees
  // the suit large in the middle, and then on its way to the corner.
  // Nobody plays in that time: the server holds the next turn, its
  // timer and the bots for the three together (`TRUMP_SCENE`).
  const chose = message.events.find((event) => event.type === "trumpChosen");
  if (chose) {
    const held = { wonBy: null, handEnded: null, allPassed: null, live: false };
    frames.push({
      ...held,
      view: still(view),
      fresh: played.length > 0,
      holdMs: TRUMP_CARD_MS,
    });
    for (const stage of ["shown", "move"] as const) {
      frames.push({
        ...held,
        view: still(view),
        fresh: false,
        trumpScene: { seat: chose.seat, suit: chose.suit, stage },
        holdMs:
          stage === "shown"
            ? TRUMP_SCENE.shownMs - TRUMP_CARD_MS
            : TRUMP_SCENE.moveMs,
      });
    }
  }
  // A new hand: the cards go out from the dealer, the last thing of the
  // step. Four more go to the middle.
  const dealing = dealingOf(message.events, SHELEM_SEATS, view.hand);
  if (dealing) {
    frames.push({
      view: still(view),
      wonBy: null,
      fresh: false,
      handEnded: null,
      allPassed: null,
      dealing,
      holdMs: dealHoldMs(dealing),
      live: false,
    });
  }
  frames.push({
    view,
    wonBy: null,
    // The first card of the hand slid in before its scene.
    fresh: played.length > 0 && !won && !chose,
    handEnded: null,
    allPassed: null,
    holdMs: 0,
    live: true,
  });
  return frames;
}

/** One hand of the match, for the score sheet. Numbers are "We" first. */
export interface ShelemSheetHand {
  number: number;
  /** The game seat of the declarer. */
  declarer: Seat;
  bid: ShelemBid;
  /** `null` until the first card of the declarer is played. */
  trump: ShelemView["trump"];
  /** What each team scored. `null` for the hand in play. */
  points: [number, number] | null;
}

/**
 * The rows of the score sheet, newest first: the hand in play, then every
 * finished hand. A hand gets its row when the bidding is over. While the
 * result of a hand shows (`ended`), that hand is the first finished row.
 */
export function sheetHands(
  view: ShelemView,
  ended: ShelemHandSummary | null = null,
  from: Seat = 0,
): ShelemSheetHand[] {
  const we = ourTeam(view, from);
  const known = view.history.some(
    (hand) => hand.handNumber === ended?.handNumber,
  );
  const finished = ended && !known ? [...view.history, ended] : view.history;
  const rows: ShelemSheetHand[] = finished
    .map((hand) => ({
      number: hand.handNumber,
      declarer: hand.declarer,
      bid: hand.bid,
      trump: hand.trump,
      points: weFirst(hand.points, we),
    }))
    .reverse();
  if (
    !ended &&
    view.declarer !== null &&
    view.bid !== null &&
    view.phase !== "finished"
  ) {
    rows.unshift({
      number: view.handNumber,
      declarer: view.declarer,
      bid: view.bid,
      trump: view.trump,
      points: null,
    });
  }
  return rows;
}

/** What the slim score line shows for a picture. Numbers are "We" first. */
export function scoreLineOf(
  frame: ShelemFrame,
  from: Seat = 0,
): {
  /** The points each team has in this hand, or `null` before play. */
  handPoints: [number, number] | null;
  /** The bid in points, and whether my team made it. `null` if there is none. */
  bid: { ours: boolean; points: number } | null;
  score: [number, number];
} {
  const { view } = frame;
  const we = ourTeam(view, from);
  const { declarer, bid } = view;
  return {
    handPoints: view.phase === "play" ? weFirst(view.trickPoints, we) : null,
    bid:
      declarer !== null && typeof bid === "number"
        ? { ours: teamOf(declarer) === we, points: bid }
        : null,
    score: weFirst(view.score, we),
  };
}

/** What the server did for a seat whose time ran out. */
export type ShelemLateAction =
  | { kind: "pass" }
  | { kind: "bid"; bid: ShelemBid }
  | { kind: "discard"; count: number }
  | { kind: "card"; card: Card };

/**
 * What the server did for `seat` in a step, from the events of that
 * step. `null` when the events hold no action of that seat.
 */
export function lateAction(
  seat: Seat,
  events: readonly ShelemEvent[],
): ShelemLateAction | null {
  for (const event of events) {
    if (!("seat" in event) || event.seat !== seat) continue;
    if (event.type === "passed") return { kind: "pass" };
    if (event.type === "bid") return { kind: "bid", bid: event.bid };
    if (event.type === "discarded") {
      return { kind: "discard", count: event.count };
    }
    if (event.type === "cardPlayed") return { kind: "card", card: event.card };
  }
  return null;
}
