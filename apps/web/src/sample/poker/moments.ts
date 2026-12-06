import {
  bestHand,
  bestOmahaHand,
  POKER_MAX_STACK,
  type Card,
  type PokerHand,
  type PokerSeatView,
  type PokerVariant,
  type PokerView,
} from "@charbarg/engine";
import type {
  PublicUser,
  SeatInfo,
  SheetHand,
  SheetPlayer,
  TableInfo,
} from "@charbarg/protocol";
import type { Lang } from "../../i18n/format.ts";
import type { ChatLine } from "../../screens/table/Chat.tsx";
import type { TableNotice } from "../../screens/table/moments/Notice.tsx";
import {
  playersAt,
  type HandPlayers,
  type PokerFrame,
  type TimedOutMove,
} from "../../screens/table/poker/pokerTable.ts";
import { samplePeople, type SampleId } from "../people.ts";

/*
 * Fixed pictures of the poker table, one for each moment of the design,
 * at /sample/poker/moments/<name>. Nothing moves in them: they are for
 * review and for the comparison with the mockup. The numbers are those
 * of the design: every sheet adds up to zero.
 */

/** One moment: the table, and the picture of the hand if one is known. */
export interface PokerMoment {
  table: TableInfo;
  frame: PokerFrame | null;
  /** Seconds left of my turn, as the picture shows them. */
  secondsLeft: number | null;
  /** Seconds until the next hand. */
  nextHandIn: number | null;
  notice?: TableNotice;
  /** The time of a player ran out: what the game did for them. */
  timedOut?: TimedOutMove;
  /**
   * Who plays the hand, when that is not who sits at the table now: a
   * player who left during the hand is in it, and no longer at a seat.
   */
  players?: HandPlayers;
}

/** The id of the hand on the cloth of every moment. */
export const MOMENT_HAND = "moment";

/** One euro is 100 cents, and one chip is one euro at the sample tables. */
const CENTS = 100;
const BUY_IN = 100;

const BOARD: Card[] = ["KH", "7S", "2D", "9C", "9D"];

/** A hand as plain data, for the summary of the sheet. */
export function plainHand(hand: PokerHand | null) {
  return (
    hand && { category: hand.category, cards: hand.cards, score: hand.score }
  );
}

/** A seat in a hand: the chips, and what differs from a seat that waits. */
function inHand(
  stack: number,
  more: Partial<PokerSeatView> = {},
): PokerSeatView {
  return {
    stack,
    bet: 0,
    committed: 0,
    folded: false,
    allIn: false,
    cardCount: more.folded ? 0 : 2,
    cards: null,
    hand: null,
    drew: null,
    ...more,
  };
}

function view(
  variant: PokerVariant,
  seats: (PokerSeatView | null)[],
  more: Partial<PokerView>,
): PokerView {
  return {
    viewer: 0,
    legalActions: [],
    variant,
    smallBlind: 1,
    bigBlind: 2,
    phase: "turn",
    // Neda has the button. Dariush and Hamid posted the blinds.
    button: 1,
    smallBlindSeat: 2,
    bigBlindSeat: 3,
    turn: null,
    board: [],
    seats,
    pots: [],
    totalPot: 0,
    currentBet: 0,
    cards: [],
    hand: null,
    result: null,
    ...more,
  };
}

const frameOf = (shown: PokerView): PokerFrame => ({
  view: shown,
  said: null,
  holdMs: 0,
  live: true,
});

/** One past hand: its number, who won, the pot, and the hand that won. */
type Past = [number, SampleId, number, PokerHand["category"] | null];

const LAST: Past[] = [
  [10, "hamid", 31, "pair"],
  [11, "sara", 96, "two-pair"],
  [12, "ali", 18, null],
  [13, "dariush", 44, "flush"],
];

/** The table seat of each player at the table of six. */
const SIX: Partial<Record<SampleId, number>> = {
  ali: 0,
  neda: 1,
  dariush: 2,
  hamid: 3,
  sara: 5,
};

