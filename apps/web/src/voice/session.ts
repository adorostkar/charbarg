import type { VoiceResponse } from "@charbarg/protocol";
import {
  MicFailure,
  type LinkEnd,
  type MicProblem,
  type OpenLink,
  type VoiceLink,
} from "./link.ts";

/**
 * Where I am at the table.
 * - `seat`: I sit there. I may talk.
 * - `watch`: I have the table open and no seat. I only listen.
 * - `away`: I am not at the table (yet).
 */
export type VoicePlace = "seat" | "watch" | "away";

/**
 * What is wrong with voice right now.
 * - `off`: this site runs without voice.
 * - `down`: the voice service does not answer.
 * - `elsewhere`: I opened the voice of this table in another tab.
 * - `notReady`: the server has not given me the right to talk (yet).
 * - the rest: the microphone did not open.
 */
export type VoiceProblem =
  "off" | "down" | "elsewhere" | "notReady" | MicProblem;

/** Voice at one table, as this page has it at one moment. */
export interface VoiceSnapshot {
  /**
   * - `idle`: nothing to do: I am not at the table.
   * - `connecting`: on the way into the voice of the table.
   * - `on`: in it.
   * - `unavailable`: it does not work. `problem` says why.
   */
  status: "idle" | "connecting" | "on" | "unavailable";
  problem: VoiceProblem | null;
  /** My microphone is open and its sound is sent. */
  micOn: boolean;
  /** I hear the table: I want to, and the browser lets the page play. */
  soundOn: boolean;
  /**
   * The browser holds the sound back until the person taps the page.
   * Browsers do this to a page that was just opened.
   */
  needsTap: boolean;
  /** The ids of the people who talk right now. */
  talking: readonly string[];
  /** The ids of the people I muted, for me only. */
  muted: readonly string[];
}

/** A place to keep small choices while the tab is open. */
export interface VoiceStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface VoiceSessionOptions {
  tableId: string;
  /** Ask the server for a way into the voice of the table. */
  join: () => Promise<VoiceResponse>;
  open: OpenLink;
  /**
   * Did the person allow the microphone for this site before, so that
   * it opens with no question?
   */
  micAllowed: () => Promise<boolean>;
  store: VoiceStore;
  /** Something changed: read `snapshot` again. */
  onChange: () => void;
  /**
   * Tell the person about a problem, as a short note. It is called for
   * something they just asked for and did not get, and when another
   * tab took the voice over. That voice is not there at all is not
   * told this way: `snapshot.problem` has it, for the page to show.
   */
  onNote: (problem: VoiceProblem) => void;
}

/** After a lost connection or a failed try: when to try again. */
export const RETRY_MS = [2000, 5000, 15_000, 30_000];
/** How long a tap on "Mic" waits for the right to talk. */
export const RIGHT_WAIT_MS = 6000;

/**
 * Thrown by `join` when the server says that there is nothing to come
 * back to: the table is gone, or it has no voice. No new try is made.
 */
export class VoiceGone extends Error {
  override name = "VoiceGone";
}

/**
 * The voice of one table in this page: it comes in when I am at the
 * table, keeps the connection up, and holds my choices (microphone,
 * sound, who I muted). It has no React and no sound in it: the page
 * gives it the connection to use.
 *
 * The microphone opens only after a tap on "Mic". One thing is the same
 * as a tap: a page that is loaded again, in the same tab, by a person
 * who had the microphone on and whom the browser no longer asks.
 */
export class VoiceSession {
  readonly #options: VoiceSessionOptions;
  #place: VoicePlace = "away";
  #link: VoiceLink | null = null;
  /** Counts the tries to come in. A try that is not the newest gives up. */
  #attempt = 0;
  #failures = 0;
  #retry: ReturnType<typeof setTimeout> | null = null;
  #stopped = false;
  /** The person asked for the microphone, and it is not open yet. */
  #micWanted = false;
  #micBusy = false;
  #micWait: ReturnType<typeof setTimeout> | null = null;
  #soundWanted: boolean;
  #state: VoiceSnapshot;

  constructor(options: VoiceSessionOptions) {
    this.#options = options;
    this.#soundWanted = this.#read("sound") !== "off";
    let muted: string[] = [];
    try {
      const saved: unknown = JSON.parse(this.#read("muted") ?? "[]");
      if (Array.isArray(saved)) muted = saved.map(String);
    } catch {
      // Not a list: start with nobody muted.
    }
    this.#state = {
      status: "idle",
      problem: null,
      micOn: false,
      soundOn: false,
      needsTap: false,
      talking: [],
      muted,
    };
  }

  get snapshot(): VoiceSnapshot {
    return this.#state;
  }

