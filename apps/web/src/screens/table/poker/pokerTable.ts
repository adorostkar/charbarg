import {
  bestHand,
  bestOmahaHand,
  type Card,
  type PokerEvent,
  type PokerHand,
  type PokerSeatView,
  type PokerVariant,
  type PokerView,
} from "@charbarg/engine";
import {
  POKER_HAND_END,
  type GameMessage,
  type SheetPlayer,
  type TableInfo,
} from "@charbarg/protocol";

/**
 * The `game` message of the table socket, with the poker types in place
 * of `unknown`. One game of the engine is one hand of poker.
 */
export type PokerGameMessage = Omit<GameMessage, "view" | "events"> & {
  view: PokerView;
  events: PokerEvent[];
};

/** The settings of a poker table, as the host chose them. */
export interface PokerTerms {
  variant: PokerVariant;
  smallBlind: number;
  bigBlind: number;
}

/** The variant and the blinds of a poker table. */
export function termsOf(table: TableInfo): PokerTerms {
  const blind = (key: string) => {
    const value = table.options[key];
    return typeof value === "number" ? value : 0;
  };
  return {
    variant: (table.variant ?? "holdem") as PokerVariant,
    smallBlind: blind("smallBlind"),
    bigBlind: blind("bigBlind"),
  };
}

// ---------------------------------------------------------------- seats

/**
 * The places of the other seats around the board. The letters say where:
 * `l` left, `t` top, `r` right, `b` bottom. `bl` and `br` are the two
 * places nearest to me.
 */
export type Place = "bl" | "l2" | "l1" | "t1" | "t2" | "r1" | "r2" | "br";

/**
 * The places of the other seats at a table with this many seats, in play
 * order from the seat after mine. Poker goes clockwise: the next seat is
 * drawn at my left. Six and nine seats are the tables of the design.
 */
const PLACES: Record<number, readonly Place[]> = {
  2: ["t1"],
  3: ["l1", "r1"],
  4: ["l1", "t1", "r1"],
  5: ["l2", "l1", "r1", "r2"],
  6: ["l2", "l1", "t1", "r1", "r2"],
  7: ["l2", "l1", "t1", "t2", "r1", "r2"],
  8: ["bl", "l2", "l1", "t1", "r1", "r2", "br"],
  9: ["bl", "l2", "l1", "t1", "t2", "r1", "r2", "br"],
};

/**
 * The table seat at each place, seen from the table seat `viewer`.
 * A place with no seat is not in the result.
 */
export function seatsAround(
  viewer: number,
  seatCount: number,
): Partial<Record<Place, number>> {
  const around: Partial<Record<Place, number>> = {};
  (PLACES[seatCount] ?? []).forEach((place, index) => {
    around[place] = (viewer + 1 + index) % seatCount;
  });
  return around;
}

/** A seat at the right side of the cloth is drawn mirrored. */
export function isRightPlace(place: Place): boolean {
  return place === "t2" || place === "r1" || place === "r2" || place === "br";
}

/** The game seat of a table seat, or `null` if it has none. */
export function gameSeatOf(
  seatMap: readonly number[] | null,
  tableSeat: number,
): number | null {
  if (!seatMap) return tableSeat;
  const seat = seatMap.indexOf(tableSeat);
  return seat === -1 ? null : seat;
}

/** The game seat of the viewer, or `null` for a person with no cards. */
export function viewerSeat(view: PokerView): number | null {
  return view.viewer === "spectator" ? null : view.viewer;
}

/** How many hole cards a player holds in a variant. */
export function holeCards(variant: PokerVariant): number {
  return variant === "omaha" ? 4 : variant === "five-card-draw" ? 5 : 2;
}

/** How many cards the board has when it is full. Five-Card Draw has none. */
export function boardSize(variant: PokerVariant): number {
  return variant === "five-card-draw" ? 0 : 5;
}

// --------------------------------------------------------------- frames

/** What I just did, to say it beside my name. */
export type PokerSaid = Extract<PokerEvent, { type: "acted" | "drew" }>;

/**
 * One picture of the table. Most of the time it is the view of the last
 * message. When all bets are in before the last card, the rest of the
 * board comes one card after the other: each card is a picture that is
 * held for a moment, before the result shows. The server waits as long
 * before the next hand: both read `POKER_HAND_END` of the protocol.
 */
export interface PokerFrame {
  view: PokerView;
  /** What I did in the step of this picture. */
  said: PokerSaid | null;
  /**
   * How long this picture stays before the next one may show, in
   * milliseconds. 0 for the picture of the hand as it is now.
   */
  holdMs: number;
  /** The person may act on this picture. A held picture is not live. */
  live: boolean;
}

