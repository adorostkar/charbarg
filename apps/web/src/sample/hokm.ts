import {
  createRng,
  hokm,
  hokmBot,
  seedRng,
  standardDeck,
  type Card,
  type HokmAction,
  type HokmEvent,
  type HokmHandSummary,
  type HokmState,
  type Seat,
  type Suit,
} from "@charbarg/engine";
import type {
  ChatMessage,
  ReactionServerMessage,
  Reaction,
} from "@charbarg/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Lang } from "../i18n/format.ts";
import type { ChatLine } from "../screens/table/Chat.tsx";
import type { HokmGameMessage } from "../screens/table/hokmTable.ts";
import { samplePeople } from "./people.ts";

/*
 * A sample Hokm game, run by the real rules of @charbarg/engine in the
 * browser. It gives the table screen the same messages the server will
 * send: a view for my seat, the events of each step, and the turn with its
 * deadline. The three other players are the engine's bot.
 *
 * It starts in the middle of the hand that the approved design shows, or
 * from the search for the first Hakem.
 */

/** My seat in the sample game. Seat 1 (Babak) plays after me. */
const ME: Seat = 0;

/** The nine hands before this one: Hakem, trump, tricks for team 0 and 1. */
const PAST: PastHand[] = [
  [2, "S", [7, 4]],
  [2, "D", [5, 7]],
  [3, "C", [2, 7]],
  [3, "H", [6, 7]],
  [3, "S", [7, 5]],
  [0, "D", [7, 3]],
  [0, "H", [7, 6]],
  [0, "C", [4, 7]],
  [1, "S", [5, 7]],
];

/** One hand for the score sheet: Hakem, trump, tricks for team 0 and 1. */
export type PastHand = [hakem: Seat, trump: Suit, tricks: [number, number]];

/**
 * The lines of the first `count` hands of the sample match, and then of
 * the hands in `more`. A hand won 7 to 0 counts as the rules say.
 */
export function sampleHistory(
  count = PAST.length,
  more: readonly PastHand[] = [],
): HokmHandSummary[] {
  const score: [number, number] = [0, 0];
  return [...PAST.slice(0, count), ...more].map(
    ([hakem, trump, tricksWon], index) => {
      const winner = tricksWon[0] > tricksWon[1] ? 0 : 1;
      const kot =
        Math.min(...tricksWon) > 0
          ? "none"
          : winner === hakem % 2
            ? "kot"
            : "hakemKot";
      const points = kot === "none" ? 1 : kot === "kot" ? 2 : 3;
      score[winner] += points;
      return {
        handNumber: index + 1,
        hakem,
        trump,
        tricksWon,
        winner,
        kot,
        points,
        score: [score[0], score[1]],
      };
    },
  );
}

/** The tenth hand, five tricks in, with three cards on the table. */
export function sampleHokmState(): HokmState {
  return {
    rng: seedRng("charbarg sample table"),
    phase: "play",
    handNumber: 10,
    hakem: 1,
    trump: "H",
    turn: ME,
    // In the order dealt. The screen sorts my hand for me.
    hands: [
      ["7C", "QH", "KS", "6D", "AC", "5H", "JD", "9S"],
      ["QS", "4S", "AH", "9H", "JC", "KD", "8D"],
      ["AS", "7S", "KH", "3H", "5C", "QD", "9D"],
      ["JS", "6S", "JH", "8H", "9C", "AD", "3D"],
    ],
    stock: [],
    trick: [
      { seat: 1, card: "TC" },
      { seat: 2, card: "KC" },
      { seat: 3, card: "4C" },
    ],
    completedTricks: [
      {
        winner: 2,
        plays: [
          { seat: 1, card: "5S" },
          { seat: 2, card: "TS" },
          { seat: 3, card: "8S" },
          { seat: 0, card: "3S" },
        ],
      },
      {
        winner: 0,
        plays: [
          { seat: 2, card: "7D" },
          { seat: 3, card: "5D" },
          { seat: 0, card: "TD" },
          { seat: 1, card: "2D" },
        ],
      },
      {
        winner: 2,
        plays: [
          { seat: 0, card: "6C" },
          { seat: 1, card: "3C" },
          { seat: 2, card: "QC" },
          { seat: 3, card: "8C" },
        ],
      },
      {
        winner: 3,
        plays: [
          { seat: 2, card: "2H" },
          { seat: 3, card: "TH" },
          { seat: 0, card: "4H" },
          { seat: 1, card: "7H" },
        ],
      },
      {
        winner: 1,
        plays: [
          { seat: 3, card: "2S" },
          { seat: 0, card: "4D" },
          { seat: 1, card: "6H" },
          { seat: 2, card: "2C" },
        ],
      },
    ],
    tricksWon: [3, 2],
    score: [4, 5],
    history: sampleHistory(),
  };
}

/**
 * The first hand of a match, right after the first Hakem is found: every
 * seat has 5 cards and the Hakem must choose the trump. `mine` are my
 * five cards.
 */
export function sampleFirstHand(hakem: Seat, mine: readonly Card[]): HokmState {
  const rest = standardDeck().filter((card) => !mine.includes(card));
  return {
    rng: seedRng("charbarg sample table"),
    phase: "chooseTrump",
    handNumber: 1,
    hakem,
    trump: null,
    turn: hakem,
    hands: [[...mine], rest.slice(0, 5), rest.slice(5, 10), rest.slice(10, 15)],
    stock: rest.slice(15),
    trick: [],
    completedTricks: [],
    tricksWon: [0, 0],
    score: [0, 0],
    history: [],
  };
}

