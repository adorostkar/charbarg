import {
  createRng,
  newTwentyOneShoe,
  seedRng,
  startTwentyOneRound,
  twentyOne,
  twentyOneShoeAfterRound,
  type Card,
  type Seat,
  type TwentyOneAction,
  type TwentyOneEvent,
  type TwentyOneHand,
  type TwentyOneOutcome,
  type TwentyOneSeat,
  type TwentyOneState,
  type TwentyOneView,
  type Viewer,
} from "@charbarg/engine";
import type { PublicUser } from "@charbarg/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Lang } from "../../i18n/format.ts";
import type { TwentyOneGameMessage } from "../../screens/table/twenty-one/twentyOneTable.ts";
import { samplePeople } from "../people.ts";

/*
 * Sample rounds of 21, run by the real rules of @charbarg/engine in the
 * browser. They give the table screen the same messages the server
 * sends: a view, the events of each step, and the seats that must act
 * with their deadlines. The other players follow a simple plan: there
 * are no bots at a table of 21.
 *
 * The table has five seats. Yasaman, Kian and Leila sit in seats 0, 1
 * and 2, seat 3 is empty, and I sit in seat 4.
 */

/** My seat in the sample rounds. */
export const ME: Seat = 4;

/** One hand of a fixed round. */
function hand(
  cards: Card[],
  bet: number,
  more: Partial<TwentyOneHand> = {},
): TwentyOneHand {
  return {
    cards,
    bet,
    doubled: false,
    fromSplit: false,
    done: false,
    outcome: null,
    net: 0,
    ...more,
  };
}
/** A hand that is over: how it ended, and what it won or lost. */
const ended = (
  cards: Card[],
  bet: number,
  outcome: TwentyOneOutcome,
  net: number,
  more: Partial<TwentyOneHand> = {},
) => hand(cards, bet, { done: true, outcome, net, ...more });

/** A player of a fixed round. */
function seat(
  stack: number,
  bet: number | null,
  hands: TwentyOneHand[] = [],
  more: Partial<TwentyOneSeat> = {},
): TwentyOneSeat {
  return { stack, bet, insurance: null, hands, net: 0, refill: 0, ...more };
}

function round(
  phase: TwentyOneState["phase"],
  seats: (TwentyOneSeat | null)[],
  dealer: Card[],
  holeHidden: boolean,
  turn: TwentyOneState["turn"] = null,
): TwentyOneState {
  const rng = createRng(seedRng("charbarg sample 21"));
  return {
    rng: rng.state(),
    phase,
    seats,
    // A fixed round is not played on, so any card can be the hole card.
    dealer: { cards: holeHidden ? [...dealer, "2C"] : dealer, holeHidden },
    turn,
    shoe: newTwentyOneShoe(rng),
  };
}

/** Round 8: everyone bets. Yasaman and Leila have, Kian and I have not. */
export function sampleBetState(): TwentyOneState {
  return round(
    "bet",
    [seat(1210, 100), seat(460, null), seat(950, 50), null, seat(940, null)],
    [],
    false,
  );
}

/** Round 9: the dealer shows an ace. Kian and I must answer. */
export function sampleInsuranceState(): TwentyOneState {
  return round(
    "insurance",
    [
      seat(1260, 100, [hand(["KD", "QC"], 100, { done: true })], {
        insurance: 50,
      }),
      seat(380, 40, [hand(["5S", "6H"], 40)]),
      seat(1075, 0),
      null,
      seat(990, 50, [hand(["9H", "8D"], 50)]),
    ],
    ["AS"],
    true,
  );
}

/** Round 14: I hold two eights and may hit, stand, double or split. */
export function samplePlayState(): TwentyOneState {
  return round(
    "play",
    [
      seat(1210, 100, [hand(["TS", "9C"], 100, { done: true })]),
      seat(420, 40, [hand(["7D", "7S"], 40, { done: true })]),
      seat(1000, 0),
      null,
      seat(200, 50, [hand(["8S", "8H"], 50)]),
    ],
    ["6D"],
    true,
    { seat: ME, hand: 0 },
  );
}