function pastHands(
  people: Record<SampleId, PublicUser>,
  seatOf: Partial<Record<SampleId, number>>,
  hands: readonly Past[],
): SheetHand[] {
  return hands.map(([number, winner, pot, category]) => {
    const seat = seatOf[winner] ?? 0;
    return {
      number,
      gameId: `past-${number}`,
      endedAt: 0,
      results: [{ seat, user: people[winner], net: pot }],
      summary: {
        pot,
        showdown: category !== null,
        pots: [
          {
            amount: pot,
            winners: [
              {
                seat,
                amount: pot,
                hand: category && { category, cards: [], score: 0 },
              },
            ],
          },
        ],
      },
    };
  });
}

/** One line of the sheet: who, the seat, bought in, chips or left with. */
type Line = [SampleId, number | null, number, number];

function sheetPlayers(
  people: Record<SampleId, PublicUser>,
  lines: readonly Line[],
): SheetPlayer[] {
  return lines.map(([id, seat, boughtIn, chips]) => ({
    user: people[id],
    seat,
    buyIns: boughtIn / BUY_IN,
    boughtIn,
    chips: seat === null ? null : chips,
    leftWith: seat === null ? chips : 0,
    net: chips - boughtIn,
  }));
}

function person(user: PublicUser, chips: number): SeatInfo {
  return {
    kind: "person",
    user,
    guest: false,
    connected: true,
    keptUntil: null,
    chips,
  };
}

/** The table of the design, with these seats and this sheet. */
function table(
  lang: Lang,
  more: Pick<TableInfo, "seats" | "sheet"> & Partial<TableInfo>,
): TableInfo {
  const p = samplePeople(lang);
  return {
    id: "poker",
    game: "poker",
    variant: "holdem",
    name: lang === "fa" ? "هولدمِ آرام" : "Slow Hold’em",
    host: p.dariush,
    visibility: "private",
    botsAllowed: false,
    voice: true,
    turnSeconds: 20,
    stake: BUY_IN * CENTS,
    chipValue: CENTS,
    stopped: null,
    nextHandAt: null,
    options: { smallBlind: 1, bigBlind: 2 },
    status: "playing",
    watchers: [p.behrouz],
    createdAt: 0,
    you: {
      seat: 0,
      isHost: false,
      canSit: false,
      canStart: false,
      canInvite: false,
      canArrange: false,
      invited: null,
      left: null,
    },
    ...more,
  };
}

/** What each of the six brought to the table, and their chips. */
const SIX_IN: Record<string, number> = {
  ali: 200,
  neda: 100,
  dariush: 100,
  hamid: 200,
  sara: 100,
};
const SIX_START = { ali: 230, neda: 98, dariush: 356, hamid: 168, sara: 204 };
type SixChips = typeof SIX_START;

/**
 * The table of six of the design: Neda, Dariush and Hamid at my left and
 * at the top, an empty seat, and Sara at my right. `chips` are the chips
 * the table has for each player. `ended` adds the hand on the cloth to
 * the sheet, as the server does when a hand is over.
 */
function tableOfSix(
  lang: Lang,
  chips: SixChips,
  ended: { pots: [SampleId, number, PokerHand][] } | null,
  more: Partial<TableInfo> = {},
): TableInfo {
  const p = samplePeople(lang);
  const ids = ["ali", "neda", "dariush", "hamid", "sara"] as const;
  const hands = pastHands(p, SIX, LAST);
  if (ended) {
    const pot = ended.pots.reduce((sum, [, amount]) => sum + amount, 0);
    hands.push({
      number: 14,
      gameId: MOMENT_HAND,
      endedAt: 0,
      results: ids.map((id) => ({
        seat: SIX[id]!,
        user: p[id],
        net: chips[id] - SIX_START[id],
      })),
      summary: {
        pot,
        showdown: true,
        pots: ended.pots.map(([id, amount, hand]) => ({
          amount,
          winners: [{ seat: SIX[id]!, amount, hand: plainHand(hand) }],
        })),
      },
    });
  }
  return table(lang, {
    seats: [
      person(p.ali, chips.ali),
      person(p.neda, chips.neda),
      person(p.dariush, chips.dariush),
      person(p.hamid, chips.hamid),
      { kind: "empty" },
      person(p.sara, chips.sara),
    ],
    sheet: {
      players: sheetPlayers(p, [
        ...ids.map((id): Line => [id, SIX[id]!, SIX_IN[id]!, chips[id]]),
        ["omid", null, 200, 0],
        ["leila", null, 200, 44],
      ]),
      hands,
    },
    ...more,
  });
}

