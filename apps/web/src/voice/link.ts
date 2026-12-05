/*
 * The connection of this page to the voice of one table, as the rest of
 * the voice code sees it. The real one is in `livekit.ts`. Tests use a
 * stand-in, so they need no sound and no network.
 */

/**
 * Why a connection is over.
 * - `left`: this page closed it.
 * - `elsewhere`: the same person opened the voice of this table in
 *   another tab or on another device. The newest one wins.
 * - `removed`: the server put this person out.
 * - `closed`: the room is gone, as when the table closes.
 * - `lost`: the network, or the voice service, is gone.
 */
export type LinkEnd = "left" | "elsewhere" | "removed" | "closed" | "lost";

/** Why the microphone did not open. */
export type MicProblem = "micRefused" | "noMic" | "micFailed";

/** The microphone did not open. */
export class MicFailure extends Error {
  override name = "MicFailure";
  readonly problem: MicProblem;

  constructor(problem: MicProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** What a connection tells, while it is open. */
export interface LinkEvents {
  /** The ids of the people who talk right now. */
  talking(ids: string[]): void;
  /** The server gave me the right to talk, or took it away. */
  canTalk(can: boolean): void;
  /** The browser lets this page play sound, or it does not. */
  canPlay(can: boolean): void;
  /** The connection is over. Nothing more comes after this. */
  ended(why: LinkEnd): void;
}

/** One open connection to the voice of a table. */
export interface VoiceLink {
  /** Did the server give me the right to talk? */
  readonly canTalk: boolean;
  /** Does the browser let this page play sound? */
  readonly canPlay: boolean;
  /**
   * Open the microphone and send its sound, or close it. A closed
   * microphone is really closed: the browser stops listening. Opening
   * fails with a `MicFailure`.
   */
  setMic(on: boolean): Promise<void>;
  /** Ask the browser to play the sound. Call it inside a tap. */
  play(): Promise<void>;
  /** The people I do not want to hear: some of them, or everyone. */
  setQuiet(ids: readonly string[], everyone: boolean): void;
  /** Leave. `ended("left")` follows. */
  close(): void;
}

/** Open a connection. It fails if the voice service cannot be reached. */
export type OpenLink = (
  url: string,
  token: string,
  events: LinkEvents,
) => Promise<VoiceLink>;