/** The same round later: four hands after three splits, the third in play. */
export function sampleSplitState(): TwentyOneState {
  const split = { fromSplit: true };
  return round(
    "play",
    [
      seat(1210, 100, [hand(["TS", "9C"], 100, { done: true })]),
      seat(420, 40, [hand(["7D", "7S"], 40, { done: true })]),
      seat(1000, 0),
      null,
      seat(50, 50, [
        hand(["8S", "TH"], 50, { ...split, done: true }),
        hand(["8H", "5C", "6S"], 50, { ...split, done: true }),
        hand(["8D", "2C"], 50, split),
        hand(["8C", "9H"], 50, split),
      ]),
    ],
    ["6D"],
    true,
    { seat: ME, hand: 2 },
  );
}

/** Round 8 is over: the dealer has 17, and I won a doubled hand. */
export function sampleEndState(): TwentyOneState {
  return round(
    "finished",
    [
      seat(1410, 100, [ended(["TS", "9C"], 100, "win", 100)], { net: 100 }),
      seat(420, 40, [ended(["TC", "6S", "9D"], 40, "bust", -40)], { net: -40 }),
      seat(1075, 50, [ended(["AS", "KH"], 50, "blackjack", 75)], { net: 75 }),
      null,
      seat(
        1040,
        50,
        [ended(["5H", "6D", "KS"], 100, "win", 100, { doubled: true })],
        { net: 100 },
      ),
    ],
    ["7C", "TD"],
    false,
  );
}

/** Round 14 is over: I lost all four hands and got free chips. */
export function sampleRefillState(): TwentyOneState {
  const split = { fromSplit: true };
  return round(
    "finished",
    [
      seat(1210, 100, [ended(["TS", "9C"], 100, "lose", -100)], { net: -100 }),
      seat(
        380,
        40,
        [
          ended(["7D", "7S", "4H"], 40, "lose", -40, split),
          ended(["7H", "JC", "8D"], 40, "bust", -40, split),
        ],
        { net: -80 },
      ),
      seat(1000, 0),
      null,
      seat(
        1000,
        50,
        [
          ended(["8S", "TH"], 50, "lose", -50, split),
          ended(["8H", "5C", "6S"], 50, "lose", -50, split),
          ended(["8D", "2C", "9S"], 100, "lose", -100, {
            ...split,
            doubled: true,
          }),
          ended(["8C", "9H"], 50, "lose", -50, split),
        ],
        { net: -250, refill: 1000 },
      ),
    ],
    ["6D", "TS", "5H"],
    false,
  );
}

/**
 * A full table: five people who all hold cards. Omid has the seat that
 * is empty in the design. The design has no picture of a full table.
 * - `insurance`: the dealer shows an ace, and three of us must answer.
 * - `play`: my turn, after the four others played. Kian split.
 * - `end`: the round is over, and every hand has its outcome.
 */
export function sampleFullState(
  moment: "insurance" | "play" | "end",
): TwentyOneState {
  const split = { fromSplit: true };
  if (moment === "insurance") {
    return round(
      "insurance",
      [
        seat(1260, 100, [hand(["KD", "QC"], 100)], { insurance: 50 }),
        seat(380, 40, [hand(["5S", "6H"], 40)]),
        seat(1025, 50, [hand(["TD", "7C"], 50)], { insurance: 0 }),
        seat(700, 100, [hand(["9S", "9D"], 100)]),
        seat(990, 50, [hand(["9H", "8D"], 50)]),
      ],
      ["AS"],
      true,
    );
  }
  if (moment === "play") {
    return round(
      "play",
      [
        seat(1210, 100, [hand(["TS", "9C"], 100, { done: true })]),
        seat(380, 40, [
          hand(["7D", "7S", "4H"], 40, { ...split, done: true }),
          hand(["7H", "JC"], 40, { ...split, done: true }),
        ]),
        seat(950, 50, [hand(["AH", "6C", "3D"], 50, { done: true })]),
        seat(600, 100, [
          hand(["5D", "6S", "TC"], 200, { doubled: true, done: true }),
        ]),
        seat(200, 50, [hand(["8S", "8H"], 50)]),
      ],
      ["6D"],
      true,
      { seat: ME, hand: 0 },
    );
  }
  return round(
    "finished",
    [
      seat(1410, 100, [ended(["TS", "9C"], 100, "win", 100)], { net: 100 }),
      seat(
        380,
        40,
        [
          ended(["7D", "7S", "4H"], 40, "win", 40, split),
          ended(["7H", "JC", "8D"], 40, "bust", -40, split),
        ],
        { net: 0 },
      ),
      seat(1075, 50, [ended(["AS", "KH"], 50, "blackjack", 75)], { net: 75 }),
      seat(
        600,
        100,
        [ended(["5D", "6S", "4C"], 200, "lose", -200, { doubled: true })],
        { net: -200 },
      ),
      seat(
        1040,
        50,
        [ended(["5H", "6D", "KS"], 100, "win", 100, { doubled: true })],
        { net: 100 },
      ),
    ],
    ["7C", "TD"],
    false,
  );
}

