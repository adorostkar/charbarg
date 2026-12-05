import type { VoiceResponse } from "@charbarg/protocol";
import type { Context } from "../context.ts";
import type { UserRow } from "../db/schema.ts";
import { ApiFailure } from "../errors.ts";
import type { Lobby } from "../tables/lobby.ts";
import type { Table } from "../tables/table.ts";
import { LiveKit } from "./livekit.ts";

/**
 * What a person may do in the voice of a table.
 * - `talk`: send sound and hear the others.
 * - `listen`: only hear the others.
 * - `none`: not in the voice of this table at all.
 */
export type VoiceRight = "talk" | "listen" | "none";

/**
 * The one rule of voice. A person who sits at the table talks. A person
 * who has the table open and does not sit there listens. Everyone else
 * has no place in the voice of the table.
 */
export function voiceRight(table: Table, userId: string): VoiceRight {
  if (table.status === "closed" || table.row.voice !== 1) return "none";
  if (table.seatOf(userId) >= 0) return "talk";
  const watches = table
    .publicInfo()
    .watchers.some((person) => person.id === userId);
  return watches ? "listen" : "none";
}

/** Who has which right at a table, as one text to compare. */
function rightsOf(table: Table): string {
  if (table.status === "closed") return "closed";
  const talk = table.seats.flatMap((seat) =>
    seat.kind === "person" ? [seat.user.id] : [],
  );
  const listen = table.publicInfo().watchers.map((person) => person.id);
  return JSON.stringify([talk.sort(), listen.sort()]);
}

/** After a failed try to set a room right: when to try again. */
const RETRY_MS = [1000, 3000, 10_000, 30_000];

/**
 * At the start, with no answer from the voice service: when to ask
 * again. The last wait is used again and again.
 */
const START_RETRY_MS = [1000, 5000, 15_000];

/** While the voice service is down: how often the log says so. */
const DOWN_LOG_MS = 60_000;

/** What the server remembers about the voice room of one table. */
interface Room {
  /** The work on this room, one piece after the other. */
  queue: Promise<void>;
  /** Is a piece of work waiting that has not looked at the table yet? */
  waiting: boolean;
  /** The rights the room was last set to. `null`: not known. */
  rights: string | null;
  failures: number;
  retry: NodeJS.Timeout | null;
}

/**
 * Voice at the tables. The sound goes through the voice service. This
 * class decides who is let in, and keeps the rights in the rooms of the
 * voice service the same as the seats of the tables: it is the only
 * place that gives the right to talk.
 *
 * The room of a table has the id of the table as its name.
 */
export class Voice {
  readonly #ctx: Context;
  readonly #lobby: Lobby;
  readonly #api: LiveKit | null;
  readonly #rooms = new Map<string, Room>();
  #stopped = false;
  /** The wait for the next look at a voice service that is not up yet. */
  #starting: NodeJS.Timeout | null = null;
  #startTries = 0;
  /** When the log last said that the voice service is down. */
  #saidDown = -Infinity;

