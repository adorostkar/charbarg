import type {
  Seat,
  TwentyOneEvent,
  TwentyOneHandView,
  TwentyOneOutcome,
  TwentyOneSeatView,
  TwentyOneView,
} from "@charbarg/engine";
import type { GameMessage, TableInfo } from "@charbarg/protocol";

/**
 * The `game` message of the table socket, with the types of 21 in place
 * of `unknown`. One game is one round. This drives the table screen.
 */
export type TwentyOneGameMessage = Omit<GameMessage, "view" | "events"> & {
  view: TwentyOneView;
  events: TwentyOneEvent[];
};

/**
 * My game seat in this round. `null`: I watch, or I sat down after the
 * round began and play from the next one.
 */
export function mySeat(view: TwentyOneView): Seat | null {
  const { viewer } = view;
  return viewer !== "spectator" && view.seats[viewer] ? viewer : null;
}

/** What a seat does now, in a few words under its name. */
export type SeatState =
  /** The seat has not chosen a bet yet. */
  | { kind: "choosing" }
  | { kind: "bet"; amount: number }
  /** The seat sits out this round. */
  | { kind: "out" }
  /** Insurance was offered and the seat has not answered. */
  | { kind: "deciding" }
  | { kind: "insured" }
  | { kind: "noInsurance" }
  /** The hands of the seat say it all. */
  | { kind: "hands" };

export function seatState(view: TwentyOneView, seat: Seat): SeatState {
  const player = view.seats[seat];
  if (!player) return { kind: "out" };
  if (player.bet === null) return { kind: "choosing" };
  if (player.bet === 0) return { kind: "out" };
  if (view.phase === "bet") return { kind: "bet", amount: player.bet };
  if (view.phase === "insurance") {
    if (player.insurance === null) return { kind: "deciding" };
    return { kind: player.insurance > 0 ? "insured" : "noInsurance" };
  }
  return { kind: "hands" };
}

/** The seat must do something now: it gets the turn mark. */
export function isThinking(view: TwentyOneView, seat: Seat): boolean {
  const state = seatState(view, seat).kind;
  if (state === "choosing" || state === "deciding") return true;
  return view.phase === "play" && view.turn?.seat === seat;
}

/** What I can do with the hand in play. */
export type HandAction = "hit" | "stand" | "double" | "split";

/** What the table asks of me now. `null`: nothing. */
export type MyMove =
  /** Bet from `min` to `max` in steps of `step`, or sit out. */
  | { kind: "bet"; min: number; max: number; step: number }
  /** Say yes or no to insurance. It costs `cost` chips. */
  | { kind: "insurance"; cost: number }
  /** Play hand `hand` of `hands`, counted from 0. */
  | { kind: "play"; hand: number; hands: number; actions: HandAction[] };

/** What I must do now, from the legal actions of the view. */
export function myMove(view: TwentyOneView): MyMove | null {
  const seat = mySeat(view);
  const { legalActions } = view;
  if (seat === null || legalActions.length === 0) return null;
  const player = view.seats[seat]!;
  const bet = legalActions.find((action) => action.type === "bet");
  if (bet) return { kind: "bet", min: bet.min, max: bet.max, step: bet.step };
  if (legalActions.some((action) => action.type === "insurance")) {
    return { kind: "insurance", cost: (player.bet ?? 0) / 2 };
  }
  const actions = legalActions.flatMap((action) =>
    action.type === "hit" ||
    action.type === "stand" ||
    action.type === "double" ||
    action.type === "split"
      ? [action.type]
      : [],
  );
  if (actions.length === 0 || !view.turn) return null;
  return {
    kind: "play",
    hand: view.turn.hand,
    hands: player.hands.length,
    actions,
  };
}

/** A bet that the rules allow: in the range, and a whole step. */
export function clampBet(
  amount: number,
  range: { min: number; max: number; step: number },
): number {
  const stepped = Math.round(amount / range.step) * range.step;
  return Math.max(range.min, Math.min(range.max, stepped));
}