/** One step of a sample game: the state, and the message it gives me. */
export interface SampleGame {
  /** Each game of a visit has its own id. */
  id: string;
  state: HokmState;
  seq: number;
  events: HokmEvent[];
  /** When this step happened, by the clock of the "server". */
  now: number;
}

/** The sample game of the approved design: in the middle of a hand. */
export function sampleGameInPlay(): SampleGame {
  return {
    id: "sample-game",
    state: sampleHokmState(),
    seq: 0,
    events: [],
    now: Date.now(),
  };
}

/** A new game, from the search for the first Hakem. */
export function sampleNewGame(id: string, seed: string): SampleGame {
  const step = hokm.create({ seatCount: 4, options: {}, seed });
  return { id, ...step, seq: 0, now: Date.now() };
}

/** The message the server would send to my seat for this step. */
export function sampleMessage(
  game: SampleGame,
  turnSeconds: number | null,
): HokmGameMessage {
  return {
    type: "game",
    gameId: game.id,
    seq: game.seq,
    // The game seats are the table seats, in the same order.
    seatMap: [0, 1, 2, 3],
    players: [],
    timedOut: [],
    view: hokm.view(game.state, ME),
    events: game.events,
    turn: hokm.seatsToAct(game.state).map((seat) => ({
      seat,
      deadline: turnSeconds === null ? null : game.now + turnSeconds * 1000,
    })),
    now: game.now,
  };
}

/** How long a bot takes to play, in milliseconds. */
const BOT_MS = 900;

/**
 * Runs a sample game. `act` plays my action, as the server would after it
 * got an `action` message. A bot plays for the others. When my time runs
 * out, the safe action of the rules is played for me.
 *
 * `first` is the game to start with, or `null` for a table where no game
 * is in play yet. `begin` starts a new game there.
 */
export function useSampleHokm(
  turnSeconds: number | null,
  first: () => SampleGame | null,
): {
  message: HokmGameMessage | null;
  act: (action: HokmAction) => void;
  begin: (seed: string) => void;
  /** Put the game away: no game is in play any more. */
  clear: () => void;
} {
  const [game, setGame] = useState<SampleGame | null>(first);
  const [started, setStarted] = useState(0);

  const play = useCallback(
    (seat: Seat, pick: (state: HokmState) => HokmAction) => {
      setGame((old) => {
        // A late timer may find that the game has moved on. Then do nothing.
        if (!old || !hokm.seatsToAct(old.state).includes(seat)) return old;
        try {
          const step = hokm.apply(old.state, seat, pick(old.state));
          return { ...old, ...step, seq: old.seq + 1, now: Date.now() };
        } catch {
          return old;
        }
      });
    },
    [],
  );

  useEffect(() => {
    if (!game) return;
    const [seat] = hokm.seatsToAct(game.state);
    if (seat === undefined) return;
    const byRules = (state: HokmState) => hokm.defaultAction(state, seat);
    if (seat !== ME) {
      const byBot = (state: HokmState) =>
        hokmBot(hokm.view(state, seat), createRng(state.rng));
      const timer = setTimeout(() => play(seat, byBot), BOT_MS);
      return () => clearTimeout(timer);
    }
    if (turnSeconds === null) return;
    const timer = setTimeout(() => play(seat, byRules), turnSeconds * 1000);
    return () => clearTimeout(timer);
  }, [game, turnSeconds, play]);

  const message = useMemo(
    () => (game ? sampleMessage(game, turnSeconds) : null),
    [game, turnSeconds],
  );
  const act = useCallback(
    (action: HokmAction) => play(ME, () => action),
    [play],
  );
  const begin = (seed: string) => {
    setStarted(started + 1);
    setGame(sampleNewGame(`sample-game-${started + 1}`, seed));
  };
  return { message, act, begin, clear: () => setGame(null) };
}

/** The chat of the sample table: three lines and one note. */
export function sampleChat(lang: Lang): ChatLine[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  const line = (
    id: string,
    from: ChatMessage["from"],
    text: string,
  ): ChatLine => ({
    kind: "message",
    message: { id, from, text, at: 0 },
  });
  return [
    line(
      "c1",
      p.shirin,
      fa
        ? "باز هم گشنیز؟ انگار چیز دیگه‌ای تو دستت نیست."
        : "Clubs again? Looks like you have nothing else.",
    ),
    line(
      "c2",
      p.babak,
      fa
        ? "حاکمم، هر چی دلم بخواد بازی می‌کنم."
        : "I am the Hakem. I play what I like.",
    ),
    {
      kind: "note",
      id: "n1",
      text: fa ? "پری به تماشاچی‌ها اضافه شد." : "Pari is watching now.",
    },
    line(
      "c3",
      p.mina,
      fa
        ? "علی نوبت توئه، پیر شدیم."
        : "Ali, your turn. We are getting old here.",
    ),
  ];
}

/** A reaction as the server sends it to the table. */
export function sampleReaction(
  from: ChatMessage["from"],
  seat: number,
  reaction: Reaction,
): ReactionServerMessage {
  return { type: "reaction", from, seat, reaction, at: Date.now() };
}
