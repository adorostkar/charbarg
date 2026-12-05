import type { VoiceConfig } from "../config.ts";
import { signToken } from "./jwt.ts";

/*
 * The voice service is LiveKit (https://livekit.io), an open media
 * server that runs beside the site. This file is everything the server
 * knows about it: the token a browser comes in with, and the few calls
 * of its room API.
 */

/** How long the token of a browser works, to come in. */
export const JOIN_TOKEN_SECONDS = 60;
/** How long a token for one call of the server works. */
const CALL_TOKEN_SECONDS = 60;
/** A call to the voice service that takes longer than this has failed. */
const CALL_TIMEOUT_MS = 4000;
/**
 * A room with nobody in it closes by itself: this long after it was
 * made, and this long after the last person left.
 */
const EMPTY_ROOM_SECONDS = 120;
const LEFT_ROOM_SECONDS = 20;
/** The clocks of two machines may differ by a few seconds. */
const CLOCK_SLACK_SECONDS = 10;

/** One person in a room of the voice service. */
export interface VoiceParticipant {
  /** The id of the account. */
  identity: string;
  /** May this person send sound right now? */
  canPublish: boolean;
}

/** A call that the voice service refused, or that never got there. */
export class VoiceApiError extends Error {
  override name = "VoiceApiError";
  /** The code of the voice service, such as `not_found`. */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * What a person in a room may do. Nobody sends pictures or data, and
 * nobody changes what the others see of them.
 */
function permission(canPublish: boolean) {
  return {
    canSubscribe: true,
    canPublish,
    canPublishSources: ["MICROPHONE"],
    canPublishData: false,
    canUpdateMetadata: false,
    hidden: false,
  };
}

export class LiveKit {
  readonly #config: VoiceConfig;
  readonly #now: () => number;

  constructor(config: VoiceConfig, now: () => number) {
    this.#config = config;
    this.#now = now;
  }

  #token(claims: Record<string, unknown>, seconds: number): string {
    const now = Math.floor(this.#now() / 1000);
    return signToken(
      {
        iss: this.#config.key,
        nbf: now - CLOCK_SLACK_SECONDS,
        exp: now + seconds,
        ...claims,
      },
      this.#config.secret,
    );
  }

  /**
   * The token a browser comes into a room with. It never holds the
   * right to send sound: with it a person can only listen. The server
   * gives that right to a seated person once they are in the room, so a
   * token that was made for a person who has left the seat since is
   * worth nothing more than any other.
   */
  joinToken(room: string, identity: string): string {
    return this.#token(
      {
        sub: identity,
        video: {
          room,
          roomJoin: true,
          canSubscribe: true,
          canPublish: false,
          canPublishData: false,
          canUpdateOwnMetadata: false,
        },
      },
      JOIN_TOKEN_SECONDS,
    );
  }

  /** Make one call of the room API. `grant` is what the call may do. */
  async #call(
    method: string,
    body: Record<string, unknown>,
    grant: Record<string, unknown>,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(
        `${this.#config.apiUrl}/twirp/livekit.RoomService/${method}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${this.#token({ video: grant }, CALL_TOKEN_SECONDS)}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
        },
      );
    } catch (error) {
      throw new VoiceApiError(
        "unreachable",
        `The voice service does not answer: ${(error as Error).message}`,
      );
    }
    const text = await response.text();
    let reply: unknown;
    try {
      reply = JSON.parse(text);
    } catch {
      reply = null;
    }
    if (!response.ok) {
      const { code, msg } = (reply ?? {}) as { code?: unknown; msg?: unknown };
      throw new VoiceApiError(
        typeof code === "string" ? code : `http_${response.status}`,
        `The voice service refused ${method}: ${typeof msg === "string" ? msg : text.slice(0, 200)}`,
      );
    }
    return reply;
  }

  /** Run a call. "No such room" and "no such person" count as done. */
  async #gone(call: Promise<unknown>): Promise<void> {
    try {
      await call;
    } catch (error) {
      if (error instanceof VoiceApiError && error.code === "not_found") return;
      throw error;
    }
  }

  /** Make a room. A room that is there already stays as it is. */
  async createRoom(room: string): Promise<void> {
    await this.#call(
      "CreateRoom",
      {
        name: room,
        emptyTimeout: EMPTY_ROOM_SECONDS,
        departureTimeout: LEFT_ROOM_SECONDS,
      },
      { roomCreate: true },
    );
  }

  /** Close a room. Everyone in it is put out. */
  deleteRoom(room: string): Promise<void> {
    return this.#gone(this.#call("DeleteRoom", { room }, { roomCreate: true }));
  }

  /** The names of all rooms. */
  async listRooms(): Promise<string[]> {
    const reply = (await this.#call("ListRooms", {}, { roomList: true })) as {
      rooms?: { name: string }[];
    };
    return (reply.rooms ?? []).map((room) => room.name);
  }

  /** The people in a room. A room that is not there has nobody in it. */
  async listParticipants(room: string): Promise<VoiceParticipant[]> {
    const reply = (await this.#call(
      "ListParticipants",
      { room },
      { roomAdmin: true, room },
    )) as {
      participants?: {
        identity: string;
        permission?: { can_publish?: boolean; canPublish?: boolean };
      }[];
    };
    return (reply.participants ?? []).map((person) => ({
      identity: person.identity,
      canPublish:
        (person.permission?.can_publish ?? person.permission?.canPublish) ===
        true,
    }));
  }

  /**
   * Give a person in a room the right to send sound, or take it away.
   * When it is taken away, the voice service stops their sound at once.
   */
  setCanPublish(
    room: string,
    identity: string,
    canPublish: boolean,
  ): Promise<void> {
    return this.#gone(
      this.#call(
        "UpdateParticipant",
        { room, identity, permission: permission(canPublish) },
        { roomAdmin: true, room },
      ),
    );
  }

  /** Put a person out of a room. */
  remove(room: string, identity: string): Promise<void> {
    return this.#gone(
      this.#call(
        "RemoveParticipant",
        { room, identity },
        { roomAdmin: true, room },
      ),
    );
  }
}
