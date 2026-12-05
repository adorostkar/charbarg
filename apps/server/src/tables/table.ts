import {
  GAME_RULES,
  type GameOptions,
  type PublicUser,
  type SeatInfo,
  type TableInfo,
  type TableStatus,
} from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type {
  GameRow,
  GameSeatRow,
  TableRow,
  TableSeatRow,
  UserRow,
} from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { newId } from "../util/secrets.ts";
import {
  type GameHost,
  type GamePlayer,
  GameRun,
  type GameStep,
  newSeed,
} from "./game-run.ts";
import type { HostedGame, SeatedPlayer } from "./registry.ts";
import {
  closeTable,
  deleteSeat,
  endGame,
  insertGame,
  insertSeat,
  saveGameStep,
  setGameSeatControl,
  setTableWaiting,
  type StoredTable,
} from "./store.ts";

/** A seat of a table, as the server keeps it in memory. */
export type SeatState =
  | { kind: "empty" }
  | { kind: "person"; user: PublicUser; guest: boolean; satAt: number }
  | { kind: "bot"; standsInFor: PublicUser | null };

/** What a table tells the lobby. */
export interface TableListener {
  /** Is this person seated at some table? */
  seatedAt(userId: string): string | undefined;
  /** A person took a seat at this table, or gave it up. */
  seatChanged(userId: string, tableId: string | null): void;
  /** Something that the lobby shows has changed. */
  changed(table: Table): void;
  /** A game at this table moved one step, or was started. */
  gameMoved?(table: Table, step: GameStep): void;
  /** A game at this table is over. */
  gameOver?(
    table: Table,
    gameId: string,
    reason: "finished" | "player_left" | "table_closed",
    result: unknown,
  ): void;
}

/**
 * One table: its settings, its seats and its rules. It is the only place
 * that changes them. Everything it does goes through one queue, so two
 * requests for the same table never run at the same time.
 */
export class Table {
  readonly id: string;
  readonly row: TableRow;
  readonly host: PublicUser;
  readonly entry: HostedGame;
  readonly seats: SeatState[];
  status: TableStatus;
  /** The game in play, or `null`. */
  game: GameRun | null = null;