/**
 * What happens now, for the line above my buttons, when the table asks
 * nothing of me.
 */
export type NowLine =
  /** I chose my bet and the others still choose. */
  | { kind: "betPlaced"; amount: number }
  /** I sit out. `waiting`: the others still choose their bets. */
  | { kind: "satOut"; waiting: boolean }
  /** I answered the insurance offer. The others still decide. */
  | { kind: "insuranceChosen"; taken: boolean }
  /**
   * Another seat plays. `mine` says how my own hands stand: `null`
   * while a hand of mine still waits for its turn.
   */
  | { kind: "turnOf"; seat: Seat; mine: MyHands | null }
  /** The round is over. `refill`: the free chips I got, or 0. */
  | { kind: "over"; refill: number }
  /** Nothing to say. */
  | { kind: "none" };

/** How my hands stand once they are played. */
export type MyHands =
  /** I sit out this round. */
  | { kind: "out" }
  | { kind: "many" }
  | { kind: "bust" }
  | { kind: "blackjack" }
  | { kind: "stand"; total: number };

function myHands(player: TwentyOneSeatView): MyHands | null {
  const { hands } = player;
  if (player.bet === 0) return { kind: "out" };
  if (hands.length === 0 || hands.some((hand) => !hand.done)) return null;
  if (hands.length > 1) return { kind: "many" };
  const [hand] = hands as [TwentyOneHandView];
  if (hand.total > 21) return { kind: "bust" };
  if (hand.total === 21 && hand.cards.length === 2 && !hand.fromSplit) {
    return { kind: "blackjack" };
  }
  return { kind: "stand", total: hand.total };
}

export function nowLine(view: TwentyOneView): NowLine {
  const seat = mySeat(view);
  const player = seat === null ? null : view.seats[seat]!;
  if (view.phase === "finished") {
    return { kind: "over", refill: player?.refill ?? 0 };
  }
  if (view.phase === "play" && view.turn) {
    return {
      kind: "turnOf",
      seat: view.turn.seat,
      mine: player ? myHands(player) : null,
    };
  }
  if (!player) return { kind: "none" };
  if (player.bet === 0)
    return { kind: "satOut", waiting: view.phase === "bet" };
  if (view.phase === "bet" && player.bet !== null) {
    return { kind: "betPlaced", amount: player.bet };
  }
  if (view.phase === "insurance" && player.insurance !== null) {
    return { kind: "insuranceChosen", taken: player.insurance > 0 };
  }
  return { kind: "none" };
}

/** The total of a hand as the table shows it: "17", or "7 or 17". */
export function shownTotal(hand: {
  total: number;
  soft: boolean;
}): [number] | [number, number] {
  return hand.soft && hand.total < 21
    ? [hand.total - 10, hand.total]
    : [hand.total];
}

/** How a hand ended, with what it won or lost. */
export interface HandEnd {
  outcome: TwentyOneOutcome;
  net: number;
  /** The player got chips for this hand. */
  good: boolean;
}

export function handEnd(hand: TwentyOneHandView): HandEnd | null {
  if (hand.outcome === null) return null;
  return {
    outcome: hand.outcome,
    net: hand.net,
    good: hand.outcome === "win" || hand.outcome === "blackjack",
  };
}

/**
 * The cards that came with the last step, to let them slide in: how many
 * of the dealer's cards are new, and how many of each hand.
 */
export interface NewCards {
  dealer: number;
  /** `hands[seat][hand]` is the number of new cards of that hand. */
  hands: Record<number, Record<number, number>>;
}

