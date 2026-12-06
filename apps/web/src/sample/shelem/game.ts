import {
  seedRng,
  shelem,
  teamOf,
  type Card,
  type Seat,
  type ShelemAction,
  type ShelemBid,
  type ShelemHandSummary,
  type ShelemState,
  type ShelemTypes,
  type Suit,
} from "@charbarg/engine";
import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import type { Lang } from "../../i18n/format.ts";
import type { ChatLine } from "../../screens/table/Chat.tsx";
import { samplePeople } from "../people.ts";
import { sampleTables } from "../lobby.ts";
import type { SampleStep } from "../sampleGame.ts";

/*
 * The sample Shelem table: the same people, cards and numbers as in the
 * approved design. Every state after the deal is made with the real rules
 * of @charbarg/engine, so it is a state the server could be in.
 *
 * Seat 0 is me (Ali). Roya (seat 1) plays after me and sits on my right,
 * Kaveh (seat 2) is my partner, Farhad (seat 3) sits on my left.
 */

/** One finished hand: declarer, bid, trump, points made and points scored. */
export type PastShelemHand = [
  declarer: Seat,
  bid: ShelemBid,
  trump: Suit,
  made: [number, number],
  points: [number, number],
];

/** The five hands before this one. Team 0 has 480, team 1 has 130. */
const PAST: PastShelemHand[] = [
  [2, 100, "S", [110, 55], [110, 55]],
  [3, 110, "D", [40, 125], [40, 125]],
  [0, 115, "H", [120, 45], [120, 45]],
  [1, 120, "C", [70, 95], [70, -120]],
  [2, 105, "S", [140, 25], [140, 25]],
];

/** The dealer of a hand of the sample match. The deal goes on by one seat. */
const dealerOf = (handNumber: number): Seat => (handNumber + 2) % 4;

/** The lines of the past hands of the sample match, and then of `more`. */
export function sampleShelemHistory(
  more: readonly PastShelemHand[] = [],
): ShelemHandSummary[] {
  const score: [number, number] = [0, 0];
  return [...PAST, ...more].map(([declarer, bid, trump, made, points], at) => {
    score[0] += points[0];
    score[1] += points[1];
    return {
      handNumber: at + 1,
      dealer: dealerOf(at + 1),
      redeals: 0,
      declarer,
      bid,
      trump,
      made,
      success: points[teamOf(declarer)] > 0,
      points,
      score: [score[0], score[1]],
    };
  });
}

/** The four cards nobody got. They come to me when I win the bidding. */
export const SAMPLE_WIDOW: Card[] = ["7H", "6S", "2C", "KD"];
/** The four cards I put down in the sample. */
export const SAMPLE_DISCARD: Card[] = ["5C", "2C", "TD", "3D"];

/** The sixth hand, right after the deal. I am the dealer, Roya calls first. */
export function sampleShelemDeal(): ShelemState {
  return {
    rng: seedRng("charbarg sample shelem"),
    options: { strictMode: false, triplePenalty: true },
    phase: "bidding",
    handNumber: PAST.length + 1,
    dealer: dealerOf(PAST.length + 1),
    redeals: 0,
    turn: 1,
    hands: [
      // prettier-ignore
      ["AH", "TH", "QH", "9H", "5H", "AS", "JS", "4S", "KC", "5C", "TD", "3D"],
      // prettier-ignore
      ["2H", "6H", "KH", "KS", "TS", "8S", "2S", "QC", "TC", "9C", "QD", "8D"],
      // prettier-ignore
      ["JH", "8H", "4H", "3H", "AC", "JC", "8C", "AD", "JD", "9D", "7D", "2D"],
      // prettier-ignore
      ["QS", "9S", "7S", "5S", "3S", "7C", "6C", "4C", "3C", "6D", "5D", "4D"],
    ],
    widow: [...SAMPLE_WIDOW],
    discard: [],
    bidding: [],
    declarer: null,
    bid: null,
    trump: null,
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0],
    trickPoints: [0, 0],
    score: sampleShelemHistory().at(-1)!.score,
    history: sampleShelemHistory(),
  };
}

