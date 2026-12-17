import {
  isSpadesNil,
  SPADES_BLIND_NIL_POINTS,
  SPADES_NIL_POINTS,
  SPADES_SEATS,
  teamOf,
  type Card,
  type Seat,
  type SpadesBid,
  type SpadesEvent,
  type SpadesHandSummary,
  type SpadesView,
  type Team,
  type TrickPlay,
} from "@charbarg/engine";
import type { GameMessage } from "@charbarg/protocol";
import { weFirst } from "../common.ts";
import { dealHoldMs, dealingOf, type Dealing } from "../deal.ts";
import { HAND_RESULT_MS, TRICK_HOLD_MS } from "../hokmTable.ts";

/**
 * The `game` message of the table socket, with the Spades types in place
 * of `unknown`. This is what drives the Spades table.
 */
export type SpadesGameMessage = Omit<GameMessage, "view" | "events"> & {
  view: SpadesView;
  events: SpadesEvent[];
};

/**
 * The seat the cloth is drawn from. A person who watches sees it from
 * `from`: seat 0, or the seat where a bot plays for them.
 */
export function viewerSeat(view: SpadesView, from: Seat = 0): Seat {
  return view.viewer === "spectator" ? from : view.viewer;
}

/** "We" is the team of the viewer. */
export function ourTeam(view: SpadesView, from: Seat = 0): Team {
  return teamOf(viewerSeat(view, from));
}

/** The seats in the order they bid: the seat after the dealer bids first. */
export function biddingOrder(view: SpadesView): Seat[] {
  return Array.from(
    { length: SPADES_SEATS },
    (_, index) => (view.dealer + 1 + index) % SPADES_SEATS,
  );
}

/** What the viewer may do in the bidding now, from the legal actions. */
export interface BidChoices {
  /** The bids in tricks, lowest first. */
  numbers: number[];
  nil: boolean;
  blindNil: boolean;
  /** I may look at my cards, and give up Blind Nil. */
  look: boolean;
}

export function bidChoices(view: SpadesView): BidChoices {
  const choices: BidChoices = {
    numbers: [],
    nil: false,
    blindNil: false,
    look: false,
  };
  for (const legal of view.legalActions) {
    if (legal.type === "look") choices.look = true;
    else if (legal.type !== "bid") continue;
    else if (legal.bid === "nil") choices.nil = true;
    else if (legal.bid === "blindNil") choices.blindNil = true;
    else choices.numbers.push(legal.bid);
  }
  choices.numbers.sort((a, b) => a - b);
  return choices;
}

/** The cards the viewer may play now, from the legal actions of the view. */
export function playableCards(view: SpadesView): Card[] {
  return view.legalActions.flatMap((action) =>
    action.type === "playCard" ? [action.card] : [],
  );
}

/** The tricks and the bid of one team, as the score line shows them. */
export interface TeamCount {
  /** All tricks the two partners won. */
  won: number;
  /** The bids in tricks of the two partners, added up. A Nil adds nothing. */
  bid: number;
  /** The seats of the team that bid Nil or Blind Nil. */
  nils: Seat[];
}

/** The count of a team from the bids and tricks of all seats. */
export function teamCount(
  team: Team,
  bids: readonly (SpadesBid | null)[],
  tricksWon: readonly number[],
): TeamCount {
  const count: TeamCount = { won: 0, bid: 0, nils: [] };
  bids.forEach((bid, seat) => {
    if (teamOf(seat) !== team) return;
    count.won += tricksWon[seat] ?? 0;
    if (typeof bid === "number") count.bid += bid;
    else if (isSpadesNil(bid)) count.nils.push(seat);
  });
  return count;
}

/**
 * True if the team made its bid in tricks. The tricks of a seat that bid
 * Nil do not help: they are bags. This is how the rules count it.
 */
export function madeBid(team: Team, hand: SpadesHandSummary): boolean {
  let bid = 0;
  let won = 0;
  hand.bids.forEach((seatBid, seat) => {
    if (teamOf(seat) !== team || typeof seatBid !== "number") return;
    bid += seatBid;
    won += hand.tricksWon[seat] ?? 0;
  });
  return won >= bid;
}

/** What a Nil of a seat was worth in a hand: made or not, and the points. */
export function nilResult(
  seat: Seat,
  hand: SpadesHandSummary,
): { made: boolean; points: number } {
  const stake =
    hand.bids[seat] === "blindNil"
      ? SPADES_BLIND_NIL_POINTS
      : SPADES_NIL_POINTS;
  const made = (hand.tricksWon[seat] ?? 0) === 0;
  return { made, points: made ? stake : -stake };
}

/**
 * One picture of the table. Most of the time it is the view of the last
 * message. Two moments get pictures of their own, held for a while:
 * - When a trick ends, the full trick, with the winning card marked.
 * - When a hand ends, the result of the hand, before the next hand.
 */
export interface SpadesFrame {
  view: SpadesView;
  /** The winner of the trick that is held on the table. `null` if none is. */
  wonBy: Seat | null;
  /** The last card on the table was just played: it slides in. */
  fresh: boolean;
  /** The hand that just ended. The result layer shows it. */
  handEnded: SpadesHandSummary | null;
  /**
   * How long this picture stays before the next one may show, in
   * milliseconds. 0 for the picture of the game as it is now.
   */
  holdMs: number;
  /** The person may act on this picture. A held picture is not live. */
  live: boolean;
  /**
   * Cards are dealt: the packets go out from the dealer. Left out at
   * any other time.
   */
  dealing?: Dealing;
  /**
   * Set by the frame player when this picture comes on show as news.
   * The sounds of the picture play once for it: see `HeldFrame`.
   */
  news?: number;
}