/** One step of a sample round: the state, and the message it gives. */
export interface SampleRound {
  /** Each round has its own id, as on the server. */
  id: string;
  /** The number of the round at the table. */
  number: number;
  state: TwentyOneState;
  seq: number;
  events: TwentyOneEvent[];
  /** The seats the game acted for in this step: their time ran out. */
  timedOut?: number[];
  /** When this step happened, by the clock of the "server". */
  now: number;
}

/** A sample round from a state, at its first step. */
export function sampleRound(
  state: TwentyOneState,
  number: number,
  id = `sample-round-${number}`,
): SampleRound {
  return { id, number, state, seq: 0, events: [], now: Date.now() };
}

/**
 * The round one step later: `seat` did `action`. `late`: the game did
 * it for the seat, because its time ran out.
 */
export function sampleStep(
  game: SampleRound,
  seat: Seat,
  action: TwentyOneAction,
  late = false,
): SampleRound {
  const step = twentyOne.apply(game.state, seat, action);
  return {
    ...game,
    ...step,
    seq: game.seq + 1,
    timedOut: late ? [seat] : [],
    now: Date.now(),
  };
}

/** The round after this one, with the chips and the shoe carried over. */
export function sampleNextRound(game: SampleRound): SampleRound {
  const result = twentyOne.result(game.state);
  if (!result) throw new Error("the round is not over");
  const step = startTwentyOneRound({
    stacks: result.seats.map((one) => one?.stack ?? null),
    shoe: twentyOneShoeAfterRound(game.state),
    seed: `sample round ${game.number + 1} ${Date.now()}`,
  });
  return {
    id: `sample-round-${game.number + 1}`,
    number: game.number + 1,
    ...step,
    seq: 0,
    now: Date.now(),
  };
}

/**
 * How long seats have that must act at the same time, at a table with no
 * turn timer, in seconds. The number is that of `TIMING` in the server.
 */
const ACT_TOGETHER_SECONDS = 30;
/** The wait of the server from the end of a round to the next, in seconds. */
export const NEXT_ROUND_SECONDS = 4;

/** The people of the sample table, by seat. Seat 3 is empty. */
export function sampleSeatUsers(lang: Lang = "en"): (PublicUser | null)[] {
  const p = samplePeople(lang);
  return [p.yasaman, p.kian, p.leila, null, p.ali];
}

/**
 * The message the server would send to a viewer for this step. `users`
 * are the people who began the round, by seat.
 */
export function sampleMessage(
  game: SampleRound,
  turnSeconds: number | null,
  viewer: Viewer = ME,
  users: readonly (PublicUser | null)[] = sampleSeatUsers(),
): TwentyOneGameMessage {
  const together = game.state.phase !== "play";
  const seconds = turnSeconds ?? (together ? ACT_TOGETHER_SECONDS : null);
  return {
    type: "game",
    gameId: game.id,
    seq: game.seq,
    // One game seat per table seat, with holes for empty seats.
    seatMap: game.state.seats.map((_, index) => index),
    players: game.state.seats.map(
      (seat, index) => seat && { user: users[index] ?? null, left: false },
    ),
    view: twentyOne.view(game.state, viewer),
    events: game.events,
    timedOut: game.timedOut ?? [],
    turn: twentyOne.seatsToAct(game.state).map((seat) => ({
      seat,
      deadline: seconds === null ? null : game.now + seconds * 1000,
    })),
    now: game.now,
  };
}

