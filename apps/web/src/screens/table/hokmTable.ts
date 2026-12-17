import {
  HOKM_SEATS,
  suitOf,
  teamOf,
  type Card,
  type HokmDraw,
  type HokmEvent,
  type HokmHandSummary,
  type HokmView,
  type Seat,
  type Suit,
  type Team,
  type TrickPlay,
} from "@charbarg/engine";
import {
  HAKEM_SEARCH,
  TRICK_GAME,
  TRUMP_SCENE,
  type GameMessage,
} from "@charbarg/protocol";
import type { MessageKey } from "../../i18n/messages.ts";
import type { SheetHand } from "../../ui/Score.tsx";
import { seatAt, sideOf, weFirst, type Side } from "./common.ts";
import { cardsDealt, dealHoldMs, dealingOf, type Dealing } from "./deal.ts";

/**
 * The `game` message of the table socket, with the Hokm types in place of
 * `unknown`. This is what drives the table screen.
 */
export type HokmGameMessage = Omit<GameMessage, "view" | "events"> & {
  view: HokmView;
  events: HokmEvent[];
};

/**
 * The seat the cloth is drawn from. A person who watches sees it from
 * `from`: seat 0, or their old seat when a bot plays in it for them.
 */
export function viewerSeat(view: HokmView, from: Seat = 0): Seat {
  return view.viewer === "spectator" ? from : view.viewer;
}

/** The side of a Hokm seat, seen from the seat `viewer`. */
export function hokmSide(seat: Seat, viewer: Seat): Side {
  return sideOf(seat, viewer, HOKM_SEATS) ?? "s";
}

/** The Hokm seat that is drawn at a side, seen from the seat `viewer`. */
export function hokmSeat(side: Side, viewer: Seat): Seat {
  return seatAt(side, viewer, HOKM_SEATS) ?? viewer;
}

/** "We" is the team of the viewer. */
export function ourTeam(view: HokmView, from: Seat = 0): Team {
  return teamOf(viewerSeat(view, from));
}

/** The suits the viewer may choose as trump now, from the legal actions. */
export function trumpChoices(view: HokmView): Suit[] {
  return view.legalActions.flatMap((action) =>
    action.type === "chooseTrump" ? [action.suit] : [],
  );
}

/** The cards the viewer may play now, from the legal actions of the view. */
export function playableCards(view: HokmView): Card[] {
  return view.legalActions.flatMap((action) =>
    action.type === "playCard" ? [action.card] : [],
  );
}

/**
 * The search for the first Hakem: cards are dealt face up, one to each
 * seat in turn, until the first ace.
 */
export interface DealStep {
  /** The cards dealt so far, oldest first. */
  draws: readonly HokmDraw[];
  /** The last card is the ace: its seat is the Hakem. */
  done: boolean;
}

/**
 * One picture of the table. Most of the time it is the view of the last
 * message. Some moments get pictures of their own, held for a while:
 * - At the start of a match, the cards that find the first Hakem, one
 *   more in each picture.
 * - When a trick ends, the full trick, with the winning card marked.
 * - When a hand ends, the result of the hand, before the next hand.
 * - When the trump is chosen, the suit large in the middle, and then
 *   on its way to the corner.
 * - When cards are dealt, the packets on their way from the dealer. It
 *   is the last picture of its step before the game as it is now.
 */
