import {
  type Card,
  type CharbargEvent,
  type CharbargHandScore,
  type CharbargHandSummary,
  type CharbargSur,
  type CharbargView,
  type Seat,
} from "@charbarg/engine";
import {
  CHARBARG_HAND_END,
  CHARBARG_PER_SHODAM_LEVEL_MS,
  type GameMessage,
} from "@charbarg/protocol";
import { dealHoldMs, dealingOf, type Dealing } from "../deal.ts";

/**
 * The `game` message of the table socket, with the Charbarg types in
 * place of `unknown`. This is what drives the table screen.
 */
export type CharbargGameMessage = Omit<GameMessage, "view" | "events"> & {
  view: CharbargView;
  events: CharbargEvent[];
};

/**
 * A view as the screen draws it. For a person who watches because a bot
 * plays in their seat, `standIn` is the game seat that was theirs: the
 * table is drawn from it, and its side is still their side.
 */
export type SeenView = CharbargView & { standIn?: Seat | null };

/** The view of a person who watches, drawn from the seat that was theirs. */
export function seenFrom(view: CharbargView, standIn: Seat | null): SeenView {
  return standIn === null || view.viewer !== "spectator"
    ? view
    : { ...view, standIn };
}

/**
 * The seat the cloth is drawn from. A person who watches sees it from
 * seat 0, or from their old seat when a bot plays in it for them.
 */
export function viewerSeat(view: SeenView): Seat {
  return view.viewer === "spectator" ? (view.standIn ?? 0) : view.viewer;
}

/**
 * The person who looks has a side in the match: they play, or a bot
 * plays for them. Then the sides are "We" and "They", or "You".
 */
export function hasSide(view: SeenView): boolean {
  return view.viewer !== "spectator" || (view.standIn ?? null) !== null;
}

/** One side of the match: a player, or a team of two. */
export interface SideInfo {
  /** The number of the side in the engine. */
  side: number;
  /** The game seats of the side. The seat of the viewer comes first. */
  seats: Seat[];
  /**
   * This is the side of the person who looks: that person plays, or a
   * bot plays for them.
   */
  mine: boolean;
}

/**
 * The sides in the order the screen shows them: the side at the bottom
 * of the cloth first, then the others in play order.
 */
export function sidesOf(view: SeenView): SideInfo[] {
  const seatCount = view.sides.length;
  const viewer = viewerSeat(view);
  const order = Array.from(
    { length: seatCount },
    (_, step) => (viewer + step) % seatCount,
  );
  const sides: SideInfo[] = [];
  for (const seat of order) {
    const side = view.sides[seat]!;
    const known = sides.find((one) => one.side === side);
    if (known) known.seats.push(seat);
    else {
      sides.push({
        side,
        seats: [seat],
        mine: hasSide(view) && side === view.sides[viewer],
      });
    }
  }
  return sides;
}

/** Numbers per engine side, put in the order of `sidesOf`. */
export function bySide<T>(view: SeenView, values: readonly T[]): T[] {
  return sidesOf(view).map(({ side }) => values[side]!);
}

/**
 * The groups of table cards a card of my hand may take now, from the
 * legal actions of the view. Empty: the card takes nothing and stays on
 * the table. A card I may not play at all gives `null`.
 */
export function capturesOf(view: CharbargView, card: Card): Card[][] | null {
  // A play that I may also make with "per shodam" is in the list twice.
  const actions = view.legalActions.filter(
    (action) => action.card === card && !action.perShodam,
  );
  if (actions.length === 0) return null;
  return actions
    .map((action) => action.capture)
    .filter((capture) => capture.length > 0);
}

/**
 * I may say "per shodam" with some play of mine now: my side then has
 * 62 points or more for sure.
 */
export function mayStop(view: CharbargView): boolean {
  return view.legalActions.some((action) => action.perShodam === true);
}

/**
 * I may say "per shodam" with this play: this card, taking these cards
 * of the table (none when the card stays). Sometimes only the capture
 * that takes my side to 62 allows it.
 */
export function stopsWith(
  view: CharbargView,
  card: Card,
  capture: readonly Card[],
): boolean {
  const key = [...capture].sort().join();
  return view.legalActions.some(
    (action) =>
      action.perShodam === true &&
      action.card === card &&
      [...action.capture].sort().join() === key,
  );
}

/**
 * A player said "per shodam" with a card: the hand was stopped and the
 * points so far were counted.
 */
export interface Stop {
  seat: Seat;
  card: Card;
  handNumber: number;
  /** What each side has for sure in this hand, item by item. */
  points: CharbargHandScore[];
  /** The match points of each side with these points added. */
  score: number[];
  /**
   * The side with the most points: it wins the match. `null`: the best
   * sides are level, nothing is counted and the hand goes on.
   */
  winner: number | null;
}