/** The best hand of hole cards with the board, or `null` with too few cards. */
function handOf(
  variant: PokerVariant,
  hole: readonly Card[],
  board: readonly Card[],
): PokerHand | null {
  if (variant === "omaha") {
    return hole.length === 4 && board.length >= 3
      ? bestOmahaHand(hole, board)
      : null;
  }
  const cards = [...hole, ...board];
  return hole.length > 0 && cards.length >= 5 ? bestHand(cards) : null;
}

function changeSeat(
  view: PokerView,
  seat: number,
  change: (old: PokerSeatView) => PokerSeatView,
): PokerView {
  return {
    ...view,
    seats: view.seats.map((old, index) =>
      old && index === seat ? change(old) : old,
    ),
  };
}

/**
 * The view after one public event, for the pictures between two messages
 * of the server. It follows what everyone can see: chips, bets, the
 * board and cards that were turned face up. Nobody can act on it.
 */
export function afterEvent(view: PokerView, event: PokerEvent): PokerView {
  const mine = viewerSeat(view);
  switch (event.type) {
    case "acted": {
      const folded = event.action === "fold";
      const next = changeSeat(view, event.seat, (seat) => ({
        ...seat,
        stack: seat.stack - event.added,
        bet: event.bet,
        committed: seat.committed + event.added,
        folded: seat.folded || folded,
        allIn: event.allIn,
        cardCount: folded ? 0 : seat.cardCount,
      }));
      return {
        ...next,
        totalPot: view.totalPot + event.added,
        currentBet: Math.max(view.currentBet, event.bet),
        // A seat that folded can win no pot any more.
        pots: folded
          ? view.pots.map((pot) => ({
              ...pot,
              eligible: pot.eligible.filter((seat) => seat !== event.seat),
            }))
          : view.pots,
        ...(folded && event.seat === mine ? { cards: [], hand: null } : {}),
      };
    }
    case "uncalledBetReturned": {
      const next = changeSeat(view, event.seat, (seat) => ({
        ...seat,
        stack: seat.stack + event.amount,
        bet: seat.bet - event.amount,
        committed: seat.committed - event.amount,
        allIn: false,
      }));
      return { ...next, totalPot: view.totalPot - event.amount };
    }
    case "betsCollected":
      return {
        ...view,
        pots: event.pots,
        currentBet: 0,
        seats: view.seats.map((seat) => seat && { ...seat, bet: 0 }),
      };
    case "boardDealt": {
      const board = [...view.board, ...event.cards];
      return {
        ...view,
        board,
        phase: event.street,
        hand: handOf(view.variant, view.cards, board),
        seats: view.seats.map(
          (seat) =>
            seat && {
              ...seat,
              hand: seat.cards
                ? handOf(view.variant, seat.cards, board)
                : seat.hand,
            },
        ),
      };
    }
    case "showed":
      return changeSeat(view, event.seat, (seat) => ({
        ...seat,
        cards: event.cards,
        hand: event.hand ?? handOf(view.variant, event.cards, view.board),
      }));
    case "drew":
      return changeSeat(view, event.seat, (seat) => ({
        ...seat,
        drew: event.count,
      }));
    default:
      return view;
  }
}

/**
 * The pictures to show for a new message, in order. `before` is the view
 * of the message before it in the same hand, or `null` for the first one.
 */
export function framesFor(
  before: PokerView | null,
  message: PokerGameMessage,
): PokerFrame[] {
  const { view, events } = message;
  const mine = viewerSeat(view);
  const said =
    events.findLast(
      (event): event is PokerSaid =>
        (event.type === "acted" || event.type === "drew") &&
        event.seat === mine,
    ) ?? null;

  const frames: PokerFrame[] = [];
  // The hand ended in this step and cards of the board came with it:
  // show them card by card.
  if (
    before &&
    view.result &&
    events.some((event) => event.type === "boardDealt")
  ) {
    let held: PokerView = { ...before, turn: null, legalActions: [] };
    for (const event of events) {
      if (event.type !== "boardDealt") {
        held = afterEvent(held, event);
        continue;
      }
      for (const card of event.cards) {
        held = afterEvent(held, { ...event, cards: [card] });
        frames.push({
          view: held,
          said,
          holdMs: POKER_HAND_END.boardCardMs,
          live: false,
        });
      }
    }
  }
  frames.push({ view, said, holdMs: 0, live: true });
  return frames;
}

// ------------------------------------------------------------- my choice

