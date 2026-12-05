import {
  createRng,
  type Bot,
  type Game,
  type GameTypes,
  type RngState,
  type Seat,
} from "@charbarg/engine";
import type { GameMessage } from "@charbarg/protocol";
import { useCallback, useEffect, useMemo, useState } from "react";

/*
 * A sample game of any game of @charbarg/engine, run by its real rules in
 * the browser. It gives a table screen the same messages the server
 * sends: a view for my seat, the events of each step, and the turn with
 * its deadline. The other players are the engine's bot.
 */

/** My seat in a sample game. Seat 1 plays after me. */
export const SAMPLE_ME: Seat = 0;

/** One step of a sample game: the state, and what happened on the way. */
export interface SampleStep<T extends GameTypes> {
  /** Each game of a visit has its own id. */
  id: string;
  state: T["state"];
  seq: number;
  events: T["event"][];
  /** When this step happened, by the clock of the "server". */
  now: number;
}

/** The `game` message of the table socket, with the types of one game. */
export type SampleMessage<T extends GameTypes> = Omit<
  GameMessage,
  "view" | "events"
> & { view: T["view"]; events: T["event"][] };

/** The message the server would send to my seat for this step. */
export function sampleMessageOf<T extends GameTypes>(
  game: Game<T>,
  step: SampleStep<T>,
  turnSeconds: number | null,
  viewer: Seat | "spectator" = SAMPLE_ME,
): SampleMessage<T> {
  return {
    type: "game",
    gameId: step.id,
    seq: step.seq,
    // The game seats are the table seats, in the same order.
    seatMap: [0, 1, 2, 3],
    players: [],
    timedOut: [],
    view: game.view(step.state, viewer),
    events: step.events,
    turn: game.seatsToAct(step.state).map((seat) => ({
      seat,
      deadline: turnSeconds === null ? null : step.now + turnSeconds * 1000,
    })),
    now: step.now,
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
export function useSampleGame<
  T extends GameTypes & { state: { rng: RngState } },
>(
  game: Game<T>,
  bot: Bot<T>,
  options: T["options"],
  turnSeconds: number | null,
  first: () => SampleStep<T> | null,
): {
  message: SampleMessage<T> | null;
  act: (action: T["action"]) => void;
  begin: (seed: string) => void;
  /** Put the game away: no game is in play any more. */
  clear: () => void;
} {
  const [step, setStep] = useState<SampleStep<T> | null>(first);
  const [started, setStarted] = useState(0);

  const play = useCallback(
    (seat: Seat, pick: (state: T["state"]) => T["action"]) => {
      setStep((old) => {
        // A late timer may find that the game has moved on. Then do nothing.
        if (!old || !game.seatsToAct(old.state).includes(seat)) return old;
        try {
          const next = game.apply(old.state, seat, pick(old.state));
          return { ...old, ...next, seq: old.seq + 1, now: Date.now() };
        } catch {
          return old;
        }
      });
    },
    [game],
  );

  useEffect(() => {
    if (!step) return;
    const [seat] = game.seatsToAct(step.state);
    if (seat === undefined) return;
    if (seat !== SAMPLE_ME) {
      const byBot = (state: T["state"]) =>
        bot(game.view(state, seat), createRng(state.rng));
      const timer = setTimeout(() => play(seat, byBot), BOT_MS);
      return () => clearTimeout(timer);
    }
    if (turnSeconds === null) return;
    const byRules = (state: T["state"]) => game.defaultAction(state, seat);
    const timer = setTimeout(() => play(seat, byRules), turnSeconds * 1000);
    return () => clearTimeout(timer);
  }, [step, turnSeconds, play, game, bot]);

  const message = useMemo(
    () => (step ? sampleMessageOf(game, step, turnSeconds) : null),
    [game, step, turnSeconds],
  );
  const act = useCallback(
    (action: T["action"]) => play(SAMPLE_ME, () => action),
    [play],
  );
  const begin = (seed: string) => {
    setStarted(started + 1);
    setStep({
      id: `sample-game-${started + 1}`,
      ...game.create({ seatCount: 4, options, seed }),
      seq: 0,
      now: Date.now(),
    });
  };
  return { message, act, begin, clear: () => setStep(null) };
}
