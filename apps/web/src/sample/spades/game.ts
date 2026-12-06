import {
  scoreSpadesHand,
  seedRng,
  spades,
  type Card,
  type Seat,
  type SpadesAction,
  type SpadesBid,
  type SpadesHandSummary,
  type SpadesState,
  type SpadesTypes,
} from "@charbarg/engine";
import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import type { Lang } from "../../i18n/format.ts";
import type { ChatLine } from "../../screens/table/Chat.tsx";
import { sampleTables } from "../lobby.ts";
import { samplePeople } from "../people.ts";
import type { SampleStep } from "../sampleGame.ts";

/*
 * The sample Spades table: the same people, cards and numbers as in the
 * approved design. Every state after the deal is made with the real rules
 * of @charbarg/engine, so it is a state the server could be in.
 *
 * Seat 0 is me (Ali). Saman (seat 1) plays after me and sits on my right,
 * Nasrin (seat 2) is my partner, a bot (seat 3) sits on my left.
 */

/** One finished hand: the bid and the tricks of each seat. */
export type PastSpadesHand = [bids: SpadesBid[], tricksWon: number[]];

/** The four hands before this one. Team 0 has 204, team 1 has 185. */
const PAST: PastSpadesHand[] = [
  [
    [3, 3, 3, 2],
    [4, 3, 3, 3],
  ],
  [
    [4, 2, 4, 2],
    [3, 3, 4, 3],
  ],
  [
    [5, 3, "nil", 3],
    [6, 4, 0, 3],
  ],
  [
    [4, 2, 3, 1],
    [5, 2, 4, 2],
  ],
];

/**
 * The lines of the first `count` hands of the sample match, and then of
 * the hands in `more`, scored by the rules. The deal goes on by one seat.
 */
export function sampleSpadesHistory(
  count = PAST.length,
  more: readonly PastSpadesHand[] = [],
): SpadesHandSummary[] {
  const score: [number, number] = [0, 0];
  let bags: [number, number] = [0, 0];
  return [...PAST.slice(0, count), ...more].map(([bids, tricksWon], at) => {
    const hand = scoreSpadesHand({ bids, tricksWon, bags });
    score[0] += hand.points[0];
    score[1] += hand.points[1];
    bags = hand.bags;
    return {
      handNumber: at + 1,
      dealer: (at + 1) % 4,
      bids,
      tricksWon,
      ...hand,
      score: [score[0], score[1]],
    };
  });
}

/** The cards of the sample hand, for each seat, in the order dealt. */
const HANDS: Card[][] = [
  // prettier-ignore
  ["AS", "KS", "8S", "4S", "KH", "9H", "3H", "AD", "QD", "7D", "2D", "JC", "6C"],
  // prettier-ignore
  ["QS", "JS", "TS", "6S", "4H", "KD", "6D", "3D", "AC", "KC", "QC", "TC", "9C"],
  // prettier-ignore
  ["9S", "3S", "2S", "AH", "QH", "TD", "5D", "8C", "7C", "5C", "4C", "3C", "2C"],
  // prettier-ignore
  ["7S", "5S", "JH", "TH", "8H", "7H", "6H", "5H", "2H", "JD", "9D", "8D", "4D"],
];

/** A hand of the sample match, right after the deal, after `past` hands. */
function dealt(past: number): SpadesState {
  const history = sampleSpadesHistory(past);
  const last = history.at(-1);
  const score = last?.score ?? [0, 0];
  const dealer = (past + 1) % 4;
  return {
    rng: seedRng("charbarg sample spades"),
    phase: "bidding",
    handNumber: past + 1,
    dealer,
    turn: (dealer + 1) % 4,
    hands: HANDS.map((hand) => [...hand]),
    // A team that is 100 or more behind gets its cards face down.
    looked: [0, 1, 2, 3].map((seat) => {
      const team = seat % 2;
      return score[1 - team]! - score[team]! < 100;
    }),
    bids: [null, null, null, null],
    spadesBroken: false,
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0, 0, 0],
    score,
    bags: last?.bags ?? [0, 0],
    history,
  };
}

