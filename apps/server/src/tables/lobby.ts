import type {
  CreateTableRequest,
  TableInfo,
  TablePublic,
} from "@charbarg/protocol";
import type { LobbyConnection } from "./connection.ts";
import { currencyDecimals, getSettings } from "../accounts/settings.ts";
import type { Context } from "../context.ts";
import type { TableRow, UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import { newId } from "../util/secrets.ts";
import { type GameRegistry, tableSeats } from "./registry.ts";
import { insertTable, loadOpenTables } from "./store.ts";
import { Table, type TableListener } from "./table.ts";

/**
 * All open tables of the site. It knows who sits where, so that a person
 * sits at one table at a time, and it decides who may see which table.
 */
export class Lobby implements TableListener {
  readonly #ctx: Context;
  readonly #games: GameRegistry;
  readonly #tables = new Map<string, Table>();
  /** The table each seated person sits at. */
  readonly #seatedAt = new Map<string, string>();
  /** The open sockets of people who look at the lobby. */
  readonly #watching = new Set<LobbyConnection>();
  /** Is a message to the lobby sockets on its way? */
  #telling = false;
  /** Code outside the tables that hears every change of a table. */
  readonly #listeners = new Set<(table: Table) => unknown>();

  constructor(ctx: Context, games: GameRegistry) {
    this.#ctx = ctx;
    this.#games = games;
  }

  /** Read the open tables from the database. Call once at start. */
  async load(): Promise<void> {
    for (const stored of await loadOpenTables(this.#ctx.db)) {
      const entry = this.#games.get(stored.table.game);
      if (!entry) {
        this.#ctx.log.warn(
          `Table ${stored.table.id} is for ${stored.table.game}, which this server does not host. It is left alone.`,
        );
        continue;
      }
      const table = new Table(this.#ctx, this, entry, stored);
      this.#tables.set(table.id, table);
      for (const seat of table.seats) {
        if (seat.kind === "person") this.#seatedAt.set(seat.user.id, table.id);
      }
      await table.resume();
    }
  }

  inLobby(userId: string): boolean {
    for (const connection of this.#watching) {
      if (connection.user.id === userId) return true;
    }
    return false;
  }

  /** The lobby sockets of a person changed: their table may care. */
  #presenceChanged(userId: string): void {
    const tableId = this.#seatedAt.get(userId);
    const table = tableId === undefined ? undefined : this.#tables.get(tableId);
    void table?.presenceChanged();
  }

  seatedAt(userId: string): string | undefined {
    return this.#seatedAt.get(userId);
  }

  seatChanged(userId: string, tableId: string | null): void {
    if (tableId === null) this.#seatedAt.delete(userId);
    else this.#seatedAt.set(userId, tableId);
  }

  /**
   * Hear every change of every table: a new table, who sits, who
   * watches, a bot that takes over, a game that starts or ends, and the
   * table closing. For code outside the tables that must act at once,
   * such as voice: it takes away the right to send sound when a person
   * leaves.
   *
   * The listener is called after the change, so the table shows the new
   * state: `table.seats`, `table.seatOf()`, `table.publicInfo()`,
   * `table.status`. A closed table has no seats and no watchers. A
   * listener that fails is written to the log. It cannot break the
   * table or the other listeners. Returns a function that stops the
   * listening.
   */
  onTableChanged(listener: (table: Table) => unknown): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  changed(table: Table): void {
    if (table.status === "closed") this.#tables.delete(table.id);
    this.#tell();
    const failed = (error: unknown) =>
      this.#ctx.log.error(
        `A listener of table changes failed at table ${table.id}: ${String(error)}`,
      );
    for (const listener of this.#listeners) {
      try {
        // A listener may do its work later. That may fail too.
        const result = listener(table);
        if (result instanceof Promise) result.catch(failed);
      } catch (error) {
        failed(error);
      }
    }
  }

  /**
   * Send everyone in the lobby their list of tables, soon. Many changes
   * in a row give one message. Each person gets only the tables they may
   * see.
   */
  #tell(): void {
    if (this.#telling) return;
    this.#telling = true;
    setImmediate(() => {
      this.#telling = false;
      // The picture of each table is made once for all who get it.
      const shared = this.#shared();
      for (const connection of this.#watching) {
        connection.send({
          type: "tables",
          tables: this.list(connection.user, shared),
        });
      }
    });
  }

  /** The server stops: stop the clocks of all tables. */
  shutdown(): void {
    for (const table of this.#tables.values()) table.shutdown();
  }

  /** A person opened the lobby. They get their list at once. */
  watch(connection: LobbyConnection): void {
    this.#watching.add(connection);
    connection.send({ type: "tables", tables: this.list(connection.user) });
    this.#presenceChanged(connection.user.id);
  }

  /** A lobby socket was closed. */
  unwatch(connection: LobbyConnection): void {
    this.#watching.delete(connection);
    this.#presenceChanged(connection.user.id);
  }

  /** All open tables, newest first, each with its public picture. */
  #shared(): { table: Table; info: TablePublic }[] {
    return [...this.#tables.values()]
      .sort((a, b) => b.row.created_at - a.row.created_at)
      .map((table) => ({ table, info: table.publicInfo() }));
  }

  /**
   * The tables a person may see, newest first. Whoever tells many
   * people at once passes the pictures of the tables: `#shared()`.
   */
  list(user: UserRow, shared = this.#shared()): TableInfo[] {
    return shared
      .filter(({ table }) => table.canSee(user))
      .map(({ table, info }) => table.info(user, info));
  }

  /**
   * A person has a new name. Every open table that knows the person
   * shows the new name at once, and tells everyone at it: see
   * `Table.rename`. The lists of the lobby follow from that.
   */
  async renamed(user: { id: string; name: string }): Promise<void> {
    for (const connection of this.#watching) {
      if (connection.user.id === user.id) connection.user.name = user.name;
    }
    await Promise.all(
      [...this.#tables.values()].map((table) =>
        table.rename({ id: user.id, name: user.name }),
      ),
    );
  }

  /** Make a person leave the table they sit at, if they sit at one. */
  async giveUpSeat(userId: string): Promise<void> {
    const tableId = this.#seatedAt.get(userId);
    const table = tableId === undefined ? undefined : this.#tables.get(tableId);
    if (table) await table.leave(userId);
  }

  /** An open table by id, whoever asks. Only for code that checked access. */
  get(tableId: string): Table | undefined {
    return this.#tables.get(tableId);
  }

  /**
   * A table by id. A table the person may not see is treated as if it
   * did not exist, so nobody can find out which tables there are.
   */
  find(user: UserRow, tableId: string): Table {
    const table = this.#tables.get(tableId);
    if (!table?.canSee(user)) {
      throw new ApiFailure("not_found", "No such table");
    }
    return table;
  }

  /** Open a table. The host gets seat 0. */
  async create(user: UserRow, request: CreateTableRequest): Promise<Table> {
    const entry = this.#games.get(request.game);
    if (!entry) {
      throw new ApiFailure(
        "game_unavailable",
        `This server cannot host ${request.game} yet`,
      );
    }
    // The host chooses the number of seats where the game has a range.
    const range = tableSeats(entry, request.variant);
    const seatCount = request.seats ?? range.max;
    if (
      !Number.isInteger(seatCount) ||
      seatCount < range.min ||
      seatCount > range.max
    ) {
      throw new ApiFailure(
        "bad_request",
        range.min === range.max
          ? `A table of this game has ${range.max} seats`
          : `A table of this game has ${range.min} to ${range.max} seats`,
      );
    }
    // What a chip is worth is fixed now, with the currency of this
    // moment. The table keeps it.
    const { currency } = await getSettings(this.#ctx.db);
    const settings = {
      variant: request.variant,
      options: request.options,
      stake: request.stake,
      chipValue:
        entry.chips?.moneyPerChip?.(
          { decimals: currencyDecimals(currency) },
          request.stake,
        ) ?? null,
    };
    // At a table with chips, sitting down is the first buy-in.
    let chips: number | null;
    try {
      // The game itself knows if its settings make sense. Try them on a
      // full table. Nothing of this game is kept.
      chips = entry.chips?.buyIn(settings) ?? null;
      entry.start({
        seats: Array.from({ length: seatCount }, () => ({
          userId: null,
          ...(chips === null ? {} : { chips }),
        })),
        ...settings,
        carry: null,
        seed: "check",
      });
    } catch (error) {
      throw new ApiFailure(
        "bad_request",
        `These settings do not fit the game: ${(error as Error).message}`,
      );
    }
    if (this.#seatedAt.has(user.id)) {
      throw new ApiFailure("already_seated", "You sit at a table already");
    }

    const now = this.#ctx.now();
    const row: TableRow = {
      id: newId(),
      game: request.game,
      variant: request.variant,
      name: request.name,
      host_id: user.id,
      visibility: request.visibility,
      bots_allowed: request.botsAllowed ? 1 : 0,
      // A table never claims voice that the site does not have.
      voice: request.voice && this.#ctx.config.voice !== null ? 1 : 0,
      turn_seconds: request.turnSeconds,
      stake: request.stake,
      options: JSON.stringify(request.options),
      carry: null,
      sheet: null,
      chip_value: settings.chipValue,
      leavers: null,
      seat_count: seatCount,
      status: "waiting",
      created_at: now,
      closed_at: null,
    };
    const hostSeat = {
      table_id: row.id,
      seat: 0,
      kind: "person" as const,
      user_id: user.id,
      stands_in_for: null,
      sat_at: now,
      chips,
      buy_ins: chips === null ? null : 1,
      bought_in: chips,
    };
    // Keep the place before the first wait: see `Table.sit`.
    this.#seatedAt.set(user.id, row.id);
    try {
      await insertTable(this.#ctx.db, row, hostSeat);
    } catch (error) {
      this.#seatedAt.delete(user.id);
      throw error;
    }
    const table = new Table(this.#ctx, this, entry, {
      table: row,
      hostName: user.name,
      invitedEmails: [],
      seats: [{ ...hostSeat, user_name: user.name, user_is_guest: false }],
      game: null,
    });
    this.#tables.set(table.id, table);
    // A new table, with its host at seat 0.
    this.changed(table);
    // The host has a seat from now on. If they are not here, their
    // clock starts, like for everyone who sits down.
    await table.presenceChanged();
    return table;
  }
}
