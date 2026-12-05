/**
 * What the check of voice knows about the voice service it runs
 * against: the one of `compose.yml` in this folder.
 */
import { createHmac } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const VOICE_COMPOSE = join(
  dirname(fileURLToPath(import.meta.url)),
  "compose.yml",
);
export const VOICE_API_URL = "http://127.0.0.1:7880";
/** What a browser connects to. */
export const VOICE_URL = "ws://127.0.0.1:7880";
export const VOICE_KEY = "charbarg";
/** The same as in `compose.yml`. It is for this check only. */
export const VOICE_SECRET = "a-secret-for-the-voice-check-only-0123456789";

export const HOW_TO_START =
  "The voice service is not up. Start it with: " +
  "docker compose -f apps/web/e2e/voice/compose.yml up -d";

/** Does the voice service answer? */
export async function voiceIsUp(): Promise<boolean> {
  try {
    const reply = await fetch(VOICE_API_URL, {
      signal: AbortSignal.timeout(3000),
    });
    return reply.ok;
  } catch {
    return false;
  }
}

const part = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * The people in the room of a table, as the voice service itself has
 * them: who is in, and who may send sound. This does not go through
 * the site, so it shows what the voice service really allows.
 */
export async function peopleInVoice(
  tableId: string,
): Promise<{ id: string; mayTalk: boolean; sends: boolean }[]> {
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({
    iss: VOICE_KEY,
    nbf: now - 10,
    exp: now + 60,
    video: { roomAdmin: true, room: tableId },
  })}`;
  const token = `${body}.${createHmac("sha256", VOICE_SECRET).update(body).digest("base64url")}`;
  const reply = await fetch(
    `${VOICE_API_URL}/twirp/livekit.RoomService/ListParticipants`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ room: tableId }),
    },
  );
  if (!reply.ok) throw new Error(`The voice service said ${reply.status}`);
  const { participants = [] } = (await reply.json()) as {
    participants?: {
      identity: string;
      permission?: { can_publish?: boolean };
      tracks?: { muted?: boolean }[];
    }[];
  };
  return participants.map((person) => ({
    id: person.identity,
    mayTalk: person.permission?.can_publish === true,
    sends: (person.tracks ?? []).some((track) => track.muted !== true),
  }));
}