/** What I may do on my turn in a betting round, from the legal actions. */
export interface BetChoice {
  canCheck: boolean;
  /** The chips a call adds, or `null` when there is nothing to call. */
  call: number | null;
  /** The call takes all my chips. */
  callAllIn: boolean;
  /** A bet or a raise, when I may make one. */
  raise: {
    kind: "bet" | "raise";
    /** The limits of my whole bet for this round after the action. */
    min: number;
    max: number;
    /** The highest amount takes all my chips. */
    allIn: boolean;
    /** The pot limit keeps the highest amount below all my chips. */
    potLimit: boolean;
  } | null;
}

/**
 * My choice in a betting round, or `null` when it is not my turn to bet:
 * another seat must act, the hand is over, or it is the draw.
 */
export function betChoice(view: PokerView): BetChoice | null {
  const mine = viewerSeat(view);
  const seat = mine === null ? null : view.seats[mine];
  if (!seat || view.turn !== mine) return null;
  const legal = view.legalActions;
  if (!legal.some((action) => action.type === "fold")) return null;
  const call = legal.find((action) => action.type === "call");
  const raise = legal.find(
    (action) => action.type === "bet" || action.type === "raise",
  );
  const all = seat.bet + seat.stack;
  return {
    canCheck: legal.some((action) => action.type === "check"),
    call: call ? call.amount : null,
    callAllIn: call !== undefined && call.amount >= seat.stack,
    raise: raise
      ? {
          kind: raise.type,
          min: raise.min,
          max: raise.max,
          allIn: raise.max >= all,
          potLimit: raise.max < all,
        }
      : null,
  };
}

/** An amount kept inside what the rules allow, as a whole number. */
export function clampAmount(
  amount: number,
  limits: { min: number; max: number },
): number {
  return Math.max(limits.min, Math.min(limits.max, Math.round(amount)));
}

/**
 * The amounts of the quick buttons: the least, half the pot, the pot, the
 * most. A bet of the pot is all chips in the middle. A raise of the pot
 * is the bet to match plus the pot as it is after my call.
 */
export function quickAmounts(
  view: PokerView,
  choice: BetChoice,
): { min: number; half: number; pot: number; max: number } | null {
  const { raise } = choice;
  if (!raise) return null;
  const call = choice.call ?? 0;
  const pot =
    raise.kind === "bet"
      ? view.totalPot
      : view.currentBet + view.totalPot + call;
  const half =
    raise.kind === "bet"
      ? view.totalPot / 2
      : view.currentBet + (view.totalPot + call) / 2;
  return {
    min: raise.min,
    half: clampAmount(half, raise),
    pot: clampAmount(pot, raise),
    max: raise.max,
  };
}

/** How many cards I may change now, or `null` when it is not my draw. */
export function drawChoice(view: PokerView): number | null {
  const draw = view.legalActions.find((action) => action.type === "draw");
  return draw && view.turn === viewerSeat(view) ? draw.max : null;
}

// --------------------------------------------------------------- result

/** The chips a seat won in the hand: its shares of all pots. */
export function wonBy(view: PokerView, seat: number): number {
  let won = 0;
  for (const pot of view.result?.pots ?? []) {
    for (const share of pot.winners) {
      if (share.seat === seat) won += share.amount;
    }
  }
  return won;
}

/** One pot of a finished hand, for the lines of the showdown. */
export interface PotLine {
  /** 0 for the main pot, 1 for the first side pot, and so on. */
  pot: number;
  amount: number;
  /** The game seats that won it. */
  winners: number[];
  /** What each winner got, when they share the pot evenly. */
  each: number;
  /** The hand that won, or `null` when the cards were not shown. */
  hand: PokerHand | null;
}

/** The pots of a finished hand, the main pot first. */
export function potLines(view: PokerView): PotLine[] {
  return (view.result?.pots ?? []).map((pot, index) => {
    const winners = pot.winners.map((share) => share.seat);
    const first = winners[0];
    return {
      pot: index,
      amount: pot.amount,
      winners,
      each: pot.winners[0]?.amount ?? 0,
      hand: first === undefined ? null : (view.seats[first]?.hand ?? null),
    };
  });
}

/** Cards were turned face up at the end of the hand. */
export function wasShowdown(view: PokerView): boolean {
  return potLines(view).some((line) => line.hand !== null);
}

// ---------------------------------------------------------------- sheet

/**
 * The number of the hand of a game: the hand in play is one more than
 * the last line of the sheet. Once the sheet has the line of this game,
 * that line says it.
 */
export function handNumber(table: TableInfo, gameId: string | null): number {
  const hands = table.sheet?.hands ?? [];
  const line = hands.find((hand) => hand.gameId === gameId);
  if (line) return line.number;
  const last = hands.at(-1)?.number ?? 0;
  // With no game in sight, the last hand played is the hand to name.
  return gameId === null ? Math.max(last, 1) : last + 1;
}