/** How long another player takes to act, in milliseconds. */
const OTHER_MS = 1100;

/**
 * What another player of the sample does: a fixed bet, no insurance, and
 * one more card below 17.
 */
function planFor(view: TwentyOneView): TwentyOneAction {
  const { legalActions } = view;
  const bet = legalActions.find((action) => action.type === "bet");
  if (bet) return { type: "bet", amount: Math.min(bet.max, 50) };
  if (view.phase === "insurance") return { type: "insurance", take: false };
  const seat = view.viewer as Seat;
  const playing = view.seats[seat]!.hands[view.turn!.hand]!;
  return playing.total < 17 ? { type: "hit" } : { type: "stand" };
}

/** The first round of a table, with these chips at its seats. */
export function sampleFirstRound(stacks: (number | null)[]): SampleRound {
  const step = startTwentyOneRound({
    stacks,
    shoe: null,
    seed: `sample round 1 ${Date.now()}`,
  });
  return { id: "sample-round-1", number: 1, ...step, seq: 0, now: Date.now() };
}

/**
 * Runs sample rounds for the seat `me`. `act` does my action, as the
 * server would after it got an `action` message. The other players
 * follow their plan. When my time runs out, the safe action of the rules
 * is played for me. After a round the next one starts by itself, as at a
 * real table.
 *
 * `first` is the round to start with, or `null` for a table where no
 * round was played yet. `begin` starts the first round there.
 */
export function useSampleTwentyOne(
  me: Seat,
  users: readonly (PublicUser | null)[],
  turnSeconds: number | null,
  first: () => SampleRound | null,
): {
  message: TwentyOneGameMessage | null;
  /** The rounds that are over, oldest first, for the score sheet. */
  played: readonly SampleRound[];
  round: SampleRound | null;
  act: (action: TwentyOneAction) => void;
  begin: (stacks: (number | null)[]) => void;
} {
  const [game, setGame] = useState<SampleRound | null>(first);
  const [played, setPlayed] = useState<readonly SampleRound[]>([]);

  const play = useCallback(
    (
      seat: Seat,
      pick: (state: TwentyOneState) => TwentyOneAction,
      late = false,
    ) => {
      setGame((old) => {
        // A late timer may find that the round has moved on. Then do nothing.
        if (!old || !twentyOne.seatsToAct(old.state).includes(seat)) return old;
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
    if (game.state.phase === "finished") {
      const timer = setTimeout(() => {
        setPlayed((old) => (old.includes(game) ? old : [...old, game]));
        setGame(sampleNextRound(game));
      }, NEXT_ROUND_SECONDS * 1000);
      return () => clearTimeout(timer);
    }
    const seats = twentyOne.seatsToAct(game.state);
    const other = seats.find((seat) => seat !== me);
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (other !== undefined) {
      timers.push(
        setTimeout(
          () => play(other, (state) => planFor(twentyOne.view(state, other))),
          OTHER_MS,
        ),
      );
    }
    const mine = sampleMessage(game, turnSeconds, me).turn.find(
      (turn) => turn.seat === me,
    );
    if (mine && mine.deadline !== null) {
      timers.push(
        setTimeout(
          () => play(me, (state) => twentyOne.defaultAction(state, me), true),
          mine.deadline - game.now,
        ),
      );
    }
    return () => timers.forEach(clearTimeout);
  }, [game, turnSeconds, play, me]);

  const message = useMemo(
    () => (game ? sampleMessage(game, turnSeconds, me, users) : null),
    [game, turnSeconds, me, users],
  );
  const act = useCallback(
    (action: TwentyOneAction) => play(me, () => action),
    [play, me],
  );
  return {
    message,
    played,
    round: game,
    act,
    begin: (stacks) => setGame(sampleFirstRound(stacks)),
  };
}