  constructor(ctx: Context, lobby: Lobby) {
    this.#ctx = ctx;
    this.#lobby = lobby;
    const { voice } = ctx.config;
    this.#api = voice ? new LiveKit(voice, ctx.now) : null;
    if (this.#api) lobby.onTableChanged((table) => this.#tableChanged(table));
  }

  /**
   * Let a person into the voice of a table. They get a token that lets
   * them listen. Whether they may talk is set once they are in.
   */
  async join(user: UserRow, table: Table): Promise<VoiceResponse> {
    if (table.row.voice !== 1) {
      throw new ApiFailure("bad_request", "This table has no voice");
    }
    if (voiceRight(table, user.id) === "none") {
      throw new ApiFailure(
        "forbidden",
        "Only the people at the table are in its voice. Open the table first.",
      );
    }
    const voice = this.#ctx.config.voice;
    if (!this.#api || !voice) return { status: "unavailable", reason: "off" };
    try {
      await this.#api.createRoom(table.id);
    } catch (error) {
      // Every open page of a table with voice asks again and again
      // while the voice service is down. One line a minute is enough.
      const now = this.#ctx.now();
      if (now - this.#saidDown >= DOWN_LOG_MS) {
        this.#saidDown = now;
        this.#ctx.log.warn(`Voice: ${(error as Error).message}`);
      }
      return { status: "unavailable", reason: "down" };
    }
    return {
      status: "ready",
      url: voice.url,
      token: this.#api.joinToken(table.id, user.id),
    };
  }

  /**
   * The voice service says that someone came into a room. Whoever it
   * is, and whatever token they used: set the room right now.
   */
  cameIn(room: string): void {
    this.#sync(room);
  }

  /**
   * Call once at start. Rooms may be left from before the server
   * stopped: set each of them right. If the voice service is not up
   * yet, look again a little later.
   */
  async start(): Promise<void> {
    if (!this.#api || this.#stopped) return;
    const { apiUrl } = this.#ctx.config.voice!;
    try {
      const rooms = await this.#api.listRooms();
      for (const room of rooms) this.#sync(room);
      this.#ctx.log.info(
        `Voice is on. The voice service answers at ${apiUrl}.`,
      );
    } catch (error) {
      if (this.#startTries === 0) {
        this.#ctx.log.warn(
          `Voice is on, but the voice service at ${apiUrl} does not answer yet. ${(error as Error).message}`,
        );
      }
      const wait = START_RETRY_MS[this.#startTries] ?? START_RETRY_MS.at(-1)!;
      this.#startTries += 1;
      this.#starting = setTimeout(() => void this.start(), wait);
      this.#starting.unref();
    }
  }

  /** The server stops: no clock may run on. */
  stop(): void {
    this.#stopped = true;
    if (this.#starting) clearTimeout(this.#starting);
    for (const room of this.#rooms.values()) {
      if (room.retry) clearTimeout(room.retry);
    }
    this.#rooms.clear();
  }

  #tableChanged(table: Table): void {
    if (table.row.voice !== 1) return;
    // Most changes of a table change nothing for voice: chips, a new
    // hand. Only a change of who sits and who watches does.
    const room = this.#rooms.get(table.id);
    if (room && room.rights === rightsOf(table)) return;
    this.#sync(table.id);
  }

  /**
   * Set the room of a table right, soon. The work looks at the table
   * when it starts, so one piece of work that waits covers every change
   * until then.
   */
  #sync(tableId: string): void {
    if (this.#stopped) return;
    let room = this.#rooms.get(tableId);
    if (!room) {
      room = {
        queue: Promise.resolve(),
        waiting: false,
        rights: null,
        failures: 0,
        retry: null,
      };
      this.#rooms.set(tableId, room);
    }
    if (room.waiting) return;
    room.waiting = true;
    const state = room;
    state.queue = state.queue.then(async () => {
      state.waiting = false;
      if (state.retry) clearTimeout(state.retry);
      state.retry = null;
      try {
        await this.#syncNow(tableId, state);
        state.failures = 0;
      } catch (error) {
        this.#failed(tableId, state, error as Error);
      }
    });
  }

  #failed(tableId: string, room: Room, error: Error): void {
    // What the room looks like is not known now.
    room.rights = null;
    const wait = RETRY_MS[room.failures];
    room.failures += 1;
    if (wait === undefined || this.#stopped) {
      this.#ctx.log.error(
        `Voice: the room of table ${tableId} could not be set right. ${error.message}`,
      );
      // Start anew with the next change of the table. Work that waits
      // already keeps its place in the line.
      room.failures = 0;
      if (this.#rooms.get(tableId) === room && !room.waiting) {
        this.#rooms.delete(tableId);
      }
      return;
    }
    if (room.failures === 1) {
      this.#ctx.log.warn(
        `Voice: the room of table ${tableId} is not set right yet. Trying again. ${error.message}`,
      );
    }
    room.retry = setTimeout(() => this.#sync(tableId), wait);
    room.retry.unref();
  }

  /** Make the rights in the room of a table the same as its seats. */
  async #syncNow(tableId: string, room: Room): Promise<void> {
    const api = this.#api!;
    const table = this.#lobby.get(tableId);
    if (!table || table.status === "closed" || table.row.voice !== 1) {
      // No table, no room: everyone in it is put out.
      await api.deleteRoom(tableId);
      if (this.#rooms.get(tableId) === room && !room.waiting) {
        this.#rooms.delete(tableId);
      }
      return;
    }
    // Remember what the table looked like before the first wait. If it
    // changes during the work, it no longer fits, and the change asks
    // for the work again.
    room.rights = rightsOf(table);
    for (const person of await api.listParticipants(tableId)) {
      // The table as it is at this moment, not as it was before the wait.
      const right = voiceRight(table, person.identity);
      if (right === "none") {
        await api.remove(tableId, person.identity);
      } else if (person.canPublish !== (right === "talk")) {
        await api.setCanPublish(tableId, person.identity, right === "talk");
      }
    }
  }
}