/** A card that was played, and the cards it took from the table. */
export interface Play {
  seat: Seat;
  card: Card;
  captured: Card[];
  sur: CharbargSur;
}

/** The count at the end of a hand, as the layer over the cloth shows it. */
export interface Count {
  hand: CharbargHandSummary;
  /**
   * Who took the cards that were left on the table, and how many. This
   * is the seat that made the last capture. If nobody captured in the
   * whole hand, the dealer takes them: then `lastCapture` is `false`.
   */
  taken: { seat: Seat; cards: number; lastCapture: boolean } | null;
  /** Another hand follows. `false`: this hand ended the match. */
  next: boolean;
}

/**
 * One picture of the table. Most of the time it is the view of the last
 * message. Some moments get pictures of their own, held for a while:
 * - A card that takes cards: the card lies on the table beside the cards
 *   it takes, all of them marked.
 * - The end of a hand: the count, before the next hand.
 * - "Per shodam": who said it, and the count of what each side has.
 */
export interface TableFrame {
  view: SeenView;
  /** The capture that is held on the table. `null` if none is. */
  taking: Play | null;
  /** The last play, for the line beside my name. */
  last: Play | null;
  /** This card was just put on the table: it slides in. */
  fresh: Card | null;
  /** The count of the hand that just ended. The layer shows it. */
  count: Count | null;
  /** A player just said "per shodam". The layer shows that count. */
  stop: Stop | null;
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
 * How long a capture stays on the table, in milliseconds. The server
 * waits a little longer than this before the next turn counts.
 */
export const CAPTURE_HOLD_MS = 1100;
/**
 * How long the last card of a hand lies on the table before the count,
 * when it took nothing. The server waits as long (`CHARBARG_HAND_END`
 * in the protocol).
 */
export const LAST_CARD_HOLD_MS = CHARBARG_HAND_END.lastCardMs;
/**
 * How long the count of a hand stays, in milliseconds. The server waits
 * for the last card and for this after a hand, and the layer counts
 * these seconds down.
 */
export const COUNT_MS = CHARBARG_HAND_END.countMs;
/**
 * How long the count after "per shodam" stays, in milliseconds: as long
 * as the count of a hand. When the best sides are level and the hand
 * goes on, the server holds the next turn for this long.
 */
export const STOP_MS = CHARBARG_PER_SHODAM_LEVEL_MS;

/** A view that nobody can act on. */
function still(view: CharbargView): CharbargView {
  return { ...view, turn: null, legalActions: [] };
}

/** The view before a play, with the played card laid on the table. */
function withCardLaid(before: CharbargView, play: Play): CharbargView {
  const mine = before.viewer !== "spectator" && play.seat === before.viewer;
  const cardCounts = [...before.cardCounts];
  cardCounts[play.seat] = Math.max(0, (cardCounts[play.seat] ?? 1) - 1);
  return still({
    ...before,
    hand: mine ? before.hand.filter((card) => card !== play.card) : before.hand,
    cardCounts,
    table: [...before.table, play.card],
  });
}

/** A turn that ran out: the game seat, and the card the game played. */
export interface TimedOutPlay {
  seat: Seat;
  card: Card;
}

/**
 * The card the game played for a player whose time ran out in this
 * step. `null` when the step is not of that kind.
 */
export function timedOutPlay(
  step: Pick<CharbargGameMessage, "timedOut" | "events">,
): TimedOutPlay | null {
  const seat = step.timedOut[0];
  if (seat === undefined) return null;
  for (const event of step.events) {
    if (event.type === "cardPlayed" && event.seat === seat) {
      return { seat, card: event.card };
    }
  }
  return null;
}

/**
 * The pictures to show for a new message, in order. `before` is the view
 * of the message before it, or `null` for the first message.
 */
export function framesFor(
  before: CharbargView | null,
  message: CharbargGameMessage,
): TableFrame[] {
  const { view, events } = message;
  let play: Play | null = null;
  let taken: Count["taken"] = null;
  let ended: CharbargHandSummary | null = null;
  let stop: Stop | null = null;
  for (const event of events) {
    if (event.type === "cardPlayed") {
      const { seat, card, captured, sur } = event;
      play = { seat, card, captured, sur };
    } else if (event.type === "tableTaken") {
      taken = {
        seat: event.seat,
        cards: event.cards.length,
        lastCapture:
          (play !== null && play.captured.length > 0) ||
          before?.lastCapturer !== null,
      };
    } else if (event.type === "perShodam" && play) {
      stop = {
        seat: event.seat,
        card: play.card,
        handNumber: (before ?? view).handNumber,
        points: event.points,
        score: event.score,
        winner: event.winner,
      };
    } else if (event.type === "handEnded") {
      // The event is the summary of the hand, plus its type.
      ended = event;
    }
  }

  const frames: TableFrame[] = [];
  const quiet = {
    taking: null,
    last: null,
    fresh: null,
    count: null,
    stop: null,
  };
  const captured = play !== null && play.captured.length > 0;
  if (play && before && (captured || ended)) {
    frames.push({
      ...quiet,
      view: withCardLaid(before, play),
      taking: captured ? play : null,
      last: play,
      fresh: play.card,
      holdMs: captured ? CAPTURE_HOLD_MS : LAST_CARD_HOLD_MS,
      live: false,
    });
  }
  if (stop) {
    // The table as the play left it: the cards in the hands, on the
    // table and in the deck stay where they are, and count for nobody.
    // The end of the match, if this is one, shows after the count.
    frames.push({
      ...quiet,
      view: still({ ...view, result: null }),
      last: play,
      stop,
      holdMs: STOP_MS,
      live: false,
    });
  } else if (ended) {
    // The table of the hand that ended, cleared, with its final numbers.
    const from = before ?? view;
    const won = [...from.capturedCounts];
    const add = (seat: Seat, cards: number) => {
      const side = from.sides[seat]!;
      won[side] = (won[side] ?? 0) + cards;
    };
    if (before && play && captured) add(play.seat, play.captured.length + 1);
    if (before && taken) add(taken.seat, taken.cards);
    frames.push({
      ...quiet,
      view: still({
        ...from,
        handNumber: ended.handNumber,
        dealer: ended.dealer,
        hand: [],
        cardCounts: from.cardCounts.map(() => 0),
        table: [],
        stockCount: 0,
        capturedCounts: won,
        surs: ended.points.map((side) => side.surs),
        score: ended.score,
        history: view.history,
        result: null,
      }),
      count: { hand: ended, taken, next: view.phase !== "finished" },
      holdMs: COUNT_MS,
      live: false,
    });
  }
  // A card that stays on the table slides in from its player.
  const fresh = play && !captured && !ended && !stop ? play.card : null;
  // The hands were empty, or a new hand starts: 4 cards go to each
  // seat, the last thing of the step. At the start of a hand 4 more lie
  // on the table.
  const started = events.find((event) => event.type === "handStarted");
  const dealing = dealingOf(
    events,
    view.sides.length,
    view.hand,
    started?.table.length ?? 0,
  );
  if (dealing) {
    frames.push({
      ...quiet,
      view: still(view),
      last: ended ? null : play,
      fresh,
      dealing,
      holdMs: dealHoldMs(dealing),
      live: false,
    });
  }
  frames.push({
    ...quiet,
    view,
    // After the count, the last play of the old hand is no news.
    last: ended ? null : play,
    // With a deal the card slid in before it.
    fresh: dealing ? null : fresh,
    holdMs: 0,
    live: true,
  });
  return frames;
}

/** What happens now, for the line beside my name. */
export type NowLine =
  /** I must play. `picked` is the card I chose, with what it can take. */
  | { kind: "mine"; picked: { card: Card; ways: number } | null }
  /** Another seat must play. `last` is what just happened, if anything. */
  | { kind: "other"; seat: Seat; last: Play | null }
  /** Nobody must play: a held picture, or the match is over. */
  | { kind: "still"; last: Play | null };

/**
 * The line beside my name for a picture. `picked` is the card of my hand
 * that I chose and did not play yet.
 */
export function nowLine(frame: TableFrame, picked: Card | null): NowLine {
  const { view } = frame;
  if (view.turn === null || !frame.live) {
    return {
      kind: "still",
      last: frame.count || frame.stop ? null : frame.last,
    };
  }
  if (view.viewer === "spectator" || view.turn !== view.viewer) {
    return { kind: "other", seat: view.turn, last: frame.last };
  }
  const ways = picked === null ? null : capturesOf(view, picked);
  return {
    kind: "mine",
    picked:
      picked !== null && ways !== null
        ? { card: picked, ways: ways.length }
        : null,
  };
}

/** A sur that shows on the empty table: who cleared it, and what it did. */
export function surOf(frame: TableFrame): Play | null {
  const { last, view } = frame;
  return frame.live && last && last.sur !== "none" && view.table.length === 0
    ? last
    : null;
}

/** One finished hand on the score sheet. The values follow `sidesOf`. */
export interface SheetRow {
  number: number;
  /** The points of each side in this hand. */
  points: number[];
  /** The surs of each side in this hand. */
  surs: number[];
  /** The match points of each side after this hand. */
  score: number[];
  /** The seat that stopped this hand with "per shodam", if one did. */
  stoppedBy: Seat | null;
}

/** The rows of the score sheet, newest first. */
export function sheetRows(view: SeenView): SheetRow[] {
  return view.history
    .map((hand) => ({
      number: hand.handNumber,
      points: bySide(
        view,
        hand.points.map((side) => side.total),
      ),
      surs: bySide(
        view,
        hand.points.map((side) => side.surs),
      ),
      score: bySide(view, hand.score),
      stoppedBy: hand.stoppedBy ?? null,
    }))
    .reverse();
}