export interface TableFrame {
  view: HokmView;
  /** The search for the first Hakem, while it is shown. */
  deal: DealStep | null;
  /** The winner of the trick that is held on the table. `null` if none is. */
  wonBy: Seat | null;
  /** The last card on the table was just played: it slides in. */
  fresh: boolean;
  /** The hand that just ended. The result layer shows it. */
  handEnded: HokmHandSummary | null;
  /** With `handEnded`: the Hakem of the hand that comes next. */
  nextHakem: Seat | null;
  /**
   * The trump was just chosen: the step of the scene that shows it, and
   * the seat that chose. Left out at any other time.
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
 * How long a finished trick stays on the table, in milliseconds. The
 * server holds the next turn for the same time (`TRICK_GAME` in the
 * protocol).
 */
export const TRICK_HOLD_MS = TRICK_GAME.trickMs;
/**
 * How long the result of a hand stays, in milliseconds. The server waits
 * for the last trick and for this before the next turn counts, and the
 * layer counts these seconds down. The design shows 5 seconds.
 */
export const HAND_RESULT_MS = TRICK_GAME.handMs;

/** A view that nobody can act on. */
function still(view: HokmView): HokmView {
  return { ...view, turn: null, legalActions: [] };
}

/** The view before a trick ended, with the cards of this step laid on it. */
function withTrickHeld(
  before: HokmView,
  played: readonly TrickPlay[],
  trick: readonly TrickPlay[],
): HokmView {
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
    trick: [...trick],
  });
}

/**
 * The pictures to show for a new message, in order. `before` is the view
 * of the message before it, or `null` for the first message.
 */
export function framesFor(
  before: HokmView | null,
  message: HokmGameMessage,
): TableFrame[] {
  const played: TrickPlay[] = [];
  let won: Extract<HokmEvent, { type: "trickWon" }> | null = null;
  let handEnded: HokmHandSummary | null = null;
  for (const event of message.events) {
    if (event.type === "cardPlayed") {
      played.push({ seat: event.seat, card: event.card });
    } else if (event.type === "trickWon") {
      won = event;
    } else if (event.type === "handEnded") {
      // The event is the summary of the hand, plus its type.
      handEnded = event;
    }
  }

  const frames: TableFrame[] = [];
  const chosen = message.events.find((event) => event.type === "hakemChosen");
  if (chosen) {
    // The table before any card of the hand is dealt.
    const empty = still({
      ...message.view,
      hand: [],
      cardCounts: message.view.cardCounts.map(() => 0),
    });
    const count = chosen.draws.length;
    for (let shown = 0; shown <= count; shown++) {
      const done = shown === count;
      frames.push({
        view: empty,
        deal: { draws: chosen.draws.slice(0, shown), done },
        wonBy: null,
        fresh: shown > 0,
        handEnded: null,
        nextHakem: null,
        // The server holds the turn timer for the same times.
        holdMs:
          shown === 0
            ? HAKEM_SEARCH.startMs
            : done
              ? HAKEM_SEARCH.doneMs
              : HAKEM_SEARCH.cardMs,
        live: false,
      });
    }
  }
  const held = won && before ? withTrickHeld(before, played, won.plays) : null;
  if (won && held) {
    frames.push({
      view: held,
      deal: null,
      wonBy: won.seat,
      fresh: true,
      handEnded: null,
      nextHakem: null,
      holdMs: TRICK_HOLD_MS,
      live: false,
    });
  }
  // A page that connects starts at the game as it is now. It does not
  // show the result of the hand before: the page cannot know how long
  // ago that hand ended.
  const { view } = message;
  // The last hand of a match has no layer of its own: the end of the
  // match shows at once.
  if (handEnded && view.phase !== "finished") {
    // The table of the hand that ended, cleared, with its final numbers.
    const table = still(held ?? view);
    frames.push({
      view: {
        ...table,
        trick: [],
        tricksWon: handEnded.tricksWon,
        score: handEnded.score,
      },
      deal: null,
      wonBy: null,
      fresh: false,
      handEnded,
      nextHakem: view.hakem,
      holdMs: HAND_RESULT_MS,
      live: false,
    });
  }
  // The Hakem, a person or a bot, named the trump. Everyone sees the
  // suit large in the middle, and then on its way to the corner. The
  // cards of the hand are there already. Nobody plays in that time: the
  // server holds the next turn, its timer and the bots as long.
  const chose = message.events.find((event) => event.type === "trumpChosen");
  // The cards of this step. With the trump the Hakem keeps the first
  // five, and eight more come: the other deals start a hand.
  const kept = chose && before ? before.hand : [];
  const dealing = dealingOf(
    message.events,
    HOKM_SEATS,
    view.hand.filter((card) => !kept.includes(card)),
  );
  // The table before the cards of this step were dealt.
  const undealt: HokmView = dealing
    ? {
        ...view,
        hand: view.hand.filter((card) => dealing.mine[card] === undefined),
        cardCounts: view.cardCounts.map((count) =>
          Math.max(0, count - cardsDealt(dealing)),
        ),
      }
    : view;
  if (chose) {
    for (const stage of ["shown", "move"] as const) {
      frames.push({
        view: still(undealt),
        deal: null,
        wonBy: null,
        fresh: false,
        handEnded: null,
        nextHakem: null,
        trumpScene: { seat: chose.seat, suit: chose.suit, stage },
        holdMs: stage === "shown" ? TRUMP_SCENE.shownMs : TRUMP_SCENE.moveMs,
        live: false,
      });
    }
  }
  if (dealing) {
    frames.push({
      view: still(view),
      deal: null,
      wonBy: null,
      fresh: false,
      handEnded: null,
      nextHakem: null,
      dealing,
      holdMs: dealHoldMs(dealing),
      live: false,
    });
  }
  frames.push({
    view,
    deal: null,
    wonBy: null,
    fresh: played.length > 0 && !won,
    handEnded: null,
    nextHakem: null,
    holdMs: 0,
    live: true,
  });
  return frames;
}

