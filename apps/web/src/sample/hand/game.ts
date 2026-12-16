import {
  shelem,
  type Card,
  type HokmState,
  type Seat,
  type ShelemAction,
  type ShelemState,
} from "@charbarg/engine";
import { sampleHistory, sampleHokmState } from "../hokm.ts";
import { sampleShelemDeal } from "../shelem/game.ts";

/*
 * The hands of the sample pages under /sample/hand: 13 cards (Hokm),
 * 12 cards (Shelem) and 8 cards, each when I lead and when I must
 * follow a suit. They are states the real rules can be in, and the
 * sample game plays on from them.
 *
 * Seat 0 is me. The seat after me sits on my right.
 */

/** The 13 cards of each seat. Mine have four suits and two tens. */
const HANDS_13: Card[][] = [
  // prettier-ignore
  ["AS", "KS", "9S", "4S", "QH", "TH", "5H", "AC", "TC", "7C", "JD", "6D", "3D"],
  // prettier-ignore
  ["QS", "TS", "6S", "2S", "AH", "9H", "4H", "KC", "9C", "5C", "AD", "8D", "4D"],
  // prettier-ignore
  ["JS", "7S", "3S", "KH", "8H", "3H", "QC", "8C", "3C", "2C", "KD", "9D", "2D"],
  // prettier-ignore
  ["8S", "5S", "JH", "7H", "6H", "2H", "JC", "6C", "4C", "QD", "TD", "7D", "5D"],
];

/**
 * Hokm with 13 cards: the eighth hand. I am the Hakem, spades are
 * trump, and I lead the first card. Every card may be played.
 */
export function sampleHand13Lead(): HokmState {
  const history = sampleHistory(7);
  return {
    ...sampleHokmState(),
    handNumber: 8,
    hakem: 0,
    trump: "S",
    turn: 0,
    hands: HANDS_13.map((hand) => [...hand]),
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0],
    score: history.at(-1)!.score,
    history,
  };
}

/**
 * Hokm with 13 cards: the tenth hand. Babak is the Hakem and led a
 * club. Three clubs lie on the table, and I must follow with one of my
 * three clubs. My ten other cards are dimmed.
 */
export function sampleHand13Follow(): HokmState {
  const trick: { seat: Seat; card: Card }[] = [
    { seat: 1, card: "9C" },
    { seat: 2, card: "QC" },
    { seat: 3, card: "JC" },
  ];
  const played = trick.map((play) => play.card);
  return {
    ...sampleHokmState(),
    hands: HANDS_13.map((hand) =>
      hand.filter((card) => !played.includes(card)),
    ),
    trick,
    completedTricks: [],
    tricksWon: [0, 0],
  };
}

/**
 * Hokm with 8 cards: the hand of the design, before the three clubs
 * were played. The table is empty and I lead.
 */
export function sampleHand8Lead(): HokmState {
  const state = sampleHokmState();
  return {
    ...state,
    // The three cards on the table are back with their players.
    hands: state.hands.map((hand, seat) => [
      ...hand,
      ...state.trick
        .filter((play) => play.seat === seat)
        .map((play) => play.card),
    ]),
    trick: [],
  };
}

/** Hokm with 8 cards: the hand of the design. I must follow clubs. */
export const sampleHand8Follow = sampleHokmState;

/**
 * Shelem with 12 cards: Roya won the bidding with 100, put 4 cards down
 * and led the king of spades. Spades are trump. Kaveh and Farhad
 * played, and I must follow with one of my three spades.
 */
export function sampleHand12Follow(): ShelemState {
  const moves: [Seat, ShelemAction][] = [
    [1, { type: "bid", bid: 100 }],
    [2, { type: "pass" }],
    [3, { type: "pass" }],
    [0, { type: "pass" }],
    [1, { type: "discard", cards: ["2H", "2C", "8D", "QD"] }],
    [1, { type: "playCard", card: "KS" }],
    [2, { type: "playCard", card: "2D" }],
    [3, { type: "playCard", card: "3S" }],
  ];
  return moves.reduce(
    (now, [seat, action]) => shelem.apply(now, seat, action).state,
    sampleShelemDeal(),
  );
}