/** One line of the score sheet, ready to show. */
export interface SheetRow {
  key: string;
  /** The name of the person. `null` is the line of all bots together. */
  name: string | null;
  mine: boolean;
  /** The person left the table. */
  left: boolean;
  boughtIn: number;
  /** The chips in front of them, or what they left with. */
  chips: number;
  net: number;
}

/**
 * The lines of the sheet: the people at the table in play order from my
 * seat, then the bots, then the people who left.
 */
export function sheetRows(table: TableInfo, meId: string): SheetRow[] {
  const players = table.sheet?.players ?? [];
  const seats = table.seats.length;
  const from = table.you.seat ?? 0;
  const order = (player: SheetPlayer) =>
    player.user === null
      ? seats
      : player.seat === null
        ? seats + 1
        : (player.seat - from + seats) % seats;
  return players
    .map((player, index) => ({ player, index }))
    .sort((a, b) => order(a.player) - order(b.player) || a.index - b.index)
    .map(({ player, index }) => ({
      key: player.user?.id ?? `bots-${index}`,
      name: player.user?.name ?? null,
      mine: player.user?.id === meId,
      left: player.user !== null && player.seat === null,
      boughtIn: player.boughtIn,
      chips: player.chips ?? player.leftWith,
      net: player.net,
    }));
}

/** My own line of the sheet, if I played at this table. */
export function myLine(table: TableInfo, meId: string): SheetPlayer | null {
  return (
    table.sheet?.players.find((player) => player.user?.id === meId) ?? null
  );
}

/** One of the last hands, for the list under the sheet. */
export interface LastHand {
  number: number;
  /** The table seats that won chips, the main pot first. */
  winners: { seat: number; name: string | null }[];
  pot: number;
  /** The hand that won the main pot, or `null` with no showdown. */
  hand: PokerHand["category"] | null;
}

interface HandSummary {
  pot: number;
  showdown: boolean;
  pots: {
    amount: number;
    winners: { seat: number; amount: number; hand: PokerHand | null }[];
  }[];
}

/** The summary of a poker hand on the sheet, if it has the known shape. */
function summaryOf(value: unknown): HandSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const summary = value as Partial<HandSummary>;
  return typeof summary.pot === "number" && Array.isArray(summary.pots)
    ? (summary as HandSummary)
    : null;
}

/** The last hands of the sheet, newest first. */
export function lastHands(table: TableInfo): LastHand[] {
  return (table.sheet?.hands ?? [])
    .flatMap((hand) => {
      const summary = summaryOf(hand.summary);
      if (!summary) return [];
      const seats = [
        ...new Set(
          summary.pots.flatMap((pot) => pot.winners.map((one) => one.seat)),
        ),
      ];
      return [
        {
          number: hand.number,
          winners: seats.map((seat) => ({
            seat,
            name:
              hand.results.find((result) => result.seat === seat)?.user?.name ??
              null,
          })),
          pot: summary.pot,
          hand: summary.pots[0]?.winners[0]?.hand?.category ?? null,
        },
      ];
    })
    .reverse();
}

// --------------------------------------------------- a time that ran out

/** What the game did for a seat whose time ran out. */
export interface TimedOutMove {
  /** The game seat. */
  seat: number;
  /** It checked, it folded, or in the draw it kept all cards. */
  did: "check" | "fold" | "keep";
}

/**
 * The move the server made in a step because the time of a player ran
 * out: it checks when it can and folds when it cannot, and in the draw
 * it keeps the cards. `null` when the step is not of that kind.
 */
export function timedOutMove(
  step: Pick<PokerGameMessage, "timedOut" | "events">,
): TimedOutMove | null {
  const seat = step.timedOut[0];
  if (seat === undefined) return null;
  for (const event of step.events) {
    if (event.type === "drew" && event.seat === seat) {
      return { seat, did: "keep" };
    }
    if (
      event.type === "acted" &&
      event.seat === seat &&
      (event.action === "check" || event.action === "fold")
    ) {
      return { seat, did: event.action };
    }
  }
  return null;
}

// ------------------------------------------------- who plays the hand

/** Who plays a hand: one entry per game seat, as the server sends it. */
export type HandPlayers = GameMessage["players"];

/**
 * The players of a hand as they sit at the table now. The sample pages
 * and the tests use it, where no server says who plays.
 */
export function playersAt(table: TableInfo): HandPlayers {
  return table.seats.map((seat) =>
    seat.kind === "person"
      ? { user: seat.user, left: false }
      : seat.kind === "bot"
        ? { user: null, left: false }
        : null,
  );
}
