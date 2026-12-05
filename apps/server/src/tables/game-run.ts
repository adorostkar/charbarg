import { randomBytes } from "node:crypto";
import {
  createRng,
  IllegalActionError,
  type Rng,
  seedRng,
} from "@charbarg/engine";
import type { SeatControl } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import type { HostedGame, SeatedPlayer } from "./registry.ts";

/** A new secret seed: 256 random bits, as 64 hex letters. */
export function newSeed(): string {
  return randomBytes(32).toString("hex");
}

/** One seat of a game in play. */
export interface GamePlayer {
  tableSeat: number;
  /** The person who started in this seat. `null` for a bot. */
  userId: string | null;
  name: string;
  control: SeatControl;
}

/** What happened in one step, for the people at the table. */
export interface GameStep {
  /** The public events of the step. */
  events: unknown[];
  /**
   * The game seats that the server acted for in this step because the
   * time of their person ran out.
   */
  timedOut: number[];
}

/** What a game in play needs from its table. */
export interface GameHost {
  /** Run work in the queue of the table, after all earlier work. */
  enqueue(work: () => Promise<void>): void;
  /** Milliseconds for one turn, or `null` for no timer. */
  turnMs: number | null;
  /** How long a bot waits before it plays, in milliseconds. */
  botDelayMs: number;
  /**
   * Is there nobody to play for and nobody who looks? Then the bots
   * play on with no waits: the waits are there for people.
   */
  rush(): boolean;
  /**
   * Milliseconds for seats that must act at the same time, at a table
   * with no turn timer.
   */
  actTogetherMs: number;
  /**
   * Milliseconds for one turn at a table with no turn timer, while
   * other people wait.
   */
  idleTurnMs: number;
  now(): number;
  /** Save the game after a step. */
  save(run: GameRun): Promise<void>;
  /** Tell the people at the table what happened. */
  announce(run: GameRun, step: GameStep): void;
  /** The game was played to its end. */
  finished(run: GameRun, result: unknown): Promise<void>;
  warn(message: string): void;
}

/**
 * One game in play: the state of the engine, who plays which seat, and
 * the clocks. It knows nothing about a particular game: it only calls the
 * contract of the engine.
 *
 * The state holds all hidden cards. It leaves this class only through
 * `view`, which gives each person the view of their own seat.
 */
export class GameRun {
  readonly id: string;
  readonly entry: HostedGame;
  /** `seatMap[gameSeat]` is the table seat. */
  readonly seatMap: number[];
  /** Who held each table seat at the start. */
  readonly seats: (SeatedPlayer | null)[];
  /** One entry per game seat. `null` for a game seat with nobody. */
  readonly players: (GamePlayer | null)[];
  state: unknown;
  /** How many steps were played. */
  seq: number;
  /** The public events of the last step that was played. */
  lastEvents: unknown[] = [];

  readonly #host: GameHost;
  readonly #botRng: Rng;
  /** The clock of each seat that must act. */
  readonly #timers = new Map<
    number,
    { timer: NodeJS.Timeout; deadline: number | null }
  >();
  /**
   * The turn of each seat that must act. `since` is the step at which
   * the turn began: the seat has not acted since then. `ends` is when
   * the time of a person on that seat is up, or `null` with no limit.
   *
   * A turn has one clock, from its start to its end. A person who leaves
   * the seat to a bot and takes it back does not get a new one: they get
   * the time that is left.
   */
  readonly #turns = new Map<number, { since: number; ends: number | null }>();
  #stopped = false;

  constructor(
    host: GameHost,
    game: {
      id: string;
      entry: HostedGame;
      seatMap: number[];
      seats: (SeatedPlayer | null)[];
      players: (GamePlayer | null)[];
      state: unknown;
      seq: number;
      /**
       * Only on a test server with deals that repeat: the seed of the
       * bots, so that they choose the same every time.
       */
      botSeed?: string;
    },
  ) {
    this.#host = host;
    this.id = game.id;
    this.entry = game.entry;
    this.seatMap = game.seatMap;
    this.seats = game.seats;
    this.players = game.players;
    this.state = game.state;
    this.seq = game.seq;
    // Bots get their own random source. It has nothing to do with the
    // seed of the game, so a bot cannot give the cards away.
    this.#botRng = createRng(seedRng(game.botSeed ?? newSeed()));
  }

