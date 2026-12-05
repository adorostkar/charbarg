import {
  type ChatMessage,
  CLOSE_CODES,
  GAME_RULES,
  type GameMessage,
  type GameOptions,
  type PublicUser,
  type Reaction,
  type SeatInfo,
  type TableInfo,
  type TablePublic,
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
import { RateLimiter } from "../util/rate-limit.ts";
import { newId } from "../util/secrets.ts";
import type { Connection } from "./connection.ts";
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

/** How many chat lines a table keeps for people who come later. */
const CHAT_HISTORY = 50;

/** A seat of a table, as the server keeps it in memory. */
export type SeatState =
  | { kind: "empty" }
  | { kind: "person"; user: PublicUser; guest: boolean; satAt: number }
  | { kind: "bot"; standsInFor: PublicUser | null };

/** What a table tells the lobby. */
export interface TableListener {
  /** Is this person seated at some table? */
  seatedAt(userId: string): string | undefined;
  /** Does this person have the lobby open right now? */
  inLobby(userId: string): boolean;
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
  /** The open sockets to this table: players and watchers. */
  readonly #connections = new Set<Connection>();
  /**
   * The last chat lines, oldest first. They live in memory only: a
   * restart of the server forgets them.
   */
  readonly #chat: ChatMessage[] = [];
  /** Chat lines and reactions of one person: 8 in ten seconds. */
  readonly #talk: RateLimiter;
  /**
   * The clock of each seated person who is not here. When it runs out,
   * the person has left for good.
   */
  readonly #grace = new Map<string, NodeJS.Timeout>();
  /** The server is stopping: start no clock any more. */
  #shutDown = false;
  /** At a table of hands: the clock that starts the next hand. */
  #nextHand: NodeJS.Timeout | null = null;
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
    this.#talk = new RateLimiter(8, 10_000, ctx.now);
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
      } else if (this.status === "playing" && this.entry.mode === "hands") {
        // The server stopped between two hands. The next one comes.
        this.#scheduleNextHand();
      } else if (this.status === "playing") {
        await setTableWaiting(this.#ctx.db, this.id);
        this.status = "waiting";
      }
      // Nobody has a connection yet. Everyone gets the time to come back.
      this.#checkPresence();
    });
  }

  /**
   * Is this seated person here? At a table in play, "here" means an open
   * socket to the table. While the table waits for players, having the
   * lobby open counts too: a host may look for friends there.
   */
  #isHere(userId: string): boolean {
    return (
      this.#isConnected(userId) ||
      (this.status === "waiting" && this.#listener.inLobby(userId))
    );
  }

  /**
   * Start the clock of every seated person who is not here, and stop the
   * clock of everyone who is. A person whose clock runs out has left for
   * good: see `leave` for what that means while a game is in play.
   */
  #checkPresence(): void {
    if (this.status === "closed" && this.#nextHand) {
      clearTimeout(this.#nextHand);
      this.#nextHand = null;
    }
    if (this.status === "closed" || this.#shutDown) {
      for (const timer of this.#grace.values()) clearTimeout(timer);
      this.#grace.clear();
      return;
    }
    const seated = new Set<string>();
    for (const seat of this.seats) {
      if (seat.kind !== "person") continue;
      const userId = seat.user.id;
      seated.add(userId);
      const here = this.#isHere(userId);
      const timer = this.#grace.get(userId);
      if (here && timer) {
        clearTimeout(timer);
        this.#grace.delete(userId);
      } else if (!here && !timer) {
        const clock = setTimeout(() => {
          void this.#run(async () => {
            // The person may have come back, or left, in the meantime.
            if (this.#grace.get(userId) !== clock) return;
            this.#grace.delete(userId);
            if (this.seatOf(userId) < 0 || this.#isHere(userId)) return;
            await this.#leaveNow(userId);
          }).catch((error: unknown) => {
            this.#ctx.log.error(
              `Could not free the seat of a player who is gone: ${String(error)}`,
            );
          });
        }, this.#ctx.config.seatGraceSeconds * 1000);
        // A clock must not keep the server from stopping.
        clock.unref();
        this.#grace.set(userId, clock);
      }
    }
    // A person who has no seat any more needs no clock.
    for (const [userId, timer] of this.#grace) {
      if (seated.has(userId)) continue;
      clearTimeout(timer);
      this.#grace.delete(userId);
    }
  }

  /**
   * The server stops. Stop every clock of this table: of the game and of
   * the seats. Nothing is saved or changed: the table and its game go on
   * when the server starts again.
   */
  shutdown(): void {
    // Sockets close while the server stops. That must not start the
    // clock of anyone: the server is going away, not the players.
    this.#shutDown = true;
    this.game?.stop();
    for (const timer of this.#grace.values()) clearTimeout(timer);
    this.#grace.clear();
    if (this.#nextHand) clearTimeout(this.#nextHand);
    this.#nextHand = null;
  }

  /**
   * At a table of hands: start the next hand after the wait, with the
   * people who are seated then. If too few are left, the table goes back
   * to waiting.
   */
  #scheduleNextHand(): void {
    if (this.#shutDown || this.#nextHand) return;
    const clock = setTimeout(() => {
      void this.#run(async () => {
        if (this.#nextHand !== clock) return;
        this.#nextHand = null;
        if (this.status !== "playing" || this.game) return;
        const people = this.seats.filter(
          (seat) => seat.kind === "person",
        ).length;
        // The bots that the host put on seats play too.
        const players = this.seats.filter(
          (seat) => seat.kind !== "empty",
        ).length;
        if (people > 0 && players >= this.entry.game.minSeats) {
          await this.#begin();
          return;
        }
        await this.#backToWaiting();
      }).catch((error: unknown) => {
        this.#ctx.log.error(
          `Could not start the next hand at table ${this.id}: ${String(error)}`,
        );
      });
    }, this.#ctx.config.nextHandSeconds * 1000);
    // A clock must not keep the server from stopping.
    clock.unref();
    this.#nextHand = clock;
  }

  /**
   * No hand goes on: the table waits for someone to start again. The
   * bots keep their seats: the host put them there.
   */
  async #backToWaiting(): Promise<void> {
    await setTableWaiting(this.#ctx.db, this.id);
    this.status = "waiting";
    this.#changed();
  }

  /** The lobby sockets of a person at this table changed. */
  presenceChanged(): Promise<void> {
    return this.#run(async () => this.#checkPresence());
  }

  /** Run one piece of work after all earlier work of this table. */
  #run<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work);
    this.#queue = result.catch(() => {});
    return result;
  }

  #isConnected(userId: string): boolean {
    for (const connection of this.#connections) {
      if (connection.user.id === userId) return true;
    }
    return false;
  }

  /** The table changed: tell the lobby and everyone at the table. */
  #changed(): void {
    this.#checkPresence();
    this.#listener.changed(this);
    for (const connection of this.#connections) {
      connection.send({ type: "table", table: this.info(connection.user) });
    }
    if (this.status === "closed") {
      for (const connection of this.#connections) {
        connection.close(CLOSE_CODES.tableClosed);
      }
      this.#connections.clear();
    }
  }

  /** The game moved one step: give every connection its own picture. */
  #moved(step: GameStep): void {
    this.#listener.gameMoved?.(this, step);
    for (const connection of this.#connections) {
      const message = this.#gameMessage(connection, step.events);
      if (message) connection.send(message);
    }
  }

  /**
   * The game as one connection may see it: the view of the person's own
   * seat, or the spectator view. The events hold only public facts.
   */
  #gameMessage(connection: Connection, events: unknown[]): GameMessage | null {
    const run = this.game;
    if (!run) return null;
    return {
      type: "game",
      gameId: run.id,
      seq: run.seq,
      seatMap: run.seatMap,
      view: run.view(connection.user.id),
      events,
      turn: run.turn(),
      now: this.#ctx.now(),
    };
  }

  /**
   * A person opened a socket to this table. A seated person plays through
   * it. Anyone else watches. The first messages are the table and, if a
   * game is in play, the game as this person may see it.
   */
  connect(connection: Connection): Promise<void> {
    return this.#run(async () => {
      if (this.status === "closed") {
        connection.close(CLOSE_CODES.tableClosed);
        return;
      }
      this.#connections.add(connection);
      connection.send({ type: "chatHistory", messages: [...this.#chat] });
      const game = this.#gameMessage(connection, []);
      if (game) connection.send(game);
      // Everyone sees the new watcher, or that the player is connected.
      this.#changed();
    });
  }

  /**
   * Who may talk at the table: the people who sit at it. A person who
   * watches can read the chat and cannot write.
   */
  #talker(connection: Connection): { seat: number; from: PublicUser } {
    const seat = this.seatOf(connection.user.id);
    if (seat < 0) {
      throw new ApiFailure("not_seated", "Only the people at the table talk");
    }
    if (!this.#talk.allow(connection.user.id)) {
      throw new ApiFailure("rate_limited", "Too many messages. Wait a little.");
    }
    return {
      seat,
      from: { id: connection.user.id, name: connection.user.name },
    };
  }

  /** A chat line from a seated person, to everyone at the table. */
  chat(connection: Connection, text: string): Promise<void> {
    return this.#run(async () => {
      const { from } = this.#talker(connection);
      const message: ChatMessage = {
        id: newId(),
        from,
        text,
        at: this.#ctx.now(),
      };
      this.#chat.push(message);
      if (this.#chat.length > CHAT_HISTORY) this.#chat.shift();
      for (const other of this.#connections) {
        other.send({ type: "chat", message });
      }
    });
  }

  /** A quick reaction from a seated person, to everyone at the table. */
  reaction(connection: Connection, reaction: Reaction): Promise<void> {
    return this.#run(async () => {
      const { seat, from } = this.#talker(connection);
      for (const other of this.#connections) {
        other.send({
          type: "reaction",
          from,
          seat,
          reaction,
          at: this.#ctx.now(),
        });
      }
    });
  }

  /** A socket to this table was closed. */
  disconnect(connection: Connection): Promise<void> {
    return this.#run(async () => {
      if (!this.#connections.delete(connection)) return;
      this.#changed();
    });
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

  /** Tell the lobby and the people at the table that the table changed. */
  announce(): void {
    this.#changed();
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
      if (seat.kind !== "empty" && this.#yieldingBot(wanted) !== wanted) {
        throw new ApiFailure("seat_taken", "Someone else has this seat");
      }
      return wanted;
    }
    const free = this.seats.findIndex((seat) => seat.kind === "empty");
    if (free >= 0) return free;
    const bot = this.#yieldingBot(undefined);
    if (bot < 0) throw new ApiFailure("table_full", "No seat is free");
    return bot;
  }

  /**
   * At a table of hands, a bot gives up its seat to a person when no
   * other seat is free. This is the seat of that bot: the one asked for,
   * or the first one. -1 if no bot gives up a seat now.
   */
  #yieldingBot(wanted: number | undefined): number {
    if (this.entry.mode !== "hands") return -1;
    if (this.seats.some((seat) => seat.kind === "empty")) return -1;
    return wanted === undefined
      ? this.seats.findIndex((seat) => seat.kind === "bot")
      : this.seats[wanted]?.kind === "bot"
        ? wanted
        : -1;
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

  /** The part of the table that is the same for everyone. */
  publicInfo(): TablePublic {
    const seats: SeatInfo[] = this.seats.map((seat) =>
      seat.kind === "person"
        ? {
            kind: "person",
            user: seat.user,
            guest: seat.guest,
            connected: this.#isConnected(seat.user.id),
          }
        : seat,
    );
    // People with an open socket who do not sit here, once each.
    const watchers = new Map<string, PublicUser>();
    for (const { user: other } of this.#connections) {
      if (this.seatOf(other.id) < 0) {
        watchers.set(other.id, { id: other.id, name: other.name });
      }
    }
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
      watchers: [...watchers.values()],
      createdAt: this.row.created_at,
    };
  }

  /** The table as one person sees it. */
  info(user: UserRow): TableInfo {
    const mySeat = this.seatOf(user.id);
    return {
      ...this.publicInfo(),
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
      if (this.seats[seat]!.kind === "bot") {
        // A bot gives up this seat: see `#yieldingBot`.
        try {
          await this.#removeBotNow(seat);
        } catch (error) {
          this.#listener.seatChanged(user.id, null);
          throw error;
        }
      }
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
      this.#changed();
    });
  }

  /** Why this person cannot put bots on seats or take them off. */
  #botProblem(user: UserRow): ApiFailure | null {
    if (this.status === "closed") {
      return new ApiFailure("table_closed", "This table is closed");
    }
    if (this.entry.mode !== "hands") {
      return new ApiFailure(
        "bad_request",
        "At this table the bots sit down by themselves when the game starts",
      );
    }
    if (this.row.bots_allowed !== 1) {
      return new ApiFailure("forbidden", "This table allows no bots");
    }
    if (user.id !== this.host.id) {
      return new ApiFailure("forbidden", "Only the host seats the bots");
    }
    return null;
  }

  /**
   * The host puts a bot on an empty seat of a table of hands: the seat
   * asked for, or the first free one. The bot plays from the next hand.
   */
  addBot(user: UserRow, wanted: number | undefined): Promise<void> {
    return this.#run(async () => {
      const problem = this.#botProblem(user);
      if (problem) throw problem;
      const seat =
        wanted ?? this.seats.findIndex((other) => other.kind === "empty");
      if (seat < 0) throw new ApiFailure("table_full", "No seat is free");
      const there = this.seats[seat];
      if (there === undefined) {
        throw new ApiFailure("bad_request", "This table has no such seat");
      }
      if (there.kind !== "empty") {
        throw new ApiFailure("seat_taken", "This seat is taken");
      }
      await insertSeat(this.#ctx.db, {
        table_id: this.id,
        seat,
        kind: "bot",
        user_id: null,
        stands_in_for: null,
        sat_at: this.#ctx.now(),
      });
      this.seats[seat] = { kind: "bot", standsInFor: null };
      this.#changed();
    });
  }

  /** The host takes the bot off a seat of a table of hands. */
  removeBot(user: UserRow, seat: number): Promise<void> {
    return this.#run(async () => {
      const problem = this.#botProblem(user);
      if (problem) throw problem;
      if (this.seats[seat]?.kind !== "bot") {
        throw new ApiFailure("bad_request", "No bot sits on this seat");
      }
      await this.#removeBotNow(seat);
      this.#changed();
    });
  }

  /**
   * Free the seat of a bot at a table of hands. If the bot is in the
   * hand in play, that hand is played to its end with the default action
   * for its seat. Call it inside the queue of the table.
   */
  async #removeBotNow(seat: number): Promise<void> {
    const run = this.game;
    const gameSeat = run
      ? run.players.findIndex(
          (player) => player?.tableSeat === seat && player.control === "bot",
        )
      : -1;
    await this.#ctx.db.transaction().execute(async (trx) => {
      await deleteSeat(trx, this.id, seat);
      if (run && gameSeat >= 0) {
        await setGameSeatControl(
          trx,
          run.id,
          gameSeat,
          "auto",
          this.#ctx.now(),
        );
      }
    });
    this.seats[seat] = { kind: "empty" };
    if (run && gameSeat >= 0) await run.setControl(gameSeat, "auto");
  }

  /**
   * Give up a seat for good. The table closes when no person is left.
   *
   * While a game is in play:
   * - In a match with bots allowed, a bot takes the seat and plays on.
   *   The person may take the seat back as long as the match runs.
   * - A match without bots ends: it cannot go on with a seat missing.
   * - In a game of hands, the hand is played to its end with the default
   *   action for that seat. No bot takes the seat: there, only the host
   *   seats bots.
   */
  leave(userId: string): Promise<void> {
    return this.#run(() => this.#leaveNow(userId));
  }

  /** The work of `leave`. Call it inside the queue of the table. */
  async #leaveNow(userId: string): Promise<void> {
    {
      const seat = this.seatOf(userId);
      if (seat < 0) throw new ApiFailure("not_seated", "You have no seat here");
      const person = this.seats[seat] as SeatState & { kind: "person" };
      const now = this.#ctx.now();
      const run = this.game;
      const gameSeat = run ? run.seatOf(userId) : -1;
      const lastPerson = !this.seats.some(
        (other, index) => other.kind === "person" && index !== seat,
      );

      // The record of the game must say who left it.
      const left = gameSeat >= 0 ? { gameSeat, tableSeat: seat } : undefined;

      if (lastPerson) {
        if (run) await this.#endGame(run, "table_closed", null, true, left);
        await closeTable(this.#ctx.db, this.id, now);
        this.status = "closed";
        this.seats.fill({ kind: "empty" });
      } else if (
        run &&
        gameSeat >= 0 &&
        this.entry.mode === "match" &&
        this.row.bots_allowed === 1
      ) {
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
        // The seat is freed and the game ends in one change.
        await this.#endGame(run, "player_left", null, false, left);
        this.seats[seat] = { kind: "empty" };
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
      this.#changed();
    }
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
    this.#changed();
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
    const match = this.entry.mode === "match";
    const people = this.seats.filter((seat) => seat.kind === "person").length;
    const taken = this.seats.filter((seat) => seat.kind !== "empty").length;
    // In a match, bots fill the empty seats if they are allowed. At a
    // table of hands only the bots that the host seated play.
    const players =
      match && this.row.bots_allowed === 1 ? this.seats.length : taken;
    // A match needs every seat of the table: the host chose how many
    // play. A game of hands starts as soon as enough players are there.
    const needed = match ? this.seats.length : this.entry.game.minSeats;
    if (people < 1 || players < needed) {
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
      actTogetherMs: this.#ctx.config.actTogetherSeconds * 1000,
      now: () => this.#ctx.now(),
      save: (run) => saveGameStep(this.#ctx.db, run.id, run.state, run.seq),
      announce: (_run, step) => this.#moved(step),
      finished: (run, result) => this.#endGame(run, "finished", result),
      warn: (message) => this.#ctx.log.warn(message),
    };
  }

  /**
   * Start a game. In a match, bots fill the empty seats if they are
   * allowed. The game gets a fresh secret seed.
   *
   * At a table of hands (21, poker) this starts the first hand. After
   * that the hands follow each other by themselves: see `#endGame`.
   */
  start(user: UserRow): Promise<void> {
    return this.#run(async () => {
      const problem = this.#startProblem(user);
      if (problem) throw problem;
      await this.#begin();
    });
  }

  /**
   * Begin a game with the people and bots who are seated now. Call it
   * inside the queue of the table.
   */
  async #begin(): Promise<void> {
    {
      const now = this.#ctx.now();

      const botSeats: TableSeatRow[] = [];
      if (this.row.bots_allowed === 1 && this.entry.mode === "match") {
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
      this.#changed();
      await run.advance(this.entry.pauseAfter?.(step.events) ?? 0, () =>
        this.#moved({ events: step.events }),
      );
    }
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
    /** The person whose leaving ends the game. */
    left?: { gameSeat: number; tableSeat: number },
  ): Promise<void> {
    run.stop();
    // A hand that was played to its end is followed by the next one. The
    // table stays in play, and the bots stay in their seats.
    const goesOn = reason === "finished" && this.entry.mode === "hands";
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
      tableStatus: goesOn ? "playing" : "waiting",
      // The bots of a match leave when it is over. At a table of hands
      // they stay until the host takes them off.
      removeBots: this.entry.mode === "match",
      ...(left ? { left } : {}),
    });
    this.game = null;
    if (goesOn) {
      this.#scheduleNextHand();
    } else {
      this.status = "waiting";
      if (this.entry.mode === "match") {
        this.seats.forEach((seat, index) => {
          if (seat.kind === "bot") this.seats[index] = { kind: "empty" };
        });
      }
    }
    this.#listener.gameOver?.(this, run.id, reason, result);
    for (const connection of this.#connections) {
      connection.send({ type: "gameOver", gameId: run.id, reason, result });
    }
    if (!closing) this.#changed();
  }
}