export function newCards(events: readonly TwentyOneEvent[]): NewCards {
  const fresh: NewCards = { dealer: 0, hands: {} };
  const add = (seat: Seat, hand: number, count = 1) => {
    const ofSeat = (fresh.hands[seat] ??= {});
    ofSeat[hand] = (ofSeat[hand] ?? 0) + count;
  };
  for (const event of events) {
    if (event.type === "cardDealt") {
      if (event.to === "dealer") fresh.dealer += event.card ? 1 : 0;
      else add(event.to, 0);
    } else if (event.type === "hit" || event.type === "doubled") {
      add(event.seat, event.hand);
    } else if (event.type === "split") {
      add(event.seat, event.hand);
      add(event.seat, event.hand + 1);
    } else if (event.type === "holeCardShown" || event.type === "dealerDrew") {
      fresh.dealer += 1;
    }
  }
  return fresh;
}

/**
 * What the game did for a player whose time ran out: it placed no bet
 * (the player sits out the round), took no insurance, or stood.
 */
export interface TimedOutMove {
  seat: Seat;
  did: "satOut" | "noInsurance" | "stood";
}

/**
 * What the game did in this step for a player whose time ran out.
 * `null` when the step is not of that kind.
 */
export function timedOutMove(
  step: Pick<TwentyOneGameMessage, "timedOut" | "events">,
): TimedOutMove | null {
  const seat = step.timedOut[0];
  if (seat === undefined) return null;
  for (const event of step.events) {
    if (!("seat" in event) || event.seat !== seat) continue;
    if (event.type === "satOut") return { seat, did: "satOut" };
    if (event.type === "insuranceChosen") return { seat, did: "noInsurance" };
    if (event.type === "stood") return { seat, did: "stood" };
  }
  return null;
}

/** What the page needs of a `game` message to draw the seats. */
export type RoundStep = Pick<
  TwentyOneGameMessage,
  "view" | "seatMap" | "players"
>;

/** One seat of the table, with what the round in play says about it. */
export interface SeatRow {
  tableSeat: number;
  /** The game seat of the round at this table seat, if it plays. */
  gameSeat: Seat | null;
  /** The seat in the round in play. `null`: it does not play this round. */
  round: TwentyOneSeatView | null;
  /**
   * The name of the person who began the round at this seat, when that
   * person left: the game plays their hands to the end. The seat of the
   * table is free, or another person sits there and plays from the next
   * round.
   */
  playedBy: string | null;
  /**
   * What the seat does now. `next`: a person sat down after the round
   * began and plays from the next one. `null`: nothing to say.
   */
  state: SeatState | { kind: "next" } | null;
  /** The seat must do something now. */
  thinking: boolean;
  /** The chips of the seat: of the round in play, or of the table. */
  chips: number | null;
}

/**
 * A seat of the table in the round in play. The `players` of the message
 * say who began the round in each seat, so the cards of a round never
 * show under the name of a person who sat down later.
 */
export function seatRow(
  table: TableInfo,
  message: RoundStep | null,
  tableSeat: number,
): SeatRow {
  const there = table.seats[tableSeat];
  const person = there?.kind === "person" ? there : null;
  const view = message?.view ?? null;
  const at = message ? message.seatMap.indexOf(tableSeat) : -1;
  const round = at < 0 ? null : (view?.seats[at] ?? null);
  const player = at < 0 ? null : (message?.players[at] ?? null);
  if (view && round && player) {
    const same = !player.left && person?.user.id === player.user?.id;
    return {
      tableSeat,
      gameSeat: at,
      round,
      playedBy: same ? null : (player.user?.name ?? ""),
      state: seatState(view, at),
      thinking: !player.left && isThinking(view, at),
      chips: round.stack,
    };
  }
  return {
    tableSeat,
    gameSeat: null,
    round: null,
    playedBy: null,
    state:
      view && view.phase !== "finished" && person ? { kind: "next" } : null,
    thinking: false,
    chips: person?.chips ?? null,
  };
}

/**
 * The seat of the person who sits at a table seat now. The cards of a
 * player who left that seat in this round are not theirs: such a person
 * plays from the next round.
 */
export function ownRow(
  table: TableInfo,
  message: RoundStep | null,
  tableSeat: number,
): SeatRow {
  const row = seatRow(table, message, tableSeat);
  if (row.playedBy === null) return row;
  const there = table.seats[tableSeat];
  return {
    ...row,
    gameSeat: null,
    round: null,
    playedBy: null,
    state: message?.view.phase === "finished" ? null : { kind: "next" },
    thinking: false,
    chips: there?.kind === "person" ? there.chips : null,
  };
}

