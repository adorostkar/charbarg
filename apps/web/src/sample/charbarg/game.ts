import {
  charbarg,
  charbargBot,
  charbargSideCount,
  createRng,
  seedRng,
  standardDeck,
  type Card,
  type CharbargAction,
  type CharbargEvent,
  type CharbargHandScore,
  type CharbargHandSummary,
  type CharbargState,
  type Seat,
  type Viewer,
} from "@charbarg/engine";
import { CHARBARG_PER_SHODAM_LEVEL_MS } from "@charbarg/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CharbargGameMessage } from "../../screens/table/charbarg/charbargTable.ts";

/*
 * A sample Charbarg game, run by the real rules of @charbarg/engine in
 * the browser. It gives the table screen the same messages the server
 * sends: a view for my seat, the events of each step, and the turn with
 * its deadline. The other players are the engine's bot.
 *
 * It starts in the middle of a hand that the approved design shows, or
 * with a new match.
 */

/** My seat in the sample games. */
export const ME: Seat = 0;

/** The points of one side in a past hand, item by item. */
function handScore(
  clubs: number,
  aces: number,
  jacks: number,
  ten: boolean,
  two: boolean,
  surs = 0,
): CharbargHandScore {
  const clubsPoints = clubs >= 7 ? 7 : 0;
  const tenOfDiamonds = ten ? 3 : 0;
  const twoOfClubs = two ? 2 : 0;
  const surPoints = surs * 5;
  return {
    clubs,
    clubsPoints,
    aces,
    jacks,
    tenOfDiamonds,
    twoOfClubs,
    surs,
    surPoints,
    total: clubsPoints + aces + jacks + tenOfDiamonds + twoOfClubs + surPoints,
  };
}

/** The lines of past hands, with the match points added up. */
function history(
  firstDealer: Seat,
  seatCount: number,
  hands: readonly CharbargHandScore[][],
): CharbargHandSummary[] {
  const score = (hands[0] ?? []).map(() => 0);
  return hands.map((points, index) => {
    points.forEach((side, at) => (score[at]! += side.total));
    return {
      handNumber: index + 1,
      dealer: (firstDealer + index) % seatCount,
      points,
      score: [...score],
    };
  });
}

/** The two finished hands of the match with two teams: 9 to 11, then 23 to 22. */
export const FOUR_PAST: CharbargHandScore[][] = [
  [handScore(7, 1, 1, false, false), handScore(6, 3, 3, true, true)],
  [handScore(5, 2, 2, true, true, 1), handScore(8, 2, 2, false, false)],
];
/** The third hand of that match, as the count of the design shows it. */
export const FOUR_THIRD: CharbargHandScore[] = [
  handScore(8, 3, 1, false, true, 1),
  handScore(5, 1, 3, true, false),
];
/** The finished hand of the match for two: 12 to 8. */
const TWO_PAST: CharbargHandScore[][] = [
  [handScore(8, 2, 3, false, false), handScore(5, 2, 1, true, true)],
];

/**
 * A hand in play. `mine` and `table` are as the design shows them. The
 * other cards are given out in the order of the deck: the cards each
 * side won, the hands of the other seats, and the rest is the stock.
 */
function stateInPlay(setup: {
  seatCount: number;
  dealer: Seat;
  mine: Card[];
  table: Card[];
  /**
   * How many cards each side won in this hand, taken from the deck in
   * its order. Or the cards themselves, where the points of a pile
   * matter.
   */
  won: (number | Card[])[];
  /** How many cards each other seat holds. */
  held: number;
  /** The cards of other seats, where they matter. */
  others?: Record<number, Card[]>;
  surs?: number[];
  past: CharbargHandScore[][];
}): CharbargState {
  const { seatCount, mine, table } = setup;
  const named = [
    ...mine,
    ...table,
    ...setup.won.flatMap((pile) => (typeof pile === "number" ? [] : pile)),
    ...Object.values(setup.others ?? {}).flat(),
  ];
  const rest = standardDeck().filter((card) => !named.includes(card));
  const captured = setup.won.map((pile) =>
    typeof pile === "number" ? rest.splice(0, pile) : [...pile],
  );
  const hands = Array.from({ length: seatCount }, (_, seat) =>
    seat === ME
      ? [...mine]
      : (setup.others?.[seat]?.slice() ?? rest.splice(0, setup.held)),
  );
  const past = history(
    (setup.dealer - setup.past.length + 4 * seatCount) % seatCount,
    seatCount,
    setup.past,
  );
  return {
    rng: seedRng("charbarg sample table"),
    phase: "play",
    handNumber: past.length + 1,
    dealer: setup.dealer,
    turn: ME,
    hands,
    stock: rest,
    table: [...table],
    captured,
    surs: setup.surs ?? setup.won.map(() => 0),
    mustPlayOut: false,
    lastCapturer: null,
    score:
      past.at(-1)?.score ??
      Array.from({ length: charbargSideCount(seatCount) }, () => 0),
    history: past,
  };
}