/** The end of the hand of the design: Hamid wins the main pot, Dariush the side pot. */
function showdown(
  lang: Lang,
  side: number,
): { table: TableInfo; shown: PokerView } {
  const mine = 230 - 168 - side / 2;
  const chips: SixChips = {
    ali: mine,
    neda: 96,
    dariush: 356 - 168 - side / 2 + side,
    hamid: 522,
    sara: 188,
  };
  const hamid = bestHand(["9H", "8H", ...BOARD]);
  const dariush = bestHand(["AS", "AC", ...BOARD]);
  const shown = view(
    "holdem",
    [
      inHand(chips.ali, { committed: 168 + side / 2 }),
      inHand(chips.neda, { folded: true, committed: 2 }),
      inHand(chips.dariush, {
        committed: 168 + side / 2,
        cards: ["AS", "AC"],
        hand: dariush,
      }),
      inHand(chips.hamid, {
        committed: 168,
        cards: ["9H", "8H"],
        hand: hamid,
      }),
      null,
      inHand(chips.sara, { folded: true, committed: 16 }),
    ],
    {
      phase: "finished",
      board: BOARD,
      cards: ["KS", "7H"],
      hand: bestHand(["KS", "7H", ...BOARD]),
      result: {
        seats: [
          { stack: chips.ali, net: chips.ali - 230 },
          { stack: chips.neda, net: -2 },
          { stack: chips.dariush, net: chips.dariush - 356 },
          { stack: chips.hamid, net: 522 - 168 },
          null,
          { stack: chips.sara, net: -16 },
        ],
        pots: [
          {
            amount: 522,
            eligible: [0, 2, 3],
            winners: [{ seat: 3, amount: 522 }],
          },
          {
            amount: side,
            eligible: [0, 2],
            winners: [{ seat: 2, amount: side }],
          },
        ],
      },
    },
  );
  return {
    table: tableOfSix(lang, chips, {
      pots: [
        ["hamid", 522, hamid],
        ["dariush", side, dariush],
      ],
    }),
    shown,
  };
}

/** The table as a person who watches gets it: I left it with 30 chips. */
function watched(lang: Lang): { table: TableInfo; shown: PokerView } {
  const { table: mine, shown } = showdown(lang, 64);
  const p = samplePeople(lang);
  return {
    table: {
      ...mine,
      seats: mine.seats.map((seat, index) =>
        index === 0 ? { kind: "empty" } : seat,
      ),
      sheet: mine.sheet && {
        ...mine.sheet,
        players: [
          ...mine.sheet.players.filter((line) => line.user?.id !== "ali"),
          ...sheetPlayers(p, [["ali", null, 200, 30]]),
        ],
      },
      watchers: [p.behrouz, p.ali],
      you: { ...mine.you, seat: null, canSit: true },
    },
    // A person who watches gets the view of no seat. The seat I left is
    // empty, and its cards are gone from the cloth.
    shown: {
      ...shown,
      viewer: "spectator",
      cards: [],
      hand: null,
      seats: shown.seats.map((seat, index) => (index === 0 ? null : seat)),
    },
  };
}