  #key(name: string): string {
    return `charbarg.voice.${name}.${this.#options.tableId}`;
  }

  #read(name: string): string | null {
    try {
      return this.#options.store.getItem(this.#key(name));
    } catch {
      return null;
    }
  }

  /** Keep a choice, or forget it with `null`. */
  #write(name: string, value: string | null): void {
    try {
      if (value === null) this.#options.store.removeItem(this.#key(name));
      else this.#options.store.setItem(this.#key(name), value);
    } catch {
      // No storage. The choice then lasts until the page is loaded again.
    }
  }

  #set(changes: Partial<VoiceSnapshot>): void {
    const next = { ...this.#state, ...changes };
    const link = this.#link;
    const live = next.status === "on" && link !== null;
    next.soundOn = live && this.#soundWanted && link.canPlay;
    next.needsTap = live && this.#soundWanted && !link.canPlay;
    this.#state = next;
    if (!this.#stopped) this.#options.onChange();
  }

  #note(problem: VoiceProblem): void {
    if (!this.#stopped) this.#options.onNote(problem);
  }

  #applyQuiet(): void {
    this.#link?.setQuiet(this.#state.muted, !this.#soundWanted);
  }

  /** Where I am at the table changed. */
  setPlace(place: VoicePlace): void {
    if (this.#stopped || place === this.#place) return;
    const before = this.#place;
    this.#place = place;
    if (place === "away") {
      this.#leave();
      this.#set({ status: "idle", problem: null });
      return;
    }
    if (before === "seat") {
      // I gave up the seat: the microphone closes here and now. The
      // server takes the right to talk away too.
      this.#micWanted = false;
      this.#write("mic", null);
      void this.#closeMic();
    }
    if (before === "away") void this.#connect();
  }

  /** Drop the connection and every plan to make one. */
  #leave(): void {
    this.#attempt += 1;
    if (this.#retry) clearTimeout(this.#retry);
    this.#retry = null;
    if (this.#micWait) clearTimeout(this.#micWait);
    this.#micWait = null;
    this.#failures = 0;
    this.#micWanted = false;
    const link = this.#link;
    this.#link = null;
    link?.close();
    this.#state = { ...this.#state, micOn: false, talking: [] };
  }

  /** The page goes away. */
  stop(): void {
    this.#leave();
    this.#stopped = true;
  }

  /** `told`: the person knows already that voice is not available. */
  async #connect(told = false): Promise<void> {
    const attempt = ++this.#attempt;
    const current = () => attempt === this.#attempt && !this.#stopped;
    if (this.#retry) clearTimeout(this.#retry);
    this.#retry = null;
    if (this.#state.status !== "unavailable")
      this.#set({ status: "connecting" });

    let reply: VoiceResponse;
    try {
      reply = await this.#options.join();
    } catch (error) {
      if (!current()) return;
      if (error instanceof VoiceGone) {
        this.#set({ status: "idle", problem: null });
        return;
      }
      this.#failed(told);
      return;
    }
    if (!current()) return;
    if (reply.status === "unavailable") {
      if (reply.reason === "off") {
        const asked = this.#micWanted;
        this.#micWanted = false;
        this.#set({ status: "unavailable", problem: "off" });
        // The person tapped "Mic" while this was on its way: tell them.
        if (asked && !told) this.#note("off");
      } else {
        this.#failed(told);
      }
      return;
    }

    let link: VoiceLink;
    try {
      link = await this.#options.open(reply.url, reply.token, {
        talking: (ids) => {
          if (this.#link === link) this.#set({ talking: ids });
        },
        canTalk: (can) => {
          if (this.#link !== link) return;
          if (can) void this.#openMicIfWanted();
          else if (this.#state.micOn) void this.#closeMic();
        },
        canPlay: () => {
          if (this.#link === link) this.#set({});
        },
        ended: (why) => {
          if (this.#link === link) this.#ended(why);
        },
      });
    } catch {
      if (current()) this.#failed(told);
      return;
    }
    if (!current()) {
      link.close();
      return;
    }
    this.#link = link;
    this.#failures = 0;
    this.#applyQuiet();
    this.#set({ status: "on", problem: null });

    // A page that was loaded again, or a connection that came back: the
    // microphone opens again if the person had it on. Without a tap,
    // only if the browser no longer asks.
    if (this.#place !== "seat") {
      this.#micWanted = false;
      return;
    }
    if (!this.#micWanted && this.#read("mic") === "on") {
      const allowed = await this.#options.micAllowed().catch(() => false);
      if (this.#link !== link || this.#place !== "seat") return;
      if (allowed) this.#micWanted = true;
      else this.#write("mic", null);
    }
    void this.#openMicIfWanted();
  }

  /** A try to come in failed. Say so, and try again later. */
  #failed(told = false): void {
    const wait = RETRY_MS[this.#failures] ?? RETRY_MS.at(-1)!;
    this.#failures += 1;
    const asked = this.#micWanted;
    this.#micWanted = false;
    this.#set({ status: "unavailable", problem: "down" });
    // The person tapped "Mic" while this was on its way: tell them.
    if (asked && !told) this.#note("down");
    this.#retryIn(wait);
  }

  #retryIn(ms: number): void {
    if (this.#retry) clearTimeout(this.#retry);
    this.#retry = setTimeout(() => {
      this.#retry = null;
      if (this.#place !== "away") void this.#connect();
    }, ms);
  }

  /** The connection is over, and this page did not close it. */
  #ended(why: LinkEnd): void {
    this.#link = null;
    const micWasOn = this.#state.micOn;
    const gone = { micOn: false, talking: [] };
    if (why === "left" || this.#place === "away") {
      this.#micWanted = false;
      this.#set({ ...gone, status: "idle", problem: null });
    } else if (why === "elsewhere") {
      // The other tab has the voice now. Do not fight over it.
      this.#micWanted = false;
      this.#write("mic", null);
      this.#set({ ...gone, status: "unavailable", problem: "elsewhere" });
      this.#note("elsewhere");
    } else {
      // The microphone comes back with the connection, if it was on.
      this.#micWanted = this.#micWanted || micWasOn;
      this.#set({ ...gone, status: "connecting", problem: null });
      this.#retryIn(RETRY_MS[0]!);
    }
  }

  async #closeMic(): Promise<void> {
    if (this.#state.micOn) this.#set({ micOn: false });
    await this.#link?.setMic(false).catch(() => {});
  }

  /** Open the microphone, if the person asked for it and I may talk. */
  async #openMicIfWanted(): Promise<void> {
    const link = this.#link;
    if (!link || !this.#micWanted || this.#micBusy) return;
    if (this.#place !== "seat" || !link.canTalk) return;
    this.#micBusy = true;
    try {
      await link.setMic(true);
      if (this.#link !== link) return;
      if (!this.#micWanted || this.#place !== "seat") {
        // The person changed their mind in the meantime.
        await link.setMic(false).catch(() => {});
        return;
      }
      this.#micWanted = false;
      this.#write("mic", "on");
      this.#set({ micOn: true, problem: null });
    } catch (error) {
      if (this.#link !== link) return;
      const problem = error instanceof MicFailure ? error.problem : "micFailed";
      this.#micWanted = false;
      this.#write("mic", null);
      this.#set({ micOn: false, problem });
      this.#note(problem);
    } finally {
      this.#micBusy = false;
    }
  }

  /** The person tapped "Mic". */
  toggleMic(): void {
    if (this.#stopped || this.#place !== "seat") return;
    if (this.#state.micOn || this.#micWanted) {
      this.#micWanted = false;
      this.#write("mic", null);
      void this.#closeMic();
      this.#set({});
      return;
    }
    const { status, problem } = this.#state;
    if (status === "unavailable") {
      if (problem) this.#note(problem);
      if (problem === "off") return;
      // Try again now. The microphone opens if that works. If it does
      // not, the person was told already.
      void this.#connect(true);
      this.#micWanted = true;
      this.#waitForMic();
      return;
    }
    this.#micWanted = true;
    this.#waitForMic();
    void this.#openMicIfWanted();
  }

  /**
   * The person asked for the microphone. The server gives the right to
   * talk a moment after I came in or sat down. Wait for it, but not
   * for ever.
   */
  #waitForMic(): void {
    if (this.#micWait) clearTimeout(this.#micWait);
    this.#micWait = setTimeout(() => {
      this.#micWait = null;
      if (!this.#micWanted || this.#micBusy || this.#state.micOn) return;
      this.#micWanted = false;
      if (this.#state.status !== "unavailable") {
        this.#set({ problem: "notReady" });
      }
      this.#note("notReady");
    }, RIGHT_WAIT_MS);
  }

  /** A person who watches turned the sound of the table on or off. */
  toggleSound(): void {
    if (this.#stopped || this.#place === "away") return;
    const { status, problem } = this.#state;
    if (status === "unavailable") {
      if (problem) this.#note(problem);
      if (problem !== "off") void this.#connect();
      return;
    }
    this.#soundWanted = !this.#state.soundOn;
    this.#write("sound", this.#soundWanted ? null : "off");
    this.#applyQuiet();
    if (this.#soundWanted) this.#play();
    this.#set({});
  }

  /** Mute a person for me only, or hear them again. */
  toggleMuted(id: string): void {
    if (this.#stopped) return;
    const muted = this.#state.muted.includes(id)
      ? this.#state.muted.filter((one) => one !== id)
      : [...this.#state.muted, id];
    this.#write("muted", muted.length > 0 ? JSON.stringify(muted) : null);
    this.#state = { ...this.#state, muted };
    this.#applyQuiet();
    this.#set({});
  }

  /**
   * The person tapped somewhere on the page. A browser that held the
   * sound back lets it play now.
   */
  tapped(): void {
    if (this.#state.needsTap) this.#play();
  }

  #play(): void {
    const link = this.#link;
    if (!link) return;
    void link
      .play()
      .catch(() => {})
      .then(() => {
        if (this.#link === link) this.#set({});
      });
  }
}