  readonly #ctx: Context;
  readonly #listener: TableListener;
  /** The emails that were invited to this table, in lower case. */
  readonly #invited: Set<string>;
  /**
   * What the last game left for the next one. It can hold hidden cards
   * and never leaves the server.
   */
  #carry: unknown;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    ctx: Context,
    listener: TableListener,
    entry: HostedGame,
    stored: StoredTable,
  ) {
    this.#ctx = ctx;
    this.#listener = listener;
    this.entry = entry;
    this.id = stored.table.id;
    this.row = stored.table;
    this.host = { id: stored.table.host_id, name: stored.hostName };
    this.status = stored.table.status;
    this.#invited = new Set(stored.invitedEmails);
    this.#carry =
      stored.table.carry === null ? null : JSON.parse(stored.table.carry);
    this.seats = Array.from({ length: stored.table.seat_count }, () => ({
      kind: "empty" as const,
    }));
    for (const seat of stored.seats) {
      const name = seat.user_name ?? "";
      this.seats[seat.seat] =
        seat.kind === "person" && seat.user_id !== null
          ? {
              kind: "person",
              user: { id: seat.user_id, name },
              guest: seat.user_is_guest,
              satAt: seat.sat_at,
            }
          : {
              kind: "bot",
              standsInFor:
                seat.stands_in_for === null
                  ? null
                  : { id: seat.stands_in_for, name },
            };
    }
    if (stored.game) {
      // The game that was in play when the server stopped. It goes on
      // from the last step that was saved. See `resume`.
      const { row, seats } = stored.game;
      const seatMap = JSON.parse(row.seat_map) as number[];
      const players: (GamePlayer | null)[] = seatMap.map(() => null);
      for (const seat of seats) {
        players[seat.seat] = {
          tableSeat: seat.table_seat,
          userId: seat.user_id,
          name: seat.name,
          control: seat.control,
        };
      }
      this.game = new GameRun(this.#gameHost(), {
        id: row.id,
        entry,
        seatMap,
        seats: JSON.parse(row.seats) as (SeatedPlayer | null)[],
        players,
        state: JSON.parse(row.state ?? "null"),
        seq: row.seq,
      });
    }
  }

  /**
   * Go on after a restart of the server. The clocks of the game start
   * anew: a person whose turn it was gets a whole turn again. A table that
   * was in play but has no game to go on with goes back to waiting, so it
   * is not stuck.
   */
  resume(): Promise<void> {
    return this.#run(async () => {
      if (this.game) {
        await this.game.advance();
      } else if (this.status === "playing") {
        await setTableWaiting(this.#ctx.db, this.id);
        this.status = "waiting";
      }
    });
  }

  /** Run one piece of work after all earlier work of this table. */
  #run<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work);
    this.#queue = result.catch(() => {});
    return result;
  }

  /** The seat number of a person, or -1. */
  seatOf(userId: string): number {
    return this.seats.findIndex(
      (seat) => seat.kind === "person" && seat.user.id === userId,
    );
  }

  /**
   * May this person know that the table exists? A guest sees only the
   * table they were invited to. A private table is seen by its host, by
   * the people who sit at it and by the members who were invited to it.
   */
  canSee(user: UserRow): boolean {
    if (this.status === "closed") return false;
    if (user.role === "guest") return user.guest_table_id === this.id;
    if (this.row.visibility === "open") return true;
    return (
      user.id === this.host.id ||
      this.seatOf(user.id) >= 0 ||
      (user.email !== null && this.#invited.has(user.email))
    );
  }

  /**
   * May this person invite others to the table? The host and the people
   * who sit at it may. A guest may not.
   */
  canInvite(user: UserRow): boolean {
    return (
      this.status !== "closed" &&
      user.role !== "guest" &&
      (user.id === this.host.id || this.seatOf(user.id) >= 0)
    );
  }

  /** Remember that an email was invited. Returns a way to undo it. */
  addInvited(email: string): () => void {
    if (this.#invited.has(email)) return () => {};
    this.#invited.add(email);
    return () => this.#invited.delete(email);
  }

  /** The seat a person would get, or the reason they get none. */
  #seatFor(user: UserRow, wanted: number | undefined): number {
    if (this.status === "closed") {
      throw new ApiFailure("table_closed", "This table is closed");
    }
    if (this.status === "playing" && !GAME_RULES[this.row.game].joinInPlay) {
      throw new ApiFailure("game_in_progress", "A game is in play");
    }
    if (wanted !== undefined) {
      const seat = this.seats[wanted];
      if (seat === undefined) {
        throw new ApiFailure("bad_request", "This table has no such seat");
      }
      if (seat.kind !== "empty") {
        throw new ApiFailure("seat_taken", "Someone else has this seat");
      }
      return wanted;
    }
    const free = this.seats.findIndex((seat) => seat.kind === "empty");
    if (free < 0) throw new ApiFailure("table_full", "No seat is free");
    return free;
  }

  /** Could this person sit down now? */
  #canSit(user: UserRow): boolean {
    if (this.#listener.seatedAt(user.id) !== undefined) return false;
    if (
      this.seats.some(
        (seat) => seat.kind === "bot" && seat.standsInFor?.id === user.id,
      )
    ) {
      return true;
    }
    try {
      this.#seatFor(user, undefined);
      return true;
    } catch {
      return false;
    }
  }

  /** The table as one person sees it. */
  info(user: UserRow): TableInfo {
    const mySeat = this.seatOf(user.id);
    const seats: SeatInfo[] = this.seats.map((seat) =>
      seat.kind === "person"
        ? {
            kind: "person",
            user: seat.user,
            guest: seat.guest,
            connected: false,
          }
        : seat,
    );
    return {
      id: this.id,
      game: this.row.game,
      variant: this.row.variant,
      name: this.row.name,
      host: this.host,
      visibility: this.row.visibility,
      botsAllowed: this.row.bots_allowed === 1,
      voice: this.row.voice === 1,
      turnSeconds: this.row.turn_seconds,
      stake: this.row.stake,
      options: JSON.parse(this.row.options) as GameOptions,
      status: this.status,
      seats,
      watchers: [],
      createdAt: this.row.created_at,
      you: {
        seat: mySeat >= 0 ? mySeat : null,
        isHost: user.id === this.host.id,
        canSit: this.#canSit(user),
        canStart: this.#startProblem(user) === null,
        canInvite: this.canInvite(user),
      },
    };
  }

  /** Take a seat: the one asked for, or the first free one. */
  sit(user: UserRow, wanted: number | undefined): Promise<void> {
    return this.#run(async () => {
      // Asking again for the seat I have changes nothing.
      const mine = this.seatOf(user.id);
      if (mine >= 0 && (wanted === undefined || wanted === mine)) return;
      if (this.#listener.seatedAt(user.id) !== undefined) {
        throw new ApiFailure("already_seated", "You sit at a table already");
      }
      // Did I leave during the game, and does a bot play for me? Then I
      // get that seat back, whatever seat I asked for.
      const kept = this.seats.findIndex(
        (other) => other.kind === "bot" && other.standsInFor?.id === user.id,
      );
      if (kept >= 0) {
        await this.#takeSeatBack(user, kept);
        return;
      }
      const seat = this.#seatFor(user, wanted);
      // Keep the place at once, so that a second request of the same
      // person, for this or another table, is refused while we save.
      this.#listener.seatChanged(user.id, this.id);
      const row: TableSeatRow = {
        table_id: this.id,
        seat,
        kind: "person",
        user_id: user.id,
        stands_in_for: null,
        sat_at: this.#ctx.now(),
      };
      try {
        await insertSeat(this.#ctx.db, row);
      } catch (error) {
        this.#listener.seatChanged(user.id, null);
        throw error;
      }
      this.seats[seat] = {
        kind: "person",
        user: { id: user.id, name: user.name },
        guest: user.role === "guest",
        satAt: row.sat_at,
      };
      this.#listener.changed(this);
    });
  }

  /**
   * Give up a seat for good. The table closes when no person is left.
   *
   * While a game is in play:
   * - If bots are allowed, a bot takes the seat and plays on. The person
   *   may take the seat back as long as the game runs.
   * - If not, a match ends: it cannot go on with a seat missing. In a
   *   game of hands, the hand is played to its end with the default
   *   action for that seat.
   */
  leave(userId: string): Promise<void> {
    return this.#run(async () => {
      const seat = this.seatOf(userId);
      if (seat < 0) throw new ApiFailure("not_seated", "You have no seat here");
      const person = this.seats[seat] as SeatState & { kind: "person" };
      const now = this.#ctx.now();
      const run = this.game;
      const gameSeat = run ? run.seatOf(userId) : -1;
      const lastPerson = !this.seats.some(
        (other, index) => other.kind === "person" && index !== seat,
      );

      if (lastPerson) {
        if (run) await this.#endGame(run, "table_closed", null, true);
        await closeTable(this.#ctx.db, this.id, now);
        this.status = "closed";
        this.seats.fill({ kind: "empty" });
      } else if (run && gameSeat >= 0 && this.row.bots_allowed === 1) {
        // A bot takes over. It keeps the seat for this person.
        await this.#ctx.db.transaction().execute(async (trx) => {
          await deleteSeat(trx, this.id, seat);
          await insertSeat(trx, {
            table_id: this.id,
            seat,
            kind: "bot",
            user_id: null,
            stands_in_for: userId,
            sat_at: now,
          });
          await setGameSeatControl(trx, run.id, gameSeat, "bot", now);
        });
        this.seats[seat] = { kind: "bot", standsInFor: person.user };
        await run.setControl(gameSeat, "bot");
      } else if (run && gameSeat >= 0 && this.entry.mode === "match") {
        await deleteSeat(this.#ctx.db, this.id, seat);
        this.seats[seat] = { kind: "empty" };
        await this.#endGame(run, "player_left", null);
      } else {
        await this.#ctx.db.transaction().execute(async (trx) => {
          await deleteSeat(trx, this.id, seat);
          if (run && gameSeat >= 0) {
            await setGameSeatControl(trx, run.id, gameSeat, "auto", now);
          }
        });
        this.seats[seat] = { kind: "empty" };
        if (run && gameSeat >= 0) await run.setControl(gameSeat, "auto");
      }
      this.#listener.seatChanged(userId, null);
      this.#listener.changed(this);
    });
  }

  /** A person who left during the game takes the seat back from the bot. */
  async #takeSeatBack(user: UserRow, seat: number): Promise<void> {
    const now = this.#ctx.now();
    const run = this.game;
    const gameSeat = run
      ? run.players.findIndex(
          (player) => player?.tableSeat === seat && player.userId === user.id,
        )
      : -1;
    this.#listener.seatChanged(user.id, this.id);
    try {
      await this.#ctx.db.transaction().execute(async (trx) => {
        await deleteSeat(trx, this.id, seat);
        await insertSeat(trx, {
          table_id: this.id,
          seat,
          kind: "person",
          user_id: user.id,
          stands_in_for: null,
          sat_at: now,
        });
        if (run && gameSeat >= 0) {
          await setGameSeatControl(trx, run.id, gameSeat, "person", null);
        }
      });
    } catch (error) {
      this.#listener.seatChanged(user.id, null);
      throw error;
    }
    this.seats[seat] = {
      kind: "person",
      user: { id: user.id, name: user.name },
      guest: user.role === "guest",
      satAt: now,
    };
    if (run && gameSeat >= 0) await run.setControl(gameSeat, "person");
    this.#listener.changed(this);
  }

  /** Why this person cannot start a game now, or `null` if they can. */
  #startProblem(user: UserRow): ApiFailure | null {
    if (this.status === "closed") {
      return new ApiFailure("table_closed", "This table is closed");
    }
    if (this.status !== "waiting") {
      return new ApiFailure("game_in_progress", "A game is in play");
    }
    if (this.seatOf(user.id) < 0) {
      return new ApiFailure("not_seated", "Sit down first");
    }
    // The host starts. If the host is not at the table, anyone seated may.
    if (user.id !== this.host.id && this.seatOf(this.host.id) >= 0) {
      return new ApiFailure("forbidden", "The host starts the game");
    }
    const people = this.seats.filter((seat) => seat.kind === "person").length;
    const players = this.row.bots_allowed === 1 ? this.seats.length : people;
    if (players < this.entry.game.minSeats) {
      return new ApiFailure("not_enough_players", "Not enough players yet");
    }
    return null;
  }

  /** What the game in play needs from this table. */
  #gameHost(): GameHost {
    return {
      enqueue: (work) => {
        void this.#run(work).catch((error: unknown) => {
          this.#ctx.log.error(
            `A game at table ${this.id} could not go on: ${String(error)}`,
          );
        });
      },
      turnMs:
        this.row.turn_seconds === null ? null : this.row.turn_seconds * 1000,
      botDelayMs: this.#ctx.config.botDelayMs,
      now: () => this.#ctx.now(),
      save: (run) => saveGameStep(this.#ctx.db, run.id, run.state, run.seq),
      announce: (_run, step) => this.#listener.gameMoved?.(this, step),
      finished: (run, result) => this.#endGame(run, "finished", result),
      warn: (message) => this.#ctx.log.warn(message),
    };
  }

  /**
   * Start a game. If bots are allowed, they fill the empty seats. The
   * game gets a fresh secret seed.
   */
  start(user: UserRow): Promise<void> {
    return this.#run(async () => {
      const problem = this.#startProblem(user);
      if (problem) throw problem;
      const now = this.#ctx.now();

      const botSeats: TableSeatRow[] = [];
      if (this.row.bots_allowed === 1) {
        this.seats.forEach((seat, index) => {
          if (seat.kind !== "empty") return;
          botSeats.push({
            table_id: this.id,
            seat: index,
            kind: "bot",
            user_id: null,
            stands_in_for: null,
            sat_at: now,
          });
        });
      }
      const isBot = (index: number) =>
        botSeats.some((bot) => bot.seat === index);
      const seated: (SeatedPlayer | null)[] = this.seats.map((seat, index) =>
        seat.kind === "person"
          ? { userId: seat.user.id }
          : seat.kind === "bot" || isBot(index)
            ? { userId: null }
            : null,
      );

      const seed = newSeed();
      const options = JSON.parse(this.row.options) as GameOptions;
      const { step, seatMap } = this.entry.start({
        seats: seated,
        variant: this.row.variant,
        options,
        carry: this.#carry,
        seed,
      });

      const players: (GamePlayer | null)[] = seatMap.map((tableSeat) => {
        const seat = this.seats[tableSeat];
        if (seat?.kind === "person") {
          return {
            tableSeat,
            userId: seat.user.id,
            name: seat.user.name,
            control: "person",
          };
        }
        if (seated[tableSeat]) {
          return { tableSeat, userId: null, name: "Bot", control: "bot" };
        }
        return null;
      });

      const game: GameRow = {
        id: newId(),
        table_id: this.id,
        game: this.row.game,
        variant: this.row.variant,
        options: this.row.options,
        seed,
        stake: this.row.stake,
        seat_map: JSON.stringify(seatMap),
        seats: JSON.stringify(seated),
        status: "active",
        end_reason: null,
        state: JSON.stringify(step.state),
        seq: 0,
        result: null,
        started_at: now,
        ended_at: null,
      };
      const gameSeats: GameSeatRow[] = players.flatMap((player, seat) =>
        player
          ? [
              {
                game_id: game.id,
                seat,
                table_seat: player.tableSeat,
                user_id: player.userId,
                name: player.name,
                control: player.control,
                left_at: null,
              },
            ]
          : [],
      );
      await insertGame(this.#ctx.db, game, gameSeats, botSeats);

      for (const bot of botSeats) {
        this.seats[bot.seat] = { kind: "bot", standsInFor: null };
      }
      this.status = "playing";
      const run = new GameRun(this.#gameHost(), {
        id: game.id,
        entry: this.entry,
        seatMap,
        seats: seated,
        players,
        state: step.state,
        seq: 0,
      });
      this.game = run;
      this.#listener.changed(this);
      this.#listener.gameMoved?.(this, { events: step.events });
      await run.advance(this.entry.pauseAfter?.(step.events) ?? 0);
    });
  }

  /** Play one action for a person. See `GameRun.actFor`. */
  act(
    userId: string,
    gameId: string,
    seq: number,
    action: unknown,
  ): Promise<void> {
    return this.#run(async () => {
      const run = this.game;
      if (!run || run.id !== gameId) {
        throw new ApiFailure("stale_action", "This game is not in play");
      }
      await run.actFor(userId, seq, action);
    });
  }

  /**
   * End the game in play: save it as the record, take what it leaves for
   * the next game, send the bots away and go back to waiting.
   */
  async #endGame(
    run: GameRun,
    reason: "finished" | "player_left" | "table_closed",
    result: unknown,
    /** The table closes right after this: do not show it as waiting. */
    closing = false,
  ): Promise<void> {
    run.stop();
    if (reason === "finished" && this.entry.finish) {
      this.#carry = this.entry.finish({
        state: run.state,
        result,
        seats: run.seats,
        seatMap: run.seatMap,
        carry: this.#carry,
      });
    }
    await endGame(this.#ctx.db, {
      gameId: run.id,
      tableId: this.id,
      status: reason === "finished" ? "finished" : "abandoned",
      reason,
      result,
      now: this.#ctx.now(),
      carry:
        this.#carry === null || this.#carry === undefined
          ? null
          : JSON.stringify(this.#carry),
      tableStatus: "waiting",
      removeBots: true,
    });
    this.game = null;
    this.status = "waiting";
    this.seats.forEach((seat, index) => {
      if (seat.kind === "bot") this.seats[index] = { kind: "empty" };
    });
    this.#listener.gameOver?.(this, run.id, reason, result);
    if (!closing) this.#listener.changed(this);
  }
}