export const POKER_MOMENTS: Record<string, (lang: Lang) => PokerMoment> = {
  /** Hold'em with six seats: I must call 40 or raise. */
  play: (lang) => ({
    table: tableOfSix(lang, SIX_START, null),
    frame: frameOf(
      view(
        "holdem",
        [
          inHand(214, { committed: 16 }),
          inHand(96, { folded: true, committed: 2 }),
          inHand(300, { bet: 40, committed: 56 }),
          inHand(112, { bet: 40, committed: 56 }),
          null,
          inHand(148, { bet: 40, committed: 56 }),
        ],
        {
          turn: 0,
          board: BOARD.slice(0, 4),
          pots: [{ amount: 66, eligible: [0, 2, 3, 5] }],
          totalPot: 186,
          currentBet: 40,
          cards: ["KS", "7H"],
          hand: bestHand(["KS", "7H", ...BOARD.slice(0, 4)]),
          legalActions: [
            { type: "fold" },
            { type: "call", amount: 40 },
            { type: "raise", min: 80, max: 214 },
          ],
        },
      ),
    ),
    secondsLeft: 6,
    nextHandIn: null,
  }),

  /** Hold'em with nine seats: nobody has bet, I check or bet. */
  nine: (lang) => {
    const p = samplePeople(lang);
    const seats: [SampleId, number, number][] = [
      ["ali", 200, 203],
      ["neda", 100, 101],
      ["dariush", 200, 417],
      ["hamid", 100, 78],
      ["sara", 200, 155],
      ["omid", 100, 60],
      ["leila", 200, 236],
      ["kaveh", 100, 64],
    ];
    // Seat 7 is empty: Kaveh sits at seat 8.
    const seatOf = (index: number) => (index < 7 ? index : 8);
    return {
      table: table(lang, {
        seats: [
          ...seats.slice(0, 7).map(([id, , chips]) => person(p[id], chips)),
          { kind: "empty" },
          person(p.kaveh, 64),
        ],
        sheet: {
          players: sheetPlayers(p, [
            ...seats.map(([id, boughtIn, chips], index): Line => [
              id,
              seatOf(index),
              boughtIn,
              chips,
            ]),
            ["golnar", null, 200, 86],
          ]),
          hands: pastHands(p, { hamid: 3, sara: 4, ali: 0, dariush: 2 }, LAST),
        },
      }),
      frame: frameOf(
        view(
          "holdem",
          [
            inHand(198, { committed: 5 }),
            inHand(96, { committed: 5 }),
            inHand(412, { committed: 5 }),
            inHand(77, { folded: true, committed: 1 }),
            inHand(150, { committed: 5 }),
            // Omid sat down during the hand: he gets no cards.
            null,
            inHand(231, { committed: 5 }),
            null,
            inHand(64, { folded: true }),
          ],
          {
            phase: "flop",
            button: 2,
            smallBlindSeat: 3,
            bigBlindSeat: 4,
            turn: 0,
            board: ["QD", "JD", "4C"],
            pots: [{ amount: 26, eligible: [0, 1, 2, 4, 6] }],
            totalPot: 26,
            cards: ["AD", "TD"],
            hand: bestHand(["AD", "TD", "QD", "JD", "4C"]),
            legalActions: [
              { type: "fold" },
              { type: "check" },
              { type: "bet", min: 2, max: 198 },
            ],
          },
        ),
      ),
      secondsLeft: 6,
      nextHandIn: null,
    };
  },

  /**
   * The table of nine, where two people left during the hand: Sara, who
   * is still in it, and Hamid, who folded. Their cards play on, and
   * their seats are free again.
   */
  left: (lang) => {
    const nine = POKER_MOMENTS.nine!(lang);
    const gone = [3, 4];
    return {
      ...nine,
      table: {
        ...nine.table,
        seats: nine.table.seats.map((seat, index) =>
          gone.includes(index) ? { kind: "empty" } : seat,
        ),
      },
      players: playersAt(nine.table).map(
        (player, index) => player && { ...player, left: gone.includes(index) },
      ),
    };
  },

  /** Dariush is all-in. A call takes all my chips. */
  allin: (lang) => ({
    table: tableOfSix(lang, SIX_START, null),
    frame: frameOf(
      view(
        "holdem",
        [
          inHand(174, { committed: 56 }),
          inHand(96, { folded: true, committed: 2 }),
          inHand(0, { bet: 300, committed: 356, allIn: true }),
          inHand(112, { folded: true, committed: 56 }),
          null,
          inHand(148, { folded: true, committed: 56 }),
        ],
        {
          phase: "river",
          turn: 0,
          board: BOARD,
          pots: [{ amount: 226, eligible: [0, 2] }],
          totalPot: 526,
          currentBet: 300,
          cards: ["KS", "7H"],
          hand: bestHand(["KS", "7H", ...BOARD]),
          legalActions: [{ type: "fold" }, { type: "call", amount: 174 }],
        },
      ),
    ),
    secondsLeft: 6,
    nextHandIn: null,
  }),

  /** The showdown, with a side pot. The next hand comes soon. */
  show: (lang) => {
    const { table: after, shown } = showdown(lang, 64);
    return {
      table: after,
      frame: frameOf(shown),
      secondsLeft: null,
      nextHandIn: 5,
    };
  },

  /** Between two hands: I have no chips left and may buy in again. */
  rebuy: (lang) => {
    const { table: after, shown } = showdown(lang, 124);
    return {
      table: after,
      frame: frameOf(shown),
      secondsLeft: null,
      nextHandIn: 5,
    };
  },

  /** I watch, and a seat is free. */
  sit: (lang) => {
    const { table: seen, shown } = watched(lang);
    return {
      table: seen,
      frame: frameOf(shown),
      secondsLeft: null,
      nextHandIn: 5,
    };
  },

  /** My connection was lost too long: my seat is free again. */
  away: (lang) => {
    const { table: seen, shown } = watched(lang);
    return {
      // The table says why I have no seat: I was away in this hand.
      table: {
        ...seen,
        you: {
          ...seen.you,
          left: { at: 0, why: "away", gameId: MOMENT_HAND },
        },
      },
      frame: frameOf(shown),
      secondsLeft: null,
      nextHandIn: 5,
    };
  },

  /** Pot-Limit Omaha: four cards, and a raise of the pot at most. */
  omaha: (lang) => ({
    table: tableOfSix(
      lang,
      { ali: 230, neda: 98, dariush: 356, hamid: 168, sara: 204 },
      null,
      {
        variant: "omaha",
        name: lang === "fa" ? "اوماهای جمعه" : "Pot-limit Friday",
      },
    ),
    frame: frameOf(
      view(
        "omaha",
        [
          inHand(214, { committed: 16, cardCount: 4 }),
          inHand(96, { folded: true, committed: 2 }),
          inHand(320, { bet: 20, committed: 36, cardCount: 4 }),
          inHand(132, { bet: 20, committed: 36, cardCount: 4 }),
          null,
          inHand(188, { folded: true, committed: 16 }),
        ],
        {
          phase: "flop",
          turn: 0,
          board: ["TS", "9S", "JD"],
          pots: [{ amount: 66, eligible: [0, 2, 3] }],
          totalPot: 106,
          currentBet: 20,
          cards: ["AS", "KS", "QH", "JH"],
          hand: bestOmahaHand(["AS", "KS", "QH", "JH"], ["TS", "9S", "JD"]),
          legalActions: [
            { type: "fold" },
            { type: "call", amount: 20 },
            { type: "raise", min: 40, max: 146 },
          ],
        },
      ),
    ),
    secondsLeft: 6,
    nextHandIn: null,
  }),

  /** Five-Card Draw: I choose the cards to change. */
  draw: (lang) => ({
    table: tableOfSix(
      lang,
      { ali: 230, neda: 98, dariush: 356, hamid: 168, sara: 204 },
      null,
      {
        variant: "five-card-draw",
        name: lang === "fa" ? "پنج‌کارتیِ قدیمی" : "Old-school Draw",
      },
    ),
    frame: frameOf(
      view(
        "five-card-draw",
        [
          inHand(224, { committed: 6, cardCount: 5 }),
          inHand(98, { folded: true }),
          inHand(350, { committed: 6, cardCount: 5, drew: 1 }),
          inHand(162, { committed: 6, cardCount: 5, drew: 3 }),
          null,
          inHand(198, { committed: 6, cardCount: 5, drew: 0 }),
        ],
        {
          phase: "draw",
          turn: 0,
          pots: [{ amount: 24, eligible: [0, 2, 3, 5] }],
          totalPot: 24,
          cards: ["9S", "9D", "KH", "7C", "3D"],
          hand: bestHand(["9S", "9D", "KH", "7C", "3D"]),
          legalActions: [{ type: "draw", max: 5 }],
        },
      ),
    ),
    secondsLeft: 6,
    nextHandIn: null,
  }),

  // Not in the design, from here on.

  /** My own table before the first hand: I may seat bots and start. */
  before: (lang) => {
    const p = samplePeople(lang);
    return {
      table: table(lang, {
        host: p.ali,
        botsAllowed: true,
        status: "waiting",
        watchers: [],
        seats: [
          person(p.ali, BUY_IN),
          { kind: "bot", standsInFor: null, chips: BUY_IN },
          person(p.dariush, BUY_IN),
          { kind: "empty" },
          { kind: "empty" },
          { kind: "empty" },
        ],
        sheet: {
          players: [
            ...sheetPlayers(p, [
              ["ali", 0, BUY_IN, BUY_IN],
              ["dariush", 2, BUY_IN, BUY_IN],
            ]),
            {
              user: null,
              seat: null,
              buyIns: 1,
              boughtIn: BUY_IN,
              chips: BUY_IN,
              leftWith: 0,
              net: 0,
            },
          ],
          hands: [],
        },
        you: {
          seat: 0,
          isHost: true,
          canSit: false,
          canStart: true,
          canInvite: true,
          canArrange: false,
          invited: null,
          left: null,
        },
      }),
      frame: null,
      secondsLeft: null,
      nextHandIn: null,
    };
  },

  /** My time ran out: the game checked for me, and Dariush must act. */
  late: (lang) => {
    const made = POKER_MOMENTS.nine!(lang);
    return {
      ...made,
      frame: made.frame && {
        ...made.frame,
        view: { ...made.frame.view, turn: 1, legalActions: [] },
        said: {
          type: "acted",
          seat: 0,
          action: "check",
          added: 0,
          bet: 0,
          allIn: false,
        },
      },
      secondsLeft: null,
      timedOut: { seat: 0, did: "check" },
    };
  },

  /** Another player lost the connection: the seat is kept for a while. */
  lost: (lang) => {
    const made = POKER_MOMENTS.play!(lang);
    const sara = samplePeople(lang).sara;
    return {
      ...made,
      table: {
        ...made.table,
        seats: made.table.seats.map((seat) =>
          seat.kind === "person" && seat.user.id === sara.id
            ? { ...seat, connected: false }
            : seat,
        ),
      },
      notice: { kind: "away", name: sara.name, seconds: 96 },
    };
  },

  /**
   * The table waits: Dariush holds more chips than a hand can take. The
   * next hand starts when he has left with them. The bots lost them.
   */
  stopped: (lang) => {
    const made = afterOneHand(lang);
    const dariush = samplePeople(lang).dariush;
    const chips = POKER_MAX_STACK + BUY_IN;
    return {
      ...made,
      table: {
        ...made.table,
        stopped: { why: "stack_limit", seats: [2] },
        seats: made.table.seats.map((seat) =>
          seat.kind === "person" && seat.user.id === dariush.id
            ? { ...seat, chips }
            : seat,
        ),
        sheet: made.table.sheet && {
          ...made.table.sheet,
          players: made.table.sheet.players.map((line) =>
            line.user?.id === dariush.id
              ? { ...line, chips, net: POKER_MAX_STACK }
              : line.user === null
                ? {
                    ...line,
                    buyIns: POKER_MAX_STACK / BUY_IN + 1,
                    boughtIn: chips,
                    net: -POKER_MAX_STACK,
                  }
                : line,
          ),
        },
        you: { ...made.table.you, canStart: false },
      },
    };
  },

  /** The next hand did not start for a fault of the server. I am the host. */
  failed: (lang) => {
    const made = afterOneHand(lang);
    return {
      ...made,
      table: { ...made.table, stopped: { why: "failed", seats: [] } },
    };
  },

  /** My own connection is lost. The page tries again. */
  offline: (lang) => ({
    ...POKER_MOMENTS.play!(lang),
    notice: { kind: "offline" },
  }),
};

