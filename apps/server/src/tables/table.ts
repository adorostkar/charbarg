import {
  GAME_RULES,
  type GameOptions,
  type PublicUser,
  type SeatInfo,
  type TableInfo,
  type TableStatus,
} from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { TableRow, TableSeatRow, UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import type { HostedGame } from "./registry.ts";
import {
  closeTable,
  deleteSeat,
  insertSeat,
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

  readonly #ctx: Context;
  readonly #listener: TableListener;
  /** The emails that were invited to this table, in lower case. */
  readonly #invited: Set<string>;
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
        canStart: false,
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

  /** Give up a seat for good. The table closes when nobody is left. */
  leave(userId: string): Promise<void> {
    return this.#run(async () => {
      const seat = this.seatOf(userId);
      if (seat < 0) throw new ApiFailure("not_seated", "You have no seat here");
      const lastPerson = !this.seats.some(
        (other, index) => other.kind === "person" && index !== seat,
      );
      if (lastPerson) {
        await closeTable(this.#ctx.db, this.id, this.#ctx.now());
        this.status = "closed";
        this.seats.fill({ kind: "empty" });
      } else {
        await deleteSeat(this.#ctx.db, this.id, seat);
        this.seats[seat] = { kind: "empty" };
      }
      this.#listener.seatChanged(userId, null);
      this.#listener.changed(this);
    });
  }
}