/** The table seats that are drawn in the row of the other players. */
export function otherSeats(table: TableInfo): number[] {
  const count = table.seats.length;
  const mine = table.you.seat;
  // A person who watches sees every seat, from seat 0.
  if (mine === null) return table.seats.map((_, seat) => seat);
  return Array.from(
    { length: count - 1 },
    (_, step) => (mine + 1 + step) % count,
  );
}

/**
 * The number of the round: of the round in play, or of the round that
 * just ended. The sheet of the table counts the finished rounds.
 */
export function roundNumber(
  table: TableInfo,
  message: { gameId: string } | null,
): number {
  const hands = table.sheet?.hands ?? [];
  const known = hands.find((hand) => hand.gameId === message?.gameId);
  if (known) return known.number;
  return (hands.at(-1)?.number ?? 0) + 1;
}

/** One line of the players' table of the score sheet. */
export interface SheetLine {
  id: string;
  name: string;
  /** The chips in front of the player, or what they left with. */
  chips: number;
  /** What the round that just ended gave them. `null`: nothing to show. */
  round: number | null;
  me: boolean;
  /** The player left the table. */
  left: boolean;
}

/**
 * The players of the score sheet: the people at the table by seat, me
 * first, then those who left. During a round the chips are those of the
 * round: what is not on the table.
 */
export function sheetLines(
  table: TableInfo,
  message: RoundStep | null,
  meId: string,
): SheetLine[] {
  const view = message?.view ?? null;
  const lines = (table.sheet?.players ?? []).flatMap((player): SheetLine[] => {
    if (!player.user) return [];
    const row =
      player.seat === null ? null : ownRow(table, message, player.seat);
    const played = row?.round?.bet !== null && (row?.round?.bet ?? 0) > 0;
    return [
      {
        id: player.user.id,
        name: player.user.name,
        // A person who left in the round in play still has chips in it.
        chips:
          player.seat === null
            ? (player.chips ?? player.leftWith)
            : (row?.chips ?? player.chips ?? 0),
        round:
          view?.phase === "finished" && row?.round && played
            ? row.round.net
            : null,
        me: player.user.id === meId,
        left: player.seat === null,
      },
    ];
  });
  // My own line comes first, as in the design.
  return [
    ...lines.filter((line) => line.me),
    ...lines.filter((line) => !line.me),
  ];
}

/** One of my last rounds on the score sheet. */
export interface MyRound {
  number: number;
  /** How many hands I played: more than one after a split. */
  hands: number;
  /** All my bets of the round together. */
  bet: number;
  net: number;
}

/** What the sheet of the table says about a seat in a round of 21. */
function summaryHands(summary: unknown, seat: number): { bet: number }[] {
  if (typeof summary !== "object" || summary === null) return [];
  const { seats } = summary as { seats?: unknown };
  const hands: unknown = Array.isArray(seats) ? seats[seat] : null;
  if (!Array.isArray(hands)) return [];
  return hands.flatMap((hand: unknown) => {
    const bet = (hand as { bet?: unknown } | null)?.bet;
    return typeof bet === "number" ? [{ bet }] : [];
  });
}

/** My last rounds in which I had a hand, newest first. */
export function myRounds(table: TableInfo, meId: string): MyRound[] {
  return (table.sheet?.hands ?? [])
    .flatMap((hand): MyRound[] => {
      const mine = hand.results.find((result) => result.user?.id === meId);
      if (!mine) return [];
      const hands = summaryHands(hand.summary, mine.seat);
      if (hands.length === 0) return [];
      return [
        {
          number: hand.number,
          hands: hands.length,
          bet: hands.reduce((sum, one) => sum + one.bet, 0),
          net: mine.net,
        },
      ];
    })
    .reverse();
}