/** The table of `before` after its first hand: it waits again. */
function afterOneHand(lang: Lang): PokerMoment {
  const made = POKER_MOMENTS.before!(lang);
  return {
    ...made,
    table: {
      ...made.table,
      sheet: made.table.sheet && {
        ...made.table.sheet,
        hands: pastHands(samplePeople(lang), { dariush: 2 }, [
          [1, "dariush", 6, null],
        ]),
      },
    },
  };
}

/**
 * A table with this many seats, all taken, on the flop: the seat after
 * mine has the button and I must act. For a look at every size of table.
 */
function tableOf(seats: number): (lang: Lang) => PokerMoment {
  const ids: SampleId[] = [
    "ali",
    "neda",
    "dariush",
    "hamid",
    "sara",
    "omid",
    "leila",
    "kaveh",
    "golnar",
  ];
  return (lang) => {
    const p = samplePeople(lang);
    const at = ids.slice(0, seats);
    // Everyone put 4 chips in before the flop. Two players bet 6 on it.
    const bets = at.map((_, seat) => (seat === 1 || seat === 2 ? 6 : 0));
    const pot = 4 * seats;
    return {
      table: table(lang, {
        seats: at.map((id) => person(p[id], BUY_IN)),
        sheet: {
          players: sheetPlayers(
            p,
            at.map((id, seat): Line => [id, seat, BUY_IN, BUY_IN]),
          ),
          hands: [],
        },
        watchers: [],
      }),
      frame: frameOf(
        view(
          "holdem",
          at.map((_, seat) =>
            inHand(BUY_IN - 4 - bets[seat]!, {
              bet: bets[seat]!,
              committed: 4 + bets[seat]!,
            }),
          ),
          {
            phase: "flop",
            button: 1 % seats,
            smallBlindSeat: seats === 2 ? 1 : 2 % seats,
            bigBlindSeat: seats === 2 ? 0 : 3 % seats,
            turn: 0,
            board: ["QD", "JD", "4C"],
            pots: [{ amount: pot, eligible: at.map((_, seat) => seat) }],
            totalPot: pot + 12,
            currentBet: 6,
            cards: ["AD", "TD"],
            hand: bestHand(["AD", "TD", "QD", "JD", "4C"]),
            legalActions: [
              { type: "fold" },
              { type: "call", amount: 6 },
              { type: "raise", min: 12, max: BUY_IN - 4 },
            ],
          },
        ),
      ),
      secondsLeft: null,
      nextHandIn: null,
    };
  };
}
for (const seats of [2, 3, 4, 5, 7, 8]) {
  POKER_MOMENTS[`seats-${seats}`] = tableOf(seats);
}

/** The chat of the sample poker table: two lines and one note. */
export function samplePokerChat(lang: Lang): ChatLine[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  return [
    {
      kind: "message",
      message: {
        id: "p1",
        from: p.dariush,
        text: fa ? "آهسته و پیوسته." : "Slow and steady.",
        at: 0,
      },
    },
    {
      kind: "message",
      message: {
        id: "p2",
        from: p.sara,
        text: fa
          ? "هر وقت این رو می‌گی، بعدش ریز می‌کنی."
          : "You always say that before you raise.",
        at: 0,
      },
    },
    {
      kind: "note",
      id: "pn",
      text: fa ? "بهروز به تماشاچی‌ها اضافه شد." : "Behrouz is watching now.",
    },
  ];
}