  /** The game seat a person plays right now, or -1. */
  seatOf(userId: string): number {
    return this.players.findIndex(
      (player) => player?.userId === userId && player.control === "person",
    );
  }

  /**
   * What a person may see: the view of their own seat. Everyone else,
   * and `null`, gets the spectator view.
   */
  view(userId: string | null): unknown {
    const seat = userId === null ? -1 : this.seatOf(userId);
    return this.entry.game.view(this.state, seat >= 0 ? seat : "spectator");
  }

  /** The seats that must act now, with the time each one has. */
  turn(): { seat: number; deadline: number | null }[] {
    return this.entry.game.seatsToAct(this.state).map((seat) => ({
      seat,
      deadline: this.#timers.get(seat)?.deadline ?? null,
    }));
  }

  /**
   * An action from a person. `seq` is the step the person saw when they
   * chose. It must be a step of the turn that the seat has now. If the
   * seat acted since then, or the clock played for it, the action is
   * refused: it answers a question that is not asked any more.
   *
   * When several seats act at the same time, the others move the game on
   * while this seat still thinks. Its own turn is the same, so its action
   * counts.
   */
  async actFor(userId: string, seq: number, action: unknown): Promise<void> {
    if (this.#stopped) throw new ApiFailure("stale_action", "The game is over");
    const seat = this.seatOf(userId);
    if (seat < 0) {
      throw new ApiFailure("illegal_action", "You do not play in this game");
    }
    const since = this.#turns.get(seat)?.since ?? this.seq;
    if (seq < since || seq > this.seq) {
      throw new ApiFailure("stale_action", "The game moved on");
    }
    await this.#apply(seat, action);
  }

  /**
   * Apply one action for a seat. The engine checks it fully. `timedOut`
   * says that the server chose the action because the time of the person
   * on that seat ran out.
   */
  async #apply(seat: number, action: unknown, timedOut = false): Promise<void> {
    let step;
    try {
      step = this.entry.game.apply(this.state, seat, action);
    } catch (error) {
      if (error instanceof IllegalActionError) {
        throw new ApiFailure("illegal_action", error.message);
      }
      throw error;
    }
    this.state = step.state;
    this.lastEvents = step.events;
    this.seq += 1;
    await this.#host.save(this);
    this.#clearTimer(seat);
    // If the seat must act again, that is a new turn.
    this.#turns.delete(seat);
    await this.advance(this.entry.pauseAfter?.(step.events) ?? 0, () =>
      this.#host.announce(this, {
        events: step.events,
        timedOut: timedOut ? [seat] : [],
      }),
    );
  }

  /**
   * Look at who must act now and start their clocks. Call it after the
   * start and after every step. `pauseMs` is time for people to see what
   * just happened, before the next turn counts.
   *
   * `announce` tells the people at the table about the step. It is called
   * after the clocks are started, so that the message holds the deadline
   * of the seat that must act, and before the end of a game is told.
   */
  async advance(pauseMs = 0, announce?: () => void): Promise<void> {
    if (this.#stopped) return;
    const { game } = this.entry;
    const result = game.result(this.state);
    if (result !== null) {
      // The last step is told first, then the end of the game.
      this.stop();
      announce?.();
      await this.#host.finished(this, result);
      return;
    }
    this.#startClocks(pauseMs);
    // The clocks run now, so the message can say when each time is up.
    announce?.();
  }

  /** Start the clock of every seat that must act and has none. */
  #startClocks(pauseMs: number): void {
    const { game } = this.entry;
    const toAct = new Set(game.seatsToAct(this.state));
    for (const seat of [...this.#timers.keys()]) {
      if (!toAct.has(seat)) this.#clearTimer(seat);
    }
    for (const seat of [...this.#turns.keys()]) {
      if (!toAct.has(seat)) this.#turns.delete(seat);
    }
    // The turn timer of the table. With no timer a turn still has an
    // end, so that nobody can hold a game for ever: a short time when
    // several seats must act at the same time, and a long one for a
    // seat that acts alone.
    const together = toAct.size > 1;
    const limit =
      this.#host.turnMs ??
      (together
        ? this.#host.actTogetherMs
        : this.#othersWait()
          ? this.#host.idleTurnMs
          : null);
    const ends = limit === null ? null : this.#host.now() + pauseMs + limit;
    for (const seat of toAct) {
      const turn = this.#turns.get(seat);
      // A new turn gets its time here, whoever plays the seat now. A
      // turn that had no limit gets one when others must act as well.
      if (!turn) this.#turns.set(seat, { since: this.seq, ends });
      else if (turn.ends === null) turn.ends = ends;
    }
    for (const seat of toAct) {
      if (!this.#timers.has(seat)) this.#startTimer(seat, pauseMs);
    }
  }

  /**
   * Does anyone wait for a person who takes long? In a match, always:
   * its result counts for every seat that belongs to a person, also for
   * one who left it to a bot. A hand of 21 or poker is over for a
   * person who leaves, so there only the people who play it now wait.
   * A person with no other person in the hand harms nobody, and has
   * all the time they want.
   */
  #othersWait(): boolean {
    if (this.entry.mode === "match") return true;
    return (
      this.players.filter((player) => player?.control === "person").length > 1
    );
  }

  /** Start the clock of one seat, by who plays it. */
  #startTimer(seat: number, pauseMs: number): void {
    const control = this.players[seat]?.control ?? "auto";
    let wait: number;
    let deadline: number | null = null;
    if (control === "person") {
      // The time that is left of this turn.
      deadline = this.#turns.get(seat)?.ends ?? null;
      if (deadline === null) return;
      wait = Math.max(0, deadline - this.#host.now());
    } else {
      wait = this.#host.rush() ? 0 : pauseMs + this.#host.botDelayMs;
    }
    const timer = setTimeout(() => {
      this.#host.enqueue(async () => {
        // The seat may have acted, or the game may be over, since the
        // clock was started.
        if (this.#stopped || this.#timers.get(seat)?.timer !== timer) return;
        await this.#playFor(seat);
      });
    }, wait);
    // A clock must not keep the server from stopping.
    timer.unref();
    this.#timers.set(seat, { timer, deadline });
  }

  #clearTimer(seat: number): void {
    const entry = this.#timers.get(seat);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.#timers.delete(seat);
  }

  /** Play for a seat: a bot's choice, or the default action. */
  async #playFor(seat: number): Promise<void> {
    const { game, bot } = this.entry;
    const control = this.players[seat]?.control;
    const useBot = control === "bot" && bot !== undefined;
    // Only a person can run out of time. A seat whose player left, and a
    // bot of a game that has no bot of its own, just get the default.
    const timedOut = control === "person";
    if (useBot) {
      try {
        await this.#apply(seat, bot(game.view(this.state, seat), this.#botRng));
        return;
      } catch (error) {
        if (!(error instanceof ApiFailure)) throw error;
        this.#host.warn(
          `The bot of ${this.entry.id} chose an action that is not allowed: ${error.message}`,
        );
      }
    }
    await this.#apply(seat, game.defaultAction(this.state, seat), timedOut);
  }

  /**
   * Change who plays a seat, and start the clock of the new player. A
   * person gets what is left of the turn, not a new turn: see `#turns`.
   */
  async setControl(seat: number, control: SeatControl): Promise<void> {
    const player = this.players[seat];
    if (!player || player.control === control) return;
    player.control = control;
    this.#clearTimer(seat);
    await this.advance();
  }

  /**
   * Play for a person whose time for this turn is up, now and not by a
   * clock. Call it after a person took a seat back. A clock could be
   * stopped again by the next leave, and so on without end.
   */
  async playIfLate(seat: number): Promise<void> {
    if (this.#stopped || this.players[seat]?.control !== "person") return;
    const ends = this.#turns.get(seat)?.ends ?? null;
    if (ends === null || ends > this.#host.now()) return;
    await this.#playFor(seat);
  }

  /** Stop all clocks. The game does not go on after this. */
  stop(): void {
    this.#stopped = true;
    for (const seat of [...this.#timers.keys()]) this.#clearTimer(seat);
  }
}