/** Two players, hand 2: I must play, 32 cards are left in the deck. */
export function sampleTwoState(): CharbargState {
  return stateInPlay({
    seatCount: 2,
    dealer: 1,
    mine: ["AH", "5H", "KD", "8C"],
    table: ["TD", "6H", "KC", "3S", "QS", "2D"],
    won: [4, 2],
    held: 4,
    past: TWO_PAST,
  });
}

/**
 * Two teams, hand 3: I must play, 16 cards are left in the deck. My four
 * of clubs can capture in two ways, and my queen captures nothing.
 */
export function sampleFourState(): CharbargState {
  return stateInPlay({
    seatCount: 4,
    dealer: 3,
    mine: ["4C", "QD", "9S", "JH"],
    table: ["7S", "5D", "KH", "2C", "4H"],
    won: [9, 6],
    held: 4,
    past: FOUR_PAST,
  });
}

/** The same hand a little later: my ace can clear the table for a sur. */
export function sampleSurState(): CharbargState {
  return stateInPlay({
    seatCount: 4,
    dealer: 3,
    mine: ["AC", "QD", "9S"],
    table: ["6D", "4S"],
    won: [11, 11],
    held: 3,
    past: FOUR_PAST,
  });
}

/**
 * Two teams, hand 5, 55 to 40: my team has 7 points for sure in its
 * pile, so I may say "per shodam" with any card. With my four of clubs
 * I can take the two of clubs too. Not in the design.
 */
export function samplePerShodamState(): CharbargState {
  return stateInPlay({
    seatCount: 4,
    dealer: 3,
    mine: ["4C", "QD", "9S", "JH"],
    table: ["7S", "5D", "KH", "2C", "4H"],
    won: [
      ["TD", "AS", "AH", "JS", "JD", "3S", "6S", "8H", "9D"],
      ["AD", "KC", "QC", "6C", "8D", "3H"],
    ],
    held: 4,
    past: [
      ...FOUR_PAST,
      [handScore(8, 2, 1, false, true, 1), handScore(5, 2, 3, true, false)],
      [handScore(6, 3, 2, true, true, 1), handScore(7, 1, 2, false, false)],
    ],
  });
}

/**
 * Two teams, hand 6, 52 to 53: Kaveh must play, and may say "per
 * shodam". His team has 9 points for sure and mine 10: both come to 62.
 * His nine takes nothing. Not in the design.
 */
export function sampleLevelState(): CharbargState {
  return {
    ...stateInPlay({
      seatCount: 4,
      dealer: 0,
      mine: ["4C", "QD", "9S"],
      table: ["KH", "QS"],
      won: [
        ["TD", "2C", "AS", "AH", "AD", "JS", "JD", "7H", "8S"],
        ["AC", "JC", "3C", "5C", "6C", "8C", "9C"],
      ],
      held: 3,
      others: { 1: ["9H", "5S", "KD"] },
      past: [
        ...FOUR_PAST,
        [handScore(7, 2, 2, false, false), handScore(6, 2, 2, true, true)],
        [handScore(5, 3, 2, true, false), handScore(8, 1, 2, false, true)],
        [handScore(6, 2, 3, true, true), handScore(7, 2, 1, false, false)],
      ],
    }),
    turn: 1,
  };
}

/** Three players, each alone, in the first hand. Not in the design. */
export function sampleThreeState(): CharbargState {
  return stateInPlay({
    seatCount: 3,
    dealer: 2,
    mine: ["7C", "3D", "KS", "JD"],
    table: ["4D", "8H", "QC", "AS"],
    won: [4, 5, 3],
    held: 4,
    past: [],
  });
}

/** One step of a sample game: the state, and the message it gives. */
export interface SampleGame {
  /** Each game of a visit has its own id. */
  id: string;
  state: CharbargState;
  seq: number;
  events: CharbargEvent[];
  /** The seats the game played for in this step: their time ran out. */
  timedOut?: number[];
  /** When this step happened, by the clock of the "server". */
  now: number;
}

/** A sample game from a state, at its first step. */
export function sampleGame(
  state: CharbargState,
  id = "sample-game",
): SampleGame {
  return { id, state, seq: 0, events: [], now: Date.now() };
}

/** A new match with this many seats. */
export function sampleNewGame(
  id: string,
  seatCount: number,
  seed: string,
): SampleGame {
  const step = charbarg.create({ seatCount, options: {}, seed });
  return { id, ...step, seq: 0, now: Date.now() };
}