type Move = [seat: Seat, action: ShelemAction];
const bid = (seat: Seat, points: ShelemBid): Move => [
  seat,
  { type: "bid", bid: points },
];
const pass = (seat: Seat): Move => [seat, { type: "pass" }];
const play = (seat: Seat, card: Card): Move => [
  seat,
  { type: "playCard", card },
];

function after(state: ShelemState, moves: readonly Move[]): ShelemState {
  return moves.reduce(
    (now, [seat, action]) => shelem.apply(now, seat, action).state,
    state,
  );
}

/** The bidding of the design: the highest call is 115 by Roya. I call now. */
export function sampleShelemBidding(): ShelemState {
  return after(sampleShelemDeal(), [
    bid(1, 100),
    bid(2, 105),
    pass(3),
    bid(0, 110),
    bid(1, 115),
    pass(2),
  ]);
}

/**
 * The sixth hand, with no bid yet: Roya and Kaveh passed, and Farhad
 * calls. I am the dealer and would call last. If Farhad passes too, the
 * cards are dealt again, and I am not asked.
 */
export function sampleShelemLastCall(): ShelemState {
  return after(sampleShelemDeal(), [pass(1), pass(2)]);
}

/** I won the bidding with `points` and hold 16 cards. I must put 4 down. */
export function sampleShelemWidow(points: ShelemBid = 120): ShelemState {
  return after(sampleShelemBidding(), [bid(0, points), pass(1)]);
}

/** I put 4 cards down. My first card will make the trump. */
export function sampleShelemLead(): ShelemState {
  return after(sampleShelemWidow(), [
    [0, { type: "discard", cards: SAMPLE_DISCARD }],
  ]);
}

/**
 * The middle of the hand of the design: six tricks are over, we made 60
 * and they made 25. Three clubs lie on the table and I must follow.
 */
export function sampleShelemPlay(): ShelemState {
  return after(sampleShelemLead(), [
    ...[play(0, "AH"), play(1, "2H"), play(2, "3H"), play(3, "6D")],
    ...[play(0, "AS"), play(1, "2S"), play(2, "AD"), play(3, "3S")],
    ...[play(0, "4S"), play(1, "TS"), play(2, "2D"), play(3, "QS")],
    ...[play(3, "7S"), play(0, "6S"), play(1, "8S"), play(2, "4H")],
    ...[play(2, "JH"), play(3, "3C"), play(0, "TH"), play(1, "6H")],
    ...[play(2, "8H"), play(3, "5D"), play(0, "7H"), play(1, "KH")],
    ...[play(1, "TC"), play(2, "AC"), play(3, "4C")],
  ]);
}

/** A step of a sample game that starts from `state`. */
export function sampleShelemStep(
  state: ShelemState,
  id = "sample-shelem",
): SampleStep<ShelemTypes> {
  return { id, state, seq: 0, events: [], now: Date.now() };
}

/** The id of the sample Shelem table in the middle of a hand. */
export const SHELEM_TABLE_ID = "play";

/** The Shelem table of the design: Kaveh’s Shelem, in the middle of a match. */
export function sampleShelemTable(lang: Lang): TableInfo {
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
    id: SHELEM_TABLE_ID,
    game: "shelem",
    name: lang === "fa" ? "شلمِ کاوه" : "Kaveh’s Shelem",
    host: p.kaveh,
    visibility: "open",
    botsAllowed: false,
    voice: true,
    turnSeconds: 20,
    stake: 3000,
    status: "playing",
    options: { strictMode: false, triplePenalty: true },
    seats: [seat(p.ali), seat(p.roya), seat(p.kaveh), seat(p.farhad)],
    watchers: [p.pari],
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

/** The chat of the sample Shelem table: two lines and one note. */
export function sampleShelemChat(lang: Lang): ChatLine[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  return [
    {
      kind: "message",
      message: {
        id: "c1",
        from: p.kaveh,
        text: fa ? "۱۲۰؟ دل داری‌ها!" : "A hundred and twenty? You are brave.",
        at: 0,
      },
    },
    {
      kind: "message",
      message: {
        id: "c2",
        from: p.roya,
        text: fa ? "حالا می‌بینیم." : "We will see about that.",
        at: 0,
      },
    },
    {
      kind: "note",
      id: "n1",
      text: fa ? "پری به تماشاچی‌ها اضافه شد." : "Pari is watching now.",
    },
  ];
}
