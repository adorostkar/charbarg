import { createHash, timingSafeEqual } from "node:crypto";
import type { VoiceConfig } from "../config.ts";
import { readToken } from "./jwt.ts";

/*
 * The voice service tells the server what happens in its rooms: it
 * posts a small message for each event. Anyone can post to that
 * address, so the server takes only a message that the voice service
 * signed with the secret that the two share.
 */

/** Where the voice service posts its events. */
export const VOICE_EVENTS_PATH = "/api/voice/events";
/** The kind of body the voice service sends. */
export const VOICE_EVENTS_TYPE = "application/webhook+json";

/** An event of the voice service, as far as the server reads it. */
export interface VoiceEvent {
  /** Such as `participant_joined`. */
  event: string;
  /** The name of the room: the id of the table. */
  room: string | null;
}

/**
 * Read an event. `null` if the voice service did not send it: the
 * signed token in the `Authorization` header must be ours, not too old,
 * and must hold the hash of exactly this body.
 */
export function readVoiceEvent(
  voice: VoiceConfig,
  authorization: string | undefined,
  body: string,
  nowMs: number,
): VoiceEvent | null {
  if (!authorization) return null;
  const claims = readToken(authorization, voice.secret, nowMs);
  if (!claims || claims.iss !== voice.key) return null;
  if (typeof claims.sha256 !== "string") return null;
  const given = Buffer.from(claims.sha256, "base64");
  const wanted = createHash("sha256").update(body).digest();
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return null;
  }
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return null;
  }
  const { event, room } = (message ?? {}) as {
    event?: unknown;
    room?: { name?: unknown } | null;
  };
  if (typeof event !== "string") return null;
  return { event, room: typeof room?.name === "string" ? room.name : null };
}