/**
 * The game one step later: `seat` played `action`. `late`: the game
 * played it for the seat, because its time ran out.
 */
export function sampleStep(
  game: SampleGame,
  seat: Seat,
  action: CharbargAction,
  late = false,
): SampleGame {
  const step = charbarg.apply(game.state, seat, action);
  return {
    ...game,
    ...step,
    seq: game.seq + 1,
    timedOut: late ? [seat] : [],
    now: Date.now(),
  };
}

/** The message the server would send to a viewer for this step. */
export function sampleMessage(
  game: SampleGame,
  turnSeconds: number | null,
  viewer: Viewer = ME,
): CharbargGameMessage {
  return {
    type: "game",
    gameId: game.id,
    seq: game.seq,
    // The game seats are the table seats, in the same order.
    seatMap: game.state.hands.map((_, seat) => seat),
    players: [],
    timedOut: game.timedOut ?? [],
    view: charbarg.view(game.state, viewer),
    events: game.events,
    turn: charbarg.seatsToAct(game.state).map((seat) => ({
      seat,
      deadline: turnSeconds === null ? null : game.now + turnSeconds * 1000,
    })),
    now: game.now,
  };
}

/** How long a bot takes to play, in milliseconds. */
const BOT_MS = 900;

/**
 * The wait of the server after a step, before the next turn counts: time
 * to see a capture, and the count at the end of a hand. The numbers are
 * those of `TIMING` in the server.
 */
function pauseAfter(events: readonly CharbargEvent[]): number {
  if (events.some((event) => event.type === "handEnded")) return 5000;
  const played = events.find((event) => event.type === "cardPlayed");
  // A sur gets a longer look than another capture.
  const look =
    !played || played.captured.length === 0
      ? 0
      : played.sur === "none"
        ? 1200
        : 2500;
  // "Per shodam" with level sides: the count that was made is shown,
  // on top of the look at the capture.
  const level = events.some((event) => event.type === "perShodam");
  return look + (level ? CHARBARG_PER_SHODAM_LEVEL_MS : 0);
}

/**
 * Runs a sample game. `act` plays my action, as the server would after it
 * got an `action` message. A bot plays for the others. When my time runs
 * out, the safe action of the rules is played for me.
 *
 * `first` is the game to start with, or `null` for a table where no game
 * is in play yet. `begin` starts a new match there.
 */
export function useSampleCharbarg(
  turnSeconds: number | null,
  first: () => SampleGame | null,
): {
  message: CharbargGameMessage | null;
  act: (action: CharbargAction) => void;
  begin: (seatCount: number, seed: string) => void;
  /** Put the game away: no game is in play any more. */
  clear: () => void;
} {
  const [game, setGame] = useState<SampleGame | null>(first);
  const [started, setStarted] = useState(0);

  const play = useCallback(
    (
      seat: Seat,
      pick: (state: CharbargState) => CharbargAction,
      late = false,
    ) => {
      setGame((old) => {
        // A late timer may find that the game has moved on. Then do nothing.
        if (!old || !charbarg.seatsToAct(old.state).includes(seat)) return old;
        try {
          return sampleStep(old, seat, pick(old.state), late);
        } catch {
          return old;
        }
      });
    },
    [],
  );

  useEffect(() => {
    if (!game) return;
    const [seat] = charbarg.seatsToAct(game.state);
    if (seat === undefined) return;
    const pause = pauseAfter(game.events);
    if (seat !== ME) {
      const byBot = (state: CharbargState) =>
        charbargBot(charbarg.view(state, seat), createRng(state.rng));
      const timer = setTimeout(() => play(seat, byBot), pause + BOT_MS);
      return () => clearTimeout(timer);
    }
    if (turnSeconds === null) return;
    const byRules = (state: CharbargState) =>
      charbarg.defaultAction(state, seat);
    const timer = setTimeout(
      () => play(seat, byRules, true),
      pause + turnSeconds * 1000,
    );
    return () => clearTimeout(timer);
  }, [game, turnSeconds, play]);

  const message = useMemo(() => {
    if (!game) return null;
    const sent = sampleMessage(game, turnSeconds);
    // The time of a seat starts after the wait, as on the server.
    const pause = pauseAfter(game.events);
    return {
      ...sent,
      turn: sent.turn.map((turn) => ({
        ...turn,
        deadline: turn.deadline === null ? null : turn.deadline + pause,
      })),
    };
  }, [game, turnSeconds]);
  const act = useCallback(
    (action: CharbargAction) => play(ME, () => action),
    [play],
  );
  const begin = (seatCount: number, seed: string) => {
    setStarted(started + 1);
    setGame(sampleNewGame(`sample-game-${started + 1}`, seatCount, seed));
  };
  return { message, act, begin, clear: () => setGame(null) };
}
