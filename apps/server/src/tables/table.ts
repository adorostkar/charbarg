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
import { createRng, seedRng } from "@charbarg/engine";
import { randomInt } from "node:crypto";
import type { Context } from "../context.ts";
import type {
  Db,
  GameRow,
  GameSeatRow,
  PokerVisitRow,
  TableRow,
  TableSeatRow,
  UserRow,
} from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { RateLimiter } from "../util/rate-limit.ts";
import { newId } from "../util/secrets.ts";
import { randomOrder } from "../util/shuffle.ts";
import type { Connection } from "./connection.ts";
import { testBotSeed, testGameSeed, testSeatSeed } from "./test-deals.ts";
import {
  type GameHost,
  type GamePlayer,
  GameRun,
  type GameStep,
  newSeed,
} from "./game-run.ts";
import type {
  GameEnd,
  HostedGame,
  SeatedPlayer,
  TableSettings,
} from "./registry.ts";
import {
  emptySheet,
  sheetFor,
  type StoredSheet,
  withHand,
  withStayOver,
} from "./sheet.ts";
import {
  answerTableInvites,
  closeTable,
  closeTableIn,
  countGames,
  deleteSeat,
  endGame,
  insertGame,
  insertSeat,
  insertVisits,
  moveSeats,
  renameGameSeat,
  saveGameStep,
  saveLeavers,
  saveSeatChips,
  saveSheet,
  setGameSeatControl,
  setTableWaiting,
  type StoredTable,
  type StoredTableInvite,
} from "./store.ts";

/** How many chat lines a table keeps for people who come later. */
const CHAT_HISTORY = 50;

/** A seat of a table, as the server keeps it in memory. */
export type SeatState =
  | { kind: "empty" }
  | {
      kind: "person";
      user: PublicUser;
      guest: boolean;
      satAt: number;
      /** The chips after the last hand. `null` at a table with no chips. */
      chips: number | null;
      /** The buy-ins of this stay: how many, and all together. */
      buyIns: number;
      boughtIn: number;
    }
  | { kind: "bot"; standsInFor: PublicUser | null; chips: number | null };

/** The seat rows of a table with no chips have no chips. */
const NO_CHIPS = { chips: null, buy_ins: null, bought_in: null };

/** What a hand that was played to its end changes at a table with chips. */
interface HandPlan {
  sheet: StoredSheet;
  /** The new chips of the seats that played and are still taken. */
  seats: { seat: number; chips: number; buyIns: number; boughtIn: number }[];
  /** The seats of bots that have no chips left. They leave. */
  bustedBots: number[];
  /** The stays of people who left in the hand. They are over now. */
  staysOver: StayOver[];
}

/** How a person gave up a seat: by hand, or by being away too long. */
type LeftWhy = "left" | "away";

/** The last time a person gave up a seat at a table. */
interface Leave {
  at: number;
  why: LeftWhy;
  /** The game that was in play then, if the person played in it. */
  gameId: string | null;
}