/** A view that nobody can act on. */
function still(view: SpadesView): SpadesView {
  return { ...view, turn: null, legalActions: [] };
}

/** The view before a trick ended, with the cards of this step laid on it. */
function withTrickHeld(
  before: SpadesView,
  played: readonly TrickPlay[],
  won: Extract<SpadesEvent, { type: "trickWon" }>,
  spadesBroken: boolean,
): SpadesView {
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
    spadesBroken,
    trick: [...won.plays],
    tricksWon: won.tricksWon,
  });
}

/**
 * The pictures to show for a new message, in order. `last` is the message
 * before it in the same game, or `null` for the first message.
 */
export function framesFor(
  last: SpadesGameMessage | null,
  message: SpadesGameMessage,
): SpadesFrame[] {
  const before = last?.view ?? null;
  const played: TrickPlay[] = [];
  let won: Extract<SpadesEvent, { type: "trickWon" }> | null = null;
  let handEnded: SpadesHandSummary | null = null;
  let broken = before?.spadesBroken ?? false;
  for (const event of message.events) {
    if (event.type === "cardPlayed") {
      played.push({ seat: event.seat, card: event.card });
    } else if (event.type === "spadesBroken") {
      broken = true;
    } else if (event.type === "trickWon") {
      won = event;
    } else if (event.type === "handEnded") {
      // The event is the summary of the hand, plus its type.
      handEnded = event;
    }
  }

  const frames: SpadesFrame[] = [];
  const held =
    won && before ? withTrickHeld(before, played, won, broken) : null;
  if (won && held) {
    frames.push({
      view: held,
      wonBy: won.seat,
      fresh: true,
      handEnded: null,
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
        looked: table.looked.map(() => true),
        bids: handEnded.bids,
        spadesBroken: true,
        trick: [],
        tricksWon: handEnded.tricksWon,
        bags: handEnded.bags,
        score: handEnded.score,
      },
      wonBy: null,
      fresh: false,
      handEnded,
      holdMs: HAND_RESULT_MS,
      live: false,
    });
  }
  // A new hand: the cards go out from the dealer, the last thing of the
  // step.
  const dealing = dealingOf(message.events, SPADES_SEATS, view.hand);
  if (dealing) {
    frames.push({
      view: still(view),
      wonBy: null,
      fresh: false,
      handEnded: null,
      dealing,
      holdMs: dealHoldMs(dealing),
      live: false,
    });
  }
  frames.push({
    view,
    wonBy: null,
    fresh: played.length > 0 && !won,
    handEnded: null,
    holdMs: 0,
    live: true,
  });
  return frames;
}

/** What the slim score line shows for one team. */
export interface LineSide {
  /** Tricks won and tricks bid. `null` while the seats bid. */
  count: { won: number; bid: number } | null;
  bags: number;
}

/** What the slim score line shows for a picture. "We" comes first. */
export function scoreLineOf(
  frame: SpadesFrame,
  from: Seat = 0,
): {
  sides: [LineSide, LineSide];
  score: [number, number];
} {
  const { view } = frame;
  const we = ourTeam(view, from);
  const side = (team: Team): LineSide => {
    const { won, bid } = teamCount(team, view.bids, view.tricksWon);
    return {
      count: view.phase === "play" ? { won, bid } : null,
      bags: view.bags[team],
    };
  };
  return {
    sides: [side(we), side(we === 0 ? 1 : 0)],
    score: weFirst(view.score, we),
  };
}

/** One finished hand of the match, for the score sheet. "We" comes first. */
export interface SpadesSheetHand {
  number: number;
  /** For each team: tricks won, tricks bid, and whether a partner bid Nil. */
  teams: [SheetTeam, SheetTeam];
}

export interface SheetTeam {
  won: number;
  bid: number;
  nil: boolean;
  /** What the team scored in the hand. */
  points: number;
}

/**
 * The rows of the score sheet, newest first: every finished hand. While
 * the result of a hand shows (`ended`), that hand is the first row.
 */
export function sheetHands(
  view: SpadesView,
  ended: SpadesHandSummary | null = null,
  from: Seat = 0,
): SpadesSheetHand[] {
  const we = ourTeam(view, from);
  const known = view.history.some(
    (hand) => hand.handNumber === ended?.handNumber,
  );
  const finished = ended && !known ? [...view.history, ended] : view.history;
  const team = (hand: SpadesHandSummary, of: Team): SheetTeam => {
    const { won, bid, nils } = teamCount(of, hand.bids, hand.tricksWon);
    return { won, bid, nil: nils.length > 0, points: hand.points[of] };
  };
  return finished
    .map((hand): SpadesSheetHand => ({
      number: hand.handNumber,
      teams: [team(hand, we), team(hand, we === 0 ? 1 : 0)],
    }))
    .reverse();
}

/** What the server did for a seat whose time ran out. */
export type SpadesLateAction =
  | { kind: "look" }
  | { kind: "bid"; bid: SpadesBid }
  | { kind: "card"; card: Card };

/**
 * What the server did for `seat` in a step, from the events of that
 * step. `null` when the events hold no action of that seat.
 */
export function lateAction(
  seat: Seat,
  events: readonly SpadesEvent[],
): SpadesLateAction | null {
  for (const event of events) {
    if (!("seat" in event) || event.seat !== seat) continue;
    if (event.type === "looked") return { kind: "look" };
    if (event.type === "bid") return { kind: "bid", bid: event.bid };
    if (event.type === "cardPlayed") return { kind: "card", card: event.card };
  }
  return null;
}