type Move = [seat: Seat, action: SpadesAction];
const bid = (seat: Seat, amount: SpadesBid): Move => [
  seat,
  { type: "bid", bid: amount },
];
const play = (seat: Seat, card: Card): Move => [
  seat,
  { type: "playCard", card },
];

function after(state: SpadesState, moves: readonly Move[]): SpadesState {
  return moves.reduce(
    (now, [seat, action]) => spades.apply(now, seat, action).state,
    state,
  );
}

/** The fifth hand: Nasrin bid 3, the bot bid 2, and I bid now. */
export function sampleSpadesBidding(): SpadesState {
  return after(dealt(PAST.length), [bid(2, 3), bid(3, 2)]);
}

/**
 * The third hand: my team is 112 points behind, so my cards lie face
 * down. I bid first: I look at my cards, or I bid Blind Nil.
 */
export function sampleSpadesBlind(): SpadesState {
  return dealt(2);
}

/** I won the first trick. I lead, and spades are not broken. */
export function sampleSpadesLead(): SpadesState {
  return after(sampleSpadesBidding(), [
    bid(0, 4),
    bid(1, 4),
    ...[play(2, "5D"), play(3, "9D"), play(0, "AD"), play(1, "6D")],
  ]);
}

/**
 * The middle of the hand of the design: six tricks are over, spades are
 * broken, and two hearts lie on the table. I must follow.
 */
export function sampleSpadesPlay(): SpadesState {
  return after(sampleSpadesLead(), [
    ...[play(0, "6C"), play(1, "AC"), play(2, "4C"), play(3, "5S")],
    ...[play(3, "7S"), play(0, "AS"), play(1, "6S"), play(2, "3S")],
    ...[play(0, "2D"), play(1, "KD"), play(2, "TD"), play(3, "JD")],
    ...[play(1, "JS"), play(2, "9S"), play(3, "2H"), play(0, "4S")],
    ...[play(1, "4H"), play(2, "AH"), play(3, "6H"), play(0, "3H")],
    ...[play(2, "QH"), play(3, "5H")],
  ]);
}

/** A step of a sample game that starts from `state`. */
export function sampleSpadesStep(
  state: SpadesState,
  id = "sample-spades",
): SampleStep<SpadesTypes> {
  return { id, state, seq: 0, events: [], now: Date.now() };
}

/** The id of the sample Spades table in the middle of a hand. */
export const SPADES_TABLE_ID = "play";

/** The Spades table of the design: Spades after dinner, with one bot. */
export function sampleSpadesTable(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  const seat = (user: (typeof p)["ali"]): SeatInfo => ({
    kind: "person",
    user,
    guest: false,
    connected: true,
    keptUntil: null,
    chips: null,
  });
  return {
    ...sampleTables(lang)[0]!,
    id: SPADES_TABLE_ID,
    game: "spades",
    name: lang === "fa" ? "اسپیدزِ بعد از شام" : "Spades after dinner",
    host: p.nasrin,
    visibility: "open",
    botsAllowed: true,
    voice: true,
    turnSeconds: 20,
    stake: 1000,
    status: "playing",
    options: {},
    seats: [
      seat(p.ali),
      seat(p.saman),
      seat(p.nasrin),
      { kind: "bot", standsInFor: null, chips: null },
    ],
    watchers: [p.omid],
    you: {
      seat: 0,
      isHost: false,
      canSit: false,
      canStart: false,
      canInvite: true,
      canArrange: false,
      invited: null,
      left: null,
    },
  };
}

/** The chat of the sample Spades table: two lines and one note. */
export function sampleSpadesChat(lang: Lang): ChatLine[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  return [
    {
      kind: "message",
      message: {
        id: "c1",
        from: p.saman,
        text: fa ? "کی پیک رو باز کرد؟" : "Who broke spades already?",
        at: 0,
      },
    },
    {
      kind: "message",
      message: {
        id: "c2",
        from: p.nasrin,
        text: fa
          ? "من که نه. مال خودم رو نگه داشته‌ام."
          : "Not me. I am keeping mine.",
        at: 0,
      },
    },
    {
      kind: "note",
      id: "n1",
      text: fa ? "امید به تماشاچی‌ها اضافه شد." : "Omid is watching now.",
    },
  ];
}
