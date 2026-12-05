import type { VoiceResponse } from "@charbarg/protocol";
import {
  MicFailure,
  type LinkEvents,
  type MicProblem,
  type OpenLink,
  type VoiceLink,
} from "../../src/voice/link.ts";
import type { VoiceStore } from "../../src/voice/session.ts";

/** One connection that a test page opened, for the test to look at and steer. */
export class FakeLink implements VoiceLink {
  canTalk: boolean;
  canPlay: boolean;
  micOpen = false;
  /** How many times the microphone was opened. */
  micOpened = 0;
  closed = false;
  played = 0;
  quiet: { ids: readonly string[]; everyone: boolean } = {
    ids: [],
    everyone: false,
  };
  /** Why the microphone will not open, or `null` if it will. */
  micProblem: MicProblem | null;
  readonly token: string;
  readonly events: LinkEvents;

  constructor(voice: FakeVoice, token: string, events: LinkEvents) {
    this.token = token;
    this.events = events;
    this.canTalk = voice.canTalk;
    this.canPlay = voice.canPlay;
    this.micProblem = voice.micProblem;
  }

  async setMic(on: boolean): Promise<void> {
    if (on && this.micProblem) throw new MicFailure(this.micProblem);
    // The voice service takes no sound from a person with no right.
    if (on && !this.canTalk) throw new Error("not allowed to publish");
    if (on && !this.micOpen) this.micOpened += 1;
    this.micOpen = on;
  }

  async play(): Promise<void> {
    this.played += 1;
    this.canPlay = true;
  }

  setQuiet(ids: readonly string[], everyone: boolean): void {
    this.quiet = { ids, everyone };
  }

  close(): void {
    this.closed = true;
    this.micOpen = false;
    this.events.ended("left");
  }

  /** The server gives the right to talk, or takes it away. */
  giveRight(can: boolean): void {
    this.canTalk = can;
    if (!can) this.micOpen = false;
    this.events.canTalk(can);
  }
}

/** A stand-in for the server and the voice service, as a page sees them. */
export class FakeVoice {
  /** What the server answers to "let me in". An error is thrown. */
  reply: VoiceResponse | Error = {
    status: "ready",
    url: "wss://voice.test",
    token: "token-1",
  };
  /** The voice service cannot be reached. */
  unreachable = false;
  /** What a new connection starts with. */
  canTalk = false;
  canPlay = true;
  micProblem: MicProblem | null = null;
  /** Does the browser open the microphone with no question? */
  micAllowed = false;
  joins = 0;
  readonly links: FakeLink[] = [];
  readonly saved = new Map<string, string>();

  /** The newest connection. */
  get link(): FakeLink {
    const link = this.links.at(-1);
    if (!link) throw new Error("No connection was opened");
    return link;
  }

  readonly join = async (): Promise<VoiceResponse> => {
    this.joins += 1;
    if (this.reply instanceof Error) throw this.reply;
    return this.reply;
  };

  readonly open: OpenLink = async (_url, token, events) => {
    if (this.unreachable) throw new Error("unreachable");
    const link = new FakeLink(this, token, events);
    this.links.push(link);
    return link;
  };

  readonly store: VoiceStore = {
    getItem: (key) => this.saved.get(key) ?? null,
    setItem: (key, value) => void this.saved.set(key, value),
    removeItem: (key) => void this.saved.delete(key),
  };
}