/**
 * The line beside my name: whose turn it is, and what I must do.
 * `main` and `hint` are text keys with their values. `hint` may be `null`.
 */
export function turnLine(
  frame: TableFrame,
  nameOf: (seat: Seat) => string,
): {
  main: [MessageKey, ...string[]] | null;
  hint: [MessageKey, Suit] | [MessageKey] | null;
} {
  const { view } = frame;
  const me = viewerSeat(view);
  const watching = view.viewer === "spectator";
  if (frame.deal) {
    return { main: frame.deal.done ? null : ["d_now"], hint: null };
  }
  if (frame.wonBy !== null) {
    const mine = !watching && frame.wonBy === me;
    return {
      main: mine ? ["youTake"] : ["takes", nameOf(frame.wonBy)],
      hint: null,
    };
  }
  if (view.turn === null) return { main: null, hint: null };
  const mine = !watching && view.turn === me;
  if (view.phase === "chooseTrump") {
    return mine
      ? { main: ["p_now"], hint: ["p_nowSub"] }
      : { main: ["p_waitNow", nameOf(view.turn)], hint: ["p_waitSub"] };
  }
  if (!mine) return { main: ["turnOf", nameOf(view.turn)], hint: null };
  const lead = view.trick[0];
  if (!lead) return { main: ["yourTurn"], hint: ["leadAny"] };
  const led = suitOf(lead.card);
  const canFollow = view.hand.some((card) => suitOf(card) === led);
  return {
    main: ["yourTurn"],
    hint: [canFollow ? "follow" : "anyCard", led],
  };
}

/**
 * The rows of the score sheet, newest first: the hand in play, then every
 * finished hand. Tricks are turned so that "we" comes first.
 * A hand gets its row when its trump is chosen. While the result of a
 * hand shows (`ended`), that hand is the first of the finished rows.
 */
export function sheetHands(
  view: HokmView,
  nameOf: (seat: Seat) => string,
  ended: HokmHandSummary | null = null,
  from: Seat = 0,
): SheetHand[] {
  const we = ourTeam(view, from);
  const known = view.history.some(
    (hand) => hand.handNumber === ended?.handNumber,
  );
  const finished = ended && !known ? [...view.history, ended] : view.history;
  const rows: SheetHand[] = finished
    .map((hand) => ({
      number: hand.handNumber,
      hakem: nameOf(hand.hakem),
      trump: hand.trump,
      tricks: weFirst(hand.tricksWon, we),
    }))
    .reverse();
  if (!ended && view.phase === "play") {
    rows.unshift({
      number: view.handNumber,
      hakem: nameOf(view.hakem),
      trump: view.trump,
      tricks: weFirst(view.tricksWon, we),
      current: true,
    });
  }
  return rows;
}