/** A stay of a person at a table with chips that is over. */
interface StayOver {
  user: PublicUser;
  buyIns: number;
  boughtIn: number;
  leftWith: number;
}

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
  /** The person who opened the table. The name may change: see `rename`. */
  host: PublicUser;
  readonly entry: HostedGame;
  readonly seats: SeatState[];
  status: TableStatus;
  /** The game in play, or `null`. */
  game: GameRun | null = null;

  readonly #ctx: Context;
  readonly #listener: TableListener;
  /** The emails that were invited to this table, in lower case. */
  readonly #invited: Map<string, Omit<StoredTableInvite, "email">>;
  /**
   * What the last game left for the next one. It can hold hidden cards
   * and never leaves the server.
   */
  #carry: unknown;
  /**
   * At a table with chips: the part of the score sheet that the seats do
   * not hold. `null` at a table of a game with no chips.
   */
  #sheet: StoredSheet | null;
  /**
   * The people who gave up a seat here and did not sit down again, by
   * user id. Each of them can read their own entry: see `info`.
   */
  #leavers: Record<string, Leave>;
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
  readonly #grace = new Map<string, { timer: NodeJS.Timeout; until: number }>();
  /** The server is stopping: start no clock any more. */
  #shutDown = false;
  /** At a table of hands: the clock that starts the next hand. */
  #nextHand: NodeJS.Timeout | null = null;
  /** When that clock runs out, on the clock of the server. */
  #nextHandAt: number | null = null;
  /** How many times the seats of this table were mixed. */
  #mixes = 0;
  /** Did the last try to start a game fail for a fault of the server? */
  #startFailed = false;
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
    // The newest invite of an address is the one that counts.
    this.#invited = new Map(
      stored.invites.map(({ email, ...invite }) => [email, invite]),
    );
    this.#talk = new RateLimiter(8, 10_000, ctx.now);
    this.#carry =
      stored.table.carry === null ? null : JSON.parse(stored.table.carry);
    this.#leavers =
      stored.table.leavers === null
        ? {}
        : (JSON.parse(stored.table.leavers) as Record<string, Leave>);
    this.#sheet = !entry.chips
      ? null
      : stored.table.sheet === null
        ? emptySheet()
        : (JSON.parse(stored.table.sheet) as StoredSheet);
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
              chips: seat.chips,
              buyIns: seat.buy_ins ?? 0,
              boughtIn: seat.bought_in ?? 0,
            }
          : {
              kind: "bot",
              standsInFor:
                seat.stands_in_for === null
                  ? null
                  : { id: seat.stands_in_for, name },
              chips: seat.chips,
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
        ...this.#botSeed(row.seed),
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
    if (this.status === "closed") this.#stopNextHand();
    if (this.status === "closed" || this.#shutDown) {
      for (const { timer } of this.#grace.values()) clearTimeout(timer);
      this.#grace.clear();
      return;
    }
    const seated = new Set<string>();
    for (const seat of this.seats) {
      if (seat.kind !== "person") continue;
      const userId = seat.user.id;
      seated.add(userId);
      const here = this.#isHere(userId);
      const running = this.#grace.get(userId);
      if (here && running) {
        clearTimeout(running.timer);
        this.#grace.delete(userId);
      } else if (!here && !running) {
        const wait = this.#ctx.config.seatGraceSeconds * 1000;
        const clock = setTimeout(() => {
          void this.#run(async () => {
            // The person may have come back, or left, in the meantime.
            if (this.#grace.get(userId)?.timer !== clock) return;
            this.#grace.delete(userId);
            if (this.seatOf(userId) < 0 || this.#isHere(userId)) return;
            await this.#leaveNow(userId, "away");
          }).catch((error: unknown) => {
            this.#ctx.log.error(
              `Could not free the seat of a player who is gone: ${String(error)}`,
            );
          });
        }, wait);
        // A clock must not keep the server from stopping.
        clock.unref();
        this.#grace.set(userId, {
          timer: clock,
          until: this.#ctx.now() + wait,
        });
      }
    }
    // A person who has no seat any more needs no clock.
    for (const [userId, { timer }] of this.#grace) {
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
    for (const { timer } of this.#grace.values()) clearTimeout(timer);
    this.#grace.clear();
    this.#stopNextHand();
  }

  /**
   * At a table of hands: start the next hand after the wait, with the
   * people who are seated then. If too few are left, the table goes back
   * to waiting.
   */
  #scheduleNextHand(showMs = 0): void {
    if (this.#shutDown || this.#nextHand) return;
    // The end of the hand may need time to be seen, before the wait.
    const wait = showMs + this.#ctx.config.nextHandSeconds * 1000;
    const clock = setTimeout(() => {
      void this.#run(async () => {
        if (this.#nextHand !== clock) return;
        this.#stopNextHand();
        if (this.status !== "playing" || this.game) return;
        const people = this.seats.filter(
          (seat) => seat.kind === "person",
        ).length;
        // The bots that the host put on seats play too.
        const players = this.seats.filter((seat) => this.#plays(seat)).length;
        if (
          people > 0 &&
          players >= this.entry.game.minSeats &&
          this.#overTheLimit().length === 0
        ) {
          try {
            await this.#begin();
            return;
          } catch (error) {
            // The table must not stay "in play" with no hand. It waits,
            // and the people at it are told that the start failed.
            this.#startFailed = true;
            this.#ctx.log.error(
              `Could not start the next hand at table ${this.id}: ${String(error)}`,
            );
          }
        }
        await this.#backToWaiting();
      }).catch((error: unknown) => {
        this.#ctx.log.error(
          `Could not start the next hand at table ${this.id}: ${String(error)}`,
        );
      });
    }, wait);
    // A clock must not keep the server from stopping.
    clock.unref();
    this.#nextHand = clock;
    this.#nextHandAt = this.#ctx.now() + wait;
  }

  /** No next hand is coming by itself any more. */
  #stopNextHand(): void {
    if (this.#nextHand) clearTimeout(this.#nextHand);
    this.#nextHand = null;
    this.#nextHandAt = null;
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

  /**
   * The table seats that hold more chips than a game can take: see
   * `maxStack` of the game. Empty at nearly every table.
   */
  #overTheLimit(): number[] {
    const most = this.entry.chips?.maxStack;
    if (most === undefined || this.#sheet === null) return [];
    return this.seats.flatMap((seat, index) =>
      seat.kind !== "empty" && (seat.chips ?? 0) > most ? [index] : [],
    );
  }

  /** Why the table waits, when the seats do not show it. See the protocol. */
  #stopped(): TablePublic["stopped"] {
    if (this.status !== "waiting") return null;
    const seats = this.#overTheLimit();
    if (seats.length > 0) return { why: "stack_limit", seats };
    return this.#startFailed ? { why: "failed", seats: [] } : null;
  }

  /**
   * Does this seat get cards in the next game? At a table with chips, a
   * seat with no chips sits out.
   */
  #plays(seat: SeatState): boolean {
    return (
      seat.kind !== "empty" && (this.#sheet === null || (seat.chips ?? 0) > 0)
    );
  }

  /** The settings of this table that its game may need. */
  #settings(): TableSettings {
    return {
      variant: this.row.variant,
      options: JSON.parse(this.row.options) as GameOptions,
      stake: this.row.stake,
      chipValue: this.row.chip_value,
    };
  }

  /**
   * The chips a player gets on sitting down and on buying in again, or
   * `null` at a table of a game with no chips.
   */
  #buyIn(): number | null {
    return this.entry.chips?.buyIn(this.#settings()) ?? null;
  }

  /**
   * The seed of the next game: 256 secret random bits. Only on a test
   * server with TEST_DEAL_SEED it comes from that setting, the game and
   * which game of this table it is, so that the cards repeat.
   */
  async #newGameSeed(): Promise<string> {
    const setting = this.#ctx.config.testDealSeed;
    if (setting === null) return newSeed();
    const before = await countGames(this.#ctx.db, this.id);
    return testGameSeed(setting, this.row.game, before + 1);
  }

  /** Only on such a test server: the bots choose the same every time. */
  #botSeed(gameSeed: string): { botSeed?: string } {
    return this.#ctx.config.testDealSeed === null
      ? {}
      : { botSeed: testBotSeed(gameSeed) };
  }

  /** The lobby sockets of a person at this table changed. */
  presenceChanged(): Promise<void> {
    return this.#run(async () => {
      const before = [...this.#grace.keys()].join();
      this.#checkPresence();
      // A clock started or stopped: the table shows it at the seat.
      if ([...this.#grace.keys()].join() !== before) this.#changed();
    });
  }

  /**
   * A person has a new name. The table keeps the name of a person in
   * several places, so that it need not ask the database at every step.
   * All of them get the new name here, and everyone at the table is
   * told: the seats, the host, the invites the person made, a bot that
   * stands in for the person, the
   * players of the game in play, the score sheet with the people who
   * left and the last hands, and the open connections of the person,
   * which give the name to their chat lines and to the list of people
   * who watch. Chat lines that were sent keep the name they had.
   */
  rename(user: PublicUser): Promise<void> {
    return this.#run(async () => {
      if (this.status === "closed") return;
      // How many copies of the name were changed.
      let count = 0;
      const put = <T extends PublicUser | null>(other: T): T => {
        if (other === null || other.id !== user.id) return other;
        if (other.name === user.name) return other;
        count += 1;
        return { ...other, name: user.name } as T;
      };

      this.host = put(this.host);
      this.seats.forEach((seat, index) => {
        if (seat.kind === "person") {
          this.seats[index] = { ...seat, user: put(seat.user) };
        } else if (seat.kind === "bot") {
          this.seats[index] = { ...seat, standsInFor: put(seat.standsInFor) };
        }
      });
      for (const connection of this.#connections) {
        if (connection.user.id !== user.id) continue;
        if (connection.user.name !== user.name) count += 1;
        connection.user.name = user.name;
      }
      // The person who invited someone to this table.
      for (const invite of this.#invited.values()) invite.by = put(invite.by);

      // The score sheet is saved with the table.
      const sheet = this.#sheet;
      if (sheet) {
        const before = count;
        const next: StoredSheet = {
          ...sheet,
          gone: sheet.gone.map((line) => ({ ...line, user: put(line.user) })),
          leaving: sheet.leaving.map((line) => ({
            ...line,
            user: put(line.user),
          })),
          hands: sheet.hands.map((hand) => ({
            ...hand,
            results: hand.results.map((result) => ({
              ...result,
              user: put(result.user),
            })),
          })),
        };
        if (count > before) {
          await saveSheet(this.#ctx.db, this.id, next);
          this.#sheet = next;
        }
      }

      // The game in play, and its record for a restart.
      const run = this.game;
      const player = run?.players.find(
        (one) => one?.userId === user.id && one.name !== user.name,
      );
      if (run && player) {
        await renameGameSeat(this.#ctx.db, run.id, user.id, user.name);
        player.name = user.name;
        count += 1;
        this.#playersChanged();
      }
      if (count > 0) this.#changed();
    });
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
    // The part that is the same for everyone is made once, not once
    // for each connection: making it looks at every connection.
    const shared = this.publicInfo();
    for (const connection of this.#connections) {
      connection.send({
        type: "table",
        table: this.info(connection.user, shared),
      });
    }
    if (this.status === "closed") {
      for (const connection of this.#connections) {
        connection.close(CLOSE_CODES.tableClosed);
      }
      this.#connections.clear();
      // The guests of this table were logged out with it. Their other
      // open sockets, such as the one of the lobby, end too.
      this.#ctx.sockets.endGuestsOf(this.id);
    }
    // Last, so that whoever hears of the change sees its end: a closed
    // table has nobody at it any more.
    this.#listener.changed(this);
  }

  /** The game moved one step: give every connection its own picture. */
  #moved(step: GameStep): void {
    this.#listener.gameMoved?.(this, step);
    for (const connection of this.#connections) {
      const message = this.#gameMessage(connection, step);
      if (message) connection.send(message);
    }
  }

  /**
   * Who plays a seat of the game changed: a player left, or came back.
   * Everyone gets a new picture of the game, with no events.
   */
  #playersChanged(): void {
    for (const connection of this.#connections) {
      const message = this.#gameMessage(connection);
      if (message) connection.send(message);
    }
  }

  /**
   * The game as one connection may see it: the view of the person's own
   * seat, or the spectator view. The events hold only public facts.
   */
  #gameMessage(
    connection: Connection,
    step: GameStep = { events: [], timedOut: [] },
  ): GameMessage | null {
    const run = this.game;
    if (!run) return null;
    return {
      type: "game",
      gameId: run.id,
      seq: run.seq,
      seatMap: run.seatMap,
      players: run.players.map(
        (player) =>
          player && {
            user:
              player.userId === null
                ? null
                : { id: player.userId, name: player.name },
            // A person left if someone else plays the seat now. A bot
            // left if the host took it off its seat.
            left:
              player.userId === null
                ? player.control === "auto"
                : player.control !== "person",
          },
      ),
      view: run.view(connection.user.id),
      events: step.events,
      timedOut: step.timedOut,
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
      const game = this.#gameMessage(connection);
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
   * The open invite of a member to this table: someone invited them,
   * and they have not sat down at the table since.
   */
  #openInvite(user: { id: string; email: string | null }) {
    if (user.email === null || this.seatOf(user.id) >= 0) return null;
    const invite = this.#invited.get(user.email);
    return invite && !invite.answered ? invite : null;
  }

  /** When the open invite of this member was made, or `null`. */
  invitedAt(user: { id: string; email: string | null }): number | null {
    return this.#openInvite(user)?.at ?? null;
  }

  /**
   * A person sat down. If they were invited to this table, that invite
   * is answered: the table does not show as "you are invited" again
   * when they get up.
   */
  async #answerInvite(user: UserRow): Promise<void> {
    if (user.email === null) return;
    const invite = this.#invited.get(user.email);
    if (!invite || invite.answered) return;
    invite.answered = true;
    try {
      await answerTableInvites(
        this.#ctx.db,
        this.id,
        user.email,
        this.#ctx.now(),
      );
    } catch (error) {
      // The seat is taken. Only a restart of the server would show the
      // old invite again.
      this.#ctx.log.error(
        `Could not note the answer to an invite at table ${this.id}: ${String(error)}`,
      );
    }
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

  /**
   * Remember that a member was invited: who invited them, and when.
   * From now on the member may see the table, and it shows as "you are
   * invited" to them until they sit down. Returns a way to undo it.
   */
  invite(
    member: { id: string; email: string },
    by: PublicUser,
    at: number,
  ): () => void {
    const before = this.#invited.get(member.email);
    const invite = {
      by: { id: by.id, name: by.name },
      at,
      // A person who sits here has nothing to answer.
      answered: this.seatOf(member.id) >= 0,
    };
    this.#invited.set(member.email, invite);
    return () => {
      if (this.#invited.get(member.email) !== invite) return;
      if (before) this.#invited.set(member.email, before);
      else this.#invited.delete(member.email);
    };
  }

  /** The seat a person would get, or the reason they get none. */
  #seatFor(user: UserRow, wanted: number | undefined): number {
    if (this.status === "closed") {
      throw new ApiFailure("table_closed", "This table is closed");
    }
    if (this.status === "playing" && !GAME_RULES[this.row.game].joinInPlay) {
      throw new ApiFailure("game_in_progress", "A game is in play");
    }
    // A person who left in the hand in play still has chips in it. They
    // get them when the hand is over, and may sit down again then.
    if (this.#sheet?.leaving.some((leaver) => leaver.user?.id === user.id)) {
      throw new ApiFailure(
        "game_in_progress",
        "Your chips are still in the hand in play. Sit down when it is over.",
      );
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
            keptUntil: this.#grace.get(seat.user.id)?.until ?? null,
            chips: seat.chips,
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
      // A table from the time when the site had voice keeps its setting,
      // and shows it only while the site has voice.
      voice: this.row.voice === 1 && this.#ctx.config.voice !== null,
      turnSeconds: this.row.turn_seconds,
      stake: this.row.stake,
      options: JSON.parse(this.row.options) as GameOptions,
      status: this.status,
      seats,
      sheet: this.#sheet ? sheetFor(this.#sheet, this.seats) : null,
      chipValue: this.row.chip_value,
      nextHandAt: this.#nextHandAt,
      stopped: this.#stopped(),
      watchers: [...watchers.values()],
      createdAt: this.row.created_at,
    };
  }

  /**
   * The table as one person sees it. Whoever tells many people at once
   * passes the part that is the same for all of them: `publicInfo()`.
   */
  info(user: UserRow, shared: TablePublic = this.publicInfo()): TableInfo {
    const mySeat = this.seatOf(user.id);
    const invite = this.#openInvite(user);
    return {
      ...shared,
      you: {
        seat: mySeat >= 0 ? mySeat : null,
        isHost: user.id === this.host.id,
        canSit: this.#canSit(user),
        canStart: this.#startProblem(user) === null,
        canInvite: this.canInvite(user),
        canArrange: this.#arrangeProblem(user) === null,
        invited: invite ? { by: invite.by, at: invite.at } : null,
        left: this.#leavers[user.id] ?? null,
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
      // At a table with chips, sitting down is the first buy-in.
      const chips = this.#buyIn();
      const row: TableSeatRow = {
        table_id: this.id,
        seat,
        kind: "person",
        user_id: user.id,
        stands_in_for: null,
        sat_at: this.#ctx.now(),
        chips,
        buy_ins: chips === null ? null : 1,
        bought_in: chips,
      };
      // Sitting down again ends the story of the last leave.
      const leavers = this.#withoutLeave(user.id);
      try {
        if (leavers) {
          await this.#ctx.db.transaction().execute(async (trx) => {
            await insertSeat(trx, row);
            await saveLeavers(trx, this.id, leavers);
          });
          this.#leavers = leavers;
        } else {
          await insertSeat(this.#ctx.db, row);
        }
      } catch (error) {
        this.#listener.seatChanged(user.id, null);
        throw error;
      }
      this.seats[seat] = {
        kind: "person",
        user: { id: user.id, name: user.name },
        guest: user.role === "guest",
        satAt: row.sat_at,
        chips,
        buyIns: chips === null ? 0 : 1,
        boughtIn: chips ?? 0,
      };
      await this.#answerInvite(user);
      this.#changed();
    });
  }

  /**
   * Buy in again at a table with chips. Only a person with no chips left
   * may. They get the buy-in of the table and play from the next hand.
   */
  buyIn(user: UserRow): Promise<void> {
    return this.#run(async () => {
      if (this.status === "closed") {
        throw new ApiFailure("table_closed", "This table is closed");
      }
      const index = this.seatOf(user.id);
      if (index < 0) throw new ApiFailure("not_seated", "Sit down first");
      const chips = this.#buyIn();
      if (chips === null) {
        throw new ApiFailure("bad_request", "This game has no chips");
      }
      const seat = this.seats[index] as SeatState & { kind: "person" };
      if ((seat.chips ?? 0) > 0) {
        throw new ApiFailure("bad_request", "You still have chips");
      }
      const next = {
        chips,
        buyIns: seat.buyIns + 1,
        boughtIn: seat.boughtIn + chips,
      };
      await saveSeatChips(this.#ctx.db, this.id, index, next);
      this.seats[index] = { ...seat, ...next };
      this.#changed();
    });
  }

  /**
   * Why this person cannot arrange the seats now, or `null` if they
   * can. Only the host may, and only before a match. In a match the
   * seats are the sides, so they are fixed while it is in play. At a
   * table of hands people come and go as they like, and the host has
   * `addBot` and `removeBot`.
   */
  #arrangeProblem(user: UserRow): ApiFailure | null {
    if (this.status === "closed") {
      return new ApiFailure("table_closed", "This table is closed");
    }
    if (user.id !== this.host.id) {
      return new ApiFailure("forbidden", "Only the host arranges the seats");
    }
    if (this.entry.mode !== "match") {
      return new ApiFailure(
        "bad_request",
        "At this table everyone chooses their own seat",
      );
    }
    if (this.status !== "waiting") {
      return new ApiFailure(
        "game_in_progress",
        "The seats are fixed while a match is in play",
      );
    }
    return null;
  }

  /**
   * The host makes two seats change places. One of them may be free:
   * then a person moves to it.
   */
  swapSeats(user: UserRow, a: number, b: number): Promise<void> {
    return this.#run(async () => {
      const problem = this.#arrangeProblem(user);
      if (problem) throw problem;
      const first = this.seats[a];
      const second = this.seats[b];
      if (first === undefined || second === undefined) {
        throw new ApiFailure("bad_request", "This table has no such seat");
      }
      if (a === b) {
        throw new ApiFailure("bad_request", "These are the same seat");
      }
      if (first.kind === "empty" && second.kind === "empty") {
        throw new ApiFailure("bad_request", "Both seats are free");
      }
      const from = this.seats.map((_, seat) => seat);
      from[a] = b;
      from[b] = a;
      await this.#reseat(from);
    });
  }

  /**
   * The host mixes all seats at random: the people and the free seats.
   * Every order is as likely as the next. The order as it is now is
   * drawn again, so the host always sees that something happened.
   */
  shuffleSeats(user: UserRow): Promise<void> {
    return this.#run(async () => {
      const problem = this.#arrangeProblem(user);
      if (problem) throw problem;
      const below = this.#dice();
      // Two free seats are the same seat to the eye.
      const same = (from: number[]) =>
        from.every(
          (old, seat) =>
            old === seat ||
            (this.seats[old]!.kind === "empty" &&
              this.seats[seat]!.kind === "empty"),
        );
      let from: number[];
      let tries = 0;
      do {
        from = randomOrder(this.seats.length, below);
        tries += 1;
        // With one seat, or nobody at the table, no other order exists.
      } while (same(from) && tries < 100);
      await this.#reseat(from);
    });
  }

  /**
   * The source of the mix: whole numbers from 0 up to, and not with,
   * the number asked. On a real site it is the secure random source of
   * the system. Only on a test server with TEST_DEAL_SEED the mixes
   * repeat, like the cards.
   */
  #dice(): (below: number) => number {
    const setting = this.#ctx.config.testDealSeed;
    if (setting === null) return (below) => randomInt(below);
    this.#mixes += 1;
    const rng = createRng(
      seedRng(testSeatSeed(setting, this.row.game, this.#mixes)),
    );
    return (below) => rng.int(below);
  }

  /**
   * Put the seats in a new order: `from[seat]` is the seat whose person
   * sits on `seat` after it. Call it inside the queue of the table.
   */
  async #reseat(from: number[]): Promise<void> {
    const to = new Map<number, number>();
    from.forEach((old, seat) => {
      if (old !== seat && this.seats[old]!.kind !== "empty") to.set(old, seat);
    });
    await moveSeats(this.#ctx.db, this.id, to);
    const next = from.map((old) => this.seats[old]!);
    next.forEach((seat, index) => {
      this.seats[index] = seat;
    });
    // Everyone at the table and in the lobby sees the new seats.
    this.#changed();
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
      // A bot buys in like a person. All bots are one line of the sheet.
      const chips = this.#buyIn();
      const sheet =
        this.#sheet && chips !== null
          ? withStayOver(this.#sheet, null, {
              buyIns: 1,
              boughtIn: chips,
              leftWith: 0,
            })
          : this.#sheet;
      await this.#ctx.db.transaction().execute(async (trx) => {
        await insertSeat(trx, {
          table_id: this.id,
          seat,
          kind: "bot",
          user_id: null,
          stands_in_for: null,
          sat_at: this.#ctx.now(),
          chips,
          buy_ins: null,
          bought_in: null,
        });
        if (sheet) await saveSheet(trx, this.id, sheet);
      });
      this.#sheet = sheet;
      this.seats[seat] = { kind: "bot", standsInFor: null, chips };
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
    const bot = this.seats[seat] as SeatState & { kind: "bot" };
    // The chips of the bot leave the table: now, or when the hand that
    // they are in is over.
    const sheet = this.#withExit(null, bot.chips, gameSeat, {
      buyIns: 0,
      boughtIn: 0,
    });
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
      if (sheet) await saveSheet(trx, this.id, sheet);
    });
    this.#sheet = sheet;
    this.seats[seat] = { kind: "empty" };
    if (run && gameSeat >= 0) {
      await run.setControl(gameSeat, "auto");
      this.#playersChanged();
    }
  }

  /**
   * The sheet after a player gave up a seat at a table with chips. A
   * player whose chips are in the hand in play gets them when the hand is
   * over: see `#handPlan`. Everyone else takes their chips at once.
   */
  #withExit(
    user: PublicUser | null,
    chips: number | null,
    gameSeat: number,
    stay: { buyIns: number; boughtIn: number },
  ): StoredSheet | null {
    if (!this.#sheet) return null;
    return gameSeat >= 0
      ? {
          ...this.#sheet,
          leaving: [
            ...this.#sheet.leaving,
            { gameSeat, user, ...stay, chips: chips ?? 0 },
          ],
        }
      : withStayOver(this.#sheet, user, { ...stay, leftWith: chips ?? 0 });
  }

  /**
   * The sheet when the table closes: everyone takes their chips. A hand
   * that was in play does not count: every player of it gets back the
   * chips they had before it.
   */
  #withAllOut(): { sheet: StoredSheet | null; staysOver: StayOver[] } {
    let sheet = this.#sheet;
    const staysOver: StayOver[] = [];
    if (!sheet) return { sheet, staysOver };
    for (const leaver of sheet.leaving) {
      const stay = {
        buyIns: leaver.buyIns,
        boughtIn: leaver.boughtIn,
        leftWith: leaver.chips,
      };
      sheet = withStayOver(sheet, leaver.user, stay);
      if (leaver.user) staysOver.push({ user: leaver.user, ...stay });
    }
    sheet = { ...sheet, leaving: [] };
    for (const seat of this.seats) {
      if (seat.kind === "person") {
        const stay = {
          buyIns: seat.buyIns,
          boughtIn: seat.boughtIn,
          leftWith: seat.chips ?? 0,
        };
        sheet = withStayOver(sheet, seat.user, stay);
        staysOver.push({ user: seat.user, ...stay });
      } else if (seat.kind === "bot") {
        sheet = withStayOver(sheet, null, {
          buyIns: 0,
          boughtIn: 0,
          leftWith: seat.chips ?? 0,
        });
      }
    }
    return { sheet, staysOver };
  }

  /**
   * The rows for `poker_visits`: one for each stay that is over, in
   * money. Empty at a table where chips are not money.
   */
  #visits(stays: StayOver[], now: number): PokerVisitRow[] {
    const value = this.row.chip_value;
    if (value === null) return [];
    return stays.map((stay) => ({
      id: newId(),
      table_id: this.id,
      user_id: stay.user.id,
      buy_ins: stay.buyIns,
      bought_in: stay.boughtIn * value,
      left_with: stay.leftWith * value,
      left_at: now,
    }));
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
    return this.#run(() => this.#leaveNow(userId, "left"));
  }

  /** The leaves of this table without the one of this person. */
  #withoutLeave(userId: string): Record<string, Leave> | null {
    if (!(userId in this.#leavers)) return null;
    return Object.fromEntries(
      Object.entries(this.#leavers).filter(([id]) => id !== userId),
    );
  }

  /**
   * The work of `leave`. Call it inside the queue of the table. `why`
   * says if the person left by hand, or was away for too long.
   */
  async #leaveNow(userId: string, why: LeftWhy): Promise<void> {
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
      // Does a bot play this match for another person, who left it
      // before? Then the match still counts for that person, and the
      // last one to go cannot take that away by closing the table.
      const countsForOthers =
        run !== null &&
        gameSeat >= 0 &&
        this.entry.mode === "match" &&
        this.row.bots_allowed === 1 &&
        run.players.some(
          (player, index) =>
            index !== gameSeat &&
            player !== null &&
            player.userId !== null &&
            player.control === "bot",
        );

      // The person can read later that they left, why, and in which
      // game. It is saved together with the leave itself.
      const leavers: Record<string, Leave> = {
        ...this.#leavers,
        [userId]: { at: now, why, gameId: gameSeat >= 0 ? run!.id : null },
      };
      const saveLeave = (trx: Db) => saveLeavers(trx, this.id, leavers);
      // The record of the game must say who left it.
      const left =
        gameSeat >= 0
          ? { gameSeat, tableSeat: seat, at: now, also: saveLeave }
          : undefined;

      if (lastPerson && !countsForOthers) {
        if (run) await this.#endGame(run, "table_closed", null, true, left);
        // Everyone takes their chips: their stays are over.
        const { sheet, staysOver } = this.#withAllOut();
        const visits = this.#visits(staysOver, now);
        await closeTable(this.#ctx.db, this.id, now, async (trx) => {
          if (sheet) await saveSheet(trx, this.id, sheet);
          await insertVisits(trx, visits);
          await saveLeave(trx);
        });
        this.#sheet = sheet;
        this.status = "closed";
        this.seats.fill({ kind: "empty" });
      } else if (
        run &&
        gameSeat >= 0 &&
        this.entry.mode === "match" &&
        this.row.bots_allowed === 1
      ) {
        // A bot takes over. It keeps the seat for this person. If this
        // was the last person, the bots play the match to its end, and
        // then the table closes: see `#finished`.
        await this.#ctx.db.transaction().execute(async (trx) => {
          await deleteSeat(trx, this.id, seat);
          await insertSeat(trx, {
            table_id: this.id,
            seat,
            kind: "bot",
            user_id: null,
            stands_in_for: userId,
            sat_at: now,
            ...NO_CHIPS,
          });
          await setGameSeatControl(trx, run.id, gameSeat, "bot", now);
          await saveLeave(trx);
        });
        this.seats[seat] = {
          kind: "bot",
          standsInFor: person.user,
          chips: null,
        };
        await run.setControl(gameSeat, "bot");
        this.#playersChanged();
      } else if (run && gameSeat >= 0 && this.entry.mode === "match") {
        // The seat is freed and the game ends in one change.
        await this.#endGame(run, "player_left", null, false, left);
        this.seats[seat] = { kind: "empty" };
      } else {
        const stay = { buyIns: person.buyIns, boughtIn: person.boughtIn };
        const sheet = this.#withExit(person.user, person.chips, gameSeat, stay);
        // A person who is not in the hand in play takes their chips now:
        // the stay is over. Otherwise it is over when the hand is.
        const visits =
          sheet && gameSeat < 0
            ? this.#visits(
                [{ user: person.user, ...stay, leftWith: person.chips ?? 0 }],
                now,
              )
            : [];
        await this.#ctx.db.transaction().execute(async (trx) => {
          await deleteSeat(trx, this.id, seat);
          if (run && gameSeat >= 0) {
            await setGameSeatControl(trx, run.id, gameSeat, "auto", now);
          }
          if (sheet) await saveSheet(trx, this.id, sheet);
          await insertVisits(trx, visits);
          await saveLeave(trx);
        });
        this.#sheet = sheet;
        this.seats[seat] = { kind: "empty" };
        if (run && gameSeat >= 0) {
          await run.setControl(gameSeat, "auto");
          this.#playersChanged();
        }
      }
      this.#leavers = leavers;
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
    const leavers = this.#withoutLeave(user.id);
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
          ...NO_CHIPS,
        });
        if (run && gameSeat >= 0) {
          await setGameSeatControl(trx, run.id, gameSeat, "person", null);
        }
        if (leavers) await saveLeavers(trx, this.id, leavers);
      });
    } catch (error) {
      this.#listener.seatChanged(user.id, null);
      throw error;
    }
    if (leavers) this.#leavers = leavers;
    this.seats[seat] = {
      kind: "person",
      user: { id: user.id, name: user.name },
      guest: user.role === "guest",
      satAt: now,
      chips: null,
      buyIns: 0,
      boughtIn: 0,
    };
    await this.#answerInvite(user);
    if (run && gameSeat >= 0) {
      await run.setControl(gameSeat, "person");
      this.#playersChanged();
    }
    this.#changed();
    // The turn kept its one clock while the bot had the seat. If that
    // time is up, the game plays for the person at once.
    if (run && gameSeat >= 0) await run.playIfLate(gameSeat);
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
    const taken = this.seats.filter((seat) => this.#plays(seat)).length;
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
    if (this.#overTheLimit().length > 0) {
      return new ApiFailure(
        "illegal_action",
        "A seat holds more chips than a hand can take",
      );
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
      rush: () =>
        this.#connections.size === 0 &&
        !this.seats.some((seat) => seat.kind === "person"),
      actTogetherMs: this.#ctx.config.actTogetherSeconds * 1000,
      idleTurnMs: this.#ctx.config.idleTurnSeconds * 1000,
      now: () => this.#ctx.now(),
      save: (run) => saveGameStep(this.#ctx.db, run.id, run.state, run.seq),
      announce: (_run, step) => this.#moved(step),
      finished: (run, result) => this.#finished(run, result),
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
      try {
        await this.#begin();
      } catch (error) {
        // The people at the table are told, not only the one who asked.
        this.#startFailed = true;
        this.#changed();
        throw error;
      }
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
            ...NO_CHIPS,
          });
        });
      }
      const isBot = (index: number) =>
        botSeats.some((bot) => bot.seat === index);
      // At a table with chips, each player brings their chips, and a
      // seat with no chips sits out.
      const chipsOf = (seat: SeatState) =>
        this.#sheet && seat.kind !== "empty" ? { chips: seat.chips ?? 0 } : {};
      const seated: (SeatedPlayer | null)[] = this.seats.map((seat, index) =>
        isBot(index)
          ? { userId: null }
          : !this.#plays(seat)
            ? null
            : seat.kind === "person"
              ? { userId: seat.user.id, ...chipsOf(seat) }
              : { userId: null, ...chipsOf(seat) },
      );

      const seed = await this.#newGameSeed();
      const { step, seatMap } = this.entry.start({
        seats: seated,
        ...this.#settings(),
        carry: this.#carry,
        seed,
      });

      const players: (GamePlayer | null)[] = seatMap.map((tableSeat) => {
        const seat = this.seats[tableSeat];
        if (!seated[tableSeat]) return null;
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
      this.#startFailed = false;

      for (const bot of botSeats) {
        this.seats[bot.seat] = { kind: "bot", standsInFor: null, chips: null };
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
        ...this.#botSeed(seed),
      });
      this.game = run;
      this.#changed();
      await run.advance(this.entry.pauseAfter?.(step.events) ?? 0, () =>
        this.#moved({ events: step.events, timedOut: [] }),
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
   * The game was played to its end. Most of the time people sit at the
   * table, and it waits for the next game.
   *
   * A match can also end with nobody there: every person left it, and
   * bots played it to the end for them. Its result counts for the
   * people the seats belong to. Then the table closes, in the same
   * change as the end of the match.
   */
  async #finished(run: GameRun, result: unknown): Promise<void> {
    const deserted =
      this.entry.mode === "match" &&
      !this.seats.some((seat) => seat.kind === "person");
    if (!deserted) {
      await this.#endGame(run, "finished", result);
      return;
    }
    const now = this.#ctx.now();
    await this.#endGame(run, "finished", result, true, undefined, (trx) =>
      closeTableIn(trx, this.id, now),
    );
    this.status = "closed";
    this.seats.fill({ kind: "empty" });
    this.#changed();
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
    left?: {
      gameSeat: number;
      tableSeat: number;
      /** When they left. The game ends at that very time. */
      at: number;
      /** More to save in the same change. */
      also?: (trx: Db) => Promise<void>;
    },
    /** More to save in the same change, after all the rest. */
    last?: (trx: Db) => Promise<void>,
  ): Promise<void> {
    run.stop();
    // A hand that was played to its end is followed by the next one. The
    // table stays in play, and the bots stay in their seats.
    const goesOn = reason === "finished" && this.entry.mode === "hands";
    const now = left?.at ?? this.#ctx.now();
    let plan: HandPlan | null = null;
    let showMs = 0;
    if (reason === "finished" && this.entry.finish) {
      const end = this.entry.finish({
        state: run.state,
        result,
        events: run.lastEvents,
        seats: run.seats,
        seatMap: run.seatMap,
        carry: this.#carry,
      });
      this.#carry = end.carry;
      showMs = end.showMs ?? 0;
      plan = this.#handPlan(run, end, now);
    }
    await endGame(this.#ctx.db, {
      gameId: run.id,
      tableId: this.id,
      status: reason === "finished" ? "finished" : "abandoned",
      reason,
      result,
      now,
      carry:
        this.#carry === null || this.#carry === undefined
          ? null
          : JSON.stringify(this.#carry),
      tableStatus: goesOn ? "playing" : "waiting",
      // The bots of a match leave when it is over. At a table of hands
      // they stay until the host takes them off.
      removeBots: this.entry.mode === "match",
      ...(left
        ? { left: { gameSeat: left.gameSeat, tableSeat: left.tableSeat } }
        : {}),
      // The chips after the hand and the sheet, in the same change.
      also: async (trx) => {
        await left?.also?.(trx);
        if (plan) {
          for (const { seat, ...chips } of plan.seats) {
            await saveSeatChips(trx, this.id, seat, chips);
          }
          for (const seat of plan.bustedBots) {
            await deleteSeat(trx, this.id, seat);
          }
          await saveSheet(trx, this.id, plan.sheet);
          await insertVisits(trx, this.#visits(plan.staysOver, now));
        }
        await last?.(trx);
      },
    });
    if (plan) {
      this.#sheet = plan.sheet;
      for (const { seat, ...chips } of plan.seats) {
        const there = this.seats[seat]!;
        if (there.kind === "person") this.seats[seat] = { ...there, ...chips };
        if (there.kind === "bot") {
          this.seats[seat] = { ...there, chips: chips.chips };
        }
      }
      for (const seat of plan.bustedBots) this.seats[seat] = { kind: "empty" };
    }
    this.game = null;
    if (goesOn) {
      this.#scheduleNextHand(showMs);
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

  /**
   * What a hand that was played to its end changes at a table with
   * chips: the chips of the seats, the players who left during the hand
   * and get their chips now, the bots with no chips left, and the new
   * line of the score sheet. `null` at a table of a game with no chips.
   */
  #handPlan(run: GameRun, end: GameEnd<unknown>, now: number): HandPlan | null {
    let sheet = this.#sheet;
    if (!sheet || !end.chips) return null;
    const plan: HandPlan = {
      sheet,
      seats: [],
      bustedBots: [],
      staysOver: [],
    };
    const results: { seat: number; user: PublicUser | null; net: number }[] =
      [];
    run.players.forEach((player, gameSeat) => {
      const chips = end.chips![gameSeat];
      if (!player || chips === null || chips === undefined) return;
      // Free chips from the game count as one more buy-in.
      const given = end.given?.[gameSeat] ?? 0;
      const more = { buyIns: given > 0 ? 1 : 0, boughtIn: given };
      const before = run.seats[player.tableSeat]?.chips ?? 0;
      results.push({
        seat: player.tableSeat,
        user:
          player.userId === null
            ? null
            : { id: player.userId, name: player.name },
        net: chips - given - before,
      });

      if (player.control === "auto") {
        // The player left during the hand. Now they get their chips.
        const leaver = sheet!.leaving.find((one) => one.gameSeat === gameSeat);
        if (!leaver) return;
        const stay = {
          buyIns: leaver.buyIns + more.buyIns,
          boughtIn: leaver.boughtIn + more.boughtIn,
          leftWith: chips,
        };
        sheet = withStayOver(
          {
            ...sheet!,
            leaving: sheet!.leaving.filter((one) => one !== leaver),
          },
          leaver.user,
          stay,
        );
        if (leaver.user) plan.staysOver.push({ user: leaver.user, ...stay });
        return;
      }
      const seat = this.seats[player.tableSeat]!;
      if (seat.kind === "person") {
        plan.seats.push({
          seat: player.tableSeat,
          chips,
          buyIns: seat.buyIns + more.buyIns,
          boughtIn: seat.boughtIn + more.boughtIn,
        });
      } else if (seat.kind === "bot") {
        if (given > 0) {
          sheet = withStayOver(sheet!, null, { ...more, leftWith: 0 });
        }
        // A bot with no chips left gives up its seat.
        if (chips === 0) plan.bustedBots.push(player.tableSeat);
        else {
          plan.seats.push({
            seat: player.tableSeat,
            chips,
            buyIns: 0,
            boughtIn: 0,
          });
        }
      }
    });
    plan.sheet = withHand(sheet, {
      gameId: run.id,
      endedAt: now,
      results,
      summary: (end.summary ?? null) as never,
    });
    return plan;
  }
}
