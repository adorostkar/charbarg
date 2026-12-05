import { z } from "zod";

/**
 * Voice at a table. The sound does not go through the server of the
 * site: it goes through the voice service that runs beside it. The
 * server only says who may come in, and who may talk.
 *
 * - A person who sits at the table may talk and listen.
 * - A person who watches may only listen.
 * - Everyone else is not in the voice of the table.
 *
 * In the voice service a person has the id of their account as their
 * identity. So a page finds the seat of a voice from the seats of the
 * table.
 */

/** The reply to `API.joinVoice`. */
export const VoiceResponse = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    /** The address of the voice service, for the browser: `wss://...`. */
    url: z.string(),
    /**
     * The key to the voice of this table for this person. It works for a
     * short time, and only to come in. With it a person can listen. The
     * server gives the right to talk to a seated person after they came
     * in, and takes it back when they leave the seat.
     */
    token: z.string(),
  }),
  z.object({
    status: z.literal("unavailable"),
    /**
     * - `off`: this site runs without voice.
     * - `down`: the voice service does not answer right now.
     */
    reason: z.enum(["off", "down"]),
  }),
]);
export type VoiceResponse = z.infer<typeof VoiceResponse>;
