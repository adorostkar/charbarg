import card1 from "./files/card-1.mp3?no-inline";
import card2 from "./files/card-2.mp3?no-inline";
import deal1 from "./files/deal-1.mp3?no-inline";
import deal2 from "./files/deal-2.mp3?no-inline";
import flip1 from "./files/flip-1.mp3?no-inline";
import flip2 from "./files/flip-2.mp3?no-inline";
import flip3 from "./files/flip-3.mp3?no-inline";
import slap from "./files/slap.mp3?no-inline";
import take from "./files/take.mp3?no-inline";

/*
 * The files are small, and a build would put a small file into the
 * script as a `data:` address. The page policy of the site allows the
 * page to fetch from the site only, not from a `data:` address. So each
 * file stays a file of its own (`?no-inline`).
 */

/*
 * The sounds of a game: cards that are dealt, a card that is played, a
 * trick that is taken, the trump, and "your turn".
 *
 * The card sounds are recorded sounds, cut from "Casino Audio" by Kenney
 * (CC0): see `files/README.md`. "Your turn" is two soft notes that the
 * browser makes itself.
 *
 * The rules:
 * - A sound goes with a move that the person sees at that moment, and
 *   one move makes one sound. So a page in the back plays no card
 *   sound: only "your turn", which is for that case.
 * - "Your turn" never plays together with another sound. It waits
 *   until the other sounds are over, and a little longer.
 * - No sound before the person tapped or pressed a key: a browser allows
 *   none before that. A sound that is asked for before is dropped, not
 *   kept for later.
 * - The first tap of a person can be the tap that starts a game, and
 *   the cards are dealt 0.03 to 0.2 s after it. The sound output needs
 *   up to 0.15 s to start after that tap. So a table fetches and reads
 *   the files when it opens (`prepare`), and a sound that is asked for
 *   while the output starts is given to it and comes out when it runs
 *   (`STARTING_MS`). If the output does not start, that sound is
 *   stopped: it does not wait for a later tap.
 * - The sounds belong to a table: it turns them on when it opens, if
 *   the person has "Game sounds" on, and off when it is gone. While
 *   they are off nothing plays, what plays stops, no sound file is
 *   fetched, and a tap makes no sound output.
 * - The level is low: people talk by voice at the same table.
 *
 * See "Sounds and motion" in design/tilework/DESIGN.md.
 */

/** The sounds by name. */
export type SoundName =
  /** Cards are dealt: one calm sound for a whole deal. */
  | "deal"
  /** One card is turned face up, to find the first Hakem. */
  | "flip"
  /** A card is played: it travels to the middle. */
  | "card"
  /** The cards of a trick slide to the player who won it. */
  | "take"
  /** The trump is named. */
  | "slap"
  /** It is my turn. */
  | "turn";

/** The files of each recorded sound: one of them plays, by chance. */
const FILES: Record<Exclude<SoundName, "turn">, readonly string[]> = {
  deal: [deal1, deal2],
  flip: [flip1, flip2, flip3],
  card: [card1, card2],
  take: [take],
  slap: [slap],
};

/** How loud each sound is, from 0 to 1, before the level of all sounds. */
const LEVELS: Record<SoundName, number> = {
  deal: 0.45,
  flip: 0.32,
  card: 0.6,
  take: 0.6,
  slap: 1,
  turn: 0.5,
};

/** The level of all sounds together. Low, under the voices of the table. */
export const SOUND_LEVEL = 0.4;

/**
 * "Your turn" starts this long after the last other sound is over, in
 * seconds. So nobody takes it for the sound of the card before.
 */
export const TURN_GAP = 0.25;

/**
 * How long the sound output may take to start after a tap, in
 * milliseconds. A sound that is asked for in this time is given to the
 * output and comes out when it runs. Measured at the first tap: 0.05 s
 * in Safari, 0.14 s in Firefox, at once in Chrome.
 */
export const STARTING_MS = 400;

/** Stop a sound that was asked for and did not start yet. */
export type CancelSound = () => void;

const nothing: CancelSound = () => {};

/** A recorded sound, ready to play. */
interface Clip {
  buffer: AudioBuffer;
  /** Where the sound starts in the buffer, in seconds: MP3 adds a gap. */
  lead: number;
}

/** Where the first sound of a buffer is, in seconds. */
function leadOf(buffer: AudioBuffer): number {
  const data = buffer.getChannelData(0);
  for (let at = 0; at < data.length; at += 1) {
    if (Math.abs(data[at]!) > 0.004) {
      return Math.max(0, at / buffer.sampleRate - 0.002);
    }
  }
  return 0;
}

type AudioContextClass = typeof AudioContext;

/**
 * Something that can read a sound file with no sound output: a browser
 * allows that before a person tapped. `null` if this browser has none.
 */
function fileReader(): Pick<BaseAudioContext, "decodeAudioData"> | null {
  if (typeof window === "undefined") return null;
  const scope = window as typeof window & {
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
  };
  const Reader = scope.OfflineAudioContext ?? scope.webkitOfflineAudioContext;
  if (!Reader) return null;
  try {
    return new Reader(1, 1, 44100);
  } catch {
    return null;
  }
}

/** The AudioContext of this browser, if it has one. */
function audioContextClass(): AudioContextClass | null {
  if (typeof window === "undefined") return null;
  const scope = window as typeof window & {
    webkitAudioContext?: AudioContextClass;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** Plays the sounds. The app has one: `sounds`. */
export class Sounds {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  /**
   * Each file, as soon as it is fetched: read already and ready to
   * play, or its bytes where this browser can read them only with the
   * sound output.
   */
  private files = new Map<string, Promise<AudioBuffer | ArrayBuffer | null>>();
  /** The output was asked to start, and may still be starting until then. */
  private startingUntil = 0;
  private clips = new Map<string, Clip>();
  private loading = false;
  /** The sounds that play or wait. */
  private playing = new Set<AudioScheduledSourceNode>();
  /** When the last recorded sound that was asked for is over. */
  private lastEnd = 0;
  /**
   * A table is open, and its person has "Game sounds" on. Until then
   * a tap wakes nothing: no sound output, and no file is fetched.
   */
  private on = false;
  /** The person tapped or pressed a key on this page, at any time. */
  private tapped = false;
  private watching = false;

  /**
   * Wait for the first tap or key of the person. From then on the
   * browser allows sound. Call it once, when the app starts.
   */
  watchForTap(): void {
    if (this.watching || audioContextClass() === null) return;
    this.watching = true;
    const wake = () => {
      this.tapped = true;
      this.wake();
    };
    // `click` is the one that counts on an iPhone: Safari there allows
    // sound from a click, not yet from the touch that comes before it.
    for (const event of ["pointerdown", "keydown", "touchend", "click"]) {
      window.addEventListener(event, wake, { capture: true, passive: true });
    }
    // A phone stops the sound of a page in the back. It may go on when
    // the page is in front again.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.context) wake();
    });
  }

  /** The person tapped: make the output, or wake it up again. */
  private wake(): void {
    // With the sounds off there is nothing to wake.
    if (!this.on) return;
    const Context = audioContextClass();
    if (Context === null) return;
    if (this.context === null) {
      try {
        this.context = new Context();
      } catch {
        return;
      }
      this.out = this.context.createGain();
      this.out.gain.value = SOUND_LEVEL;
      this.out.connect(this.context.destination);
      void this.load();
    }
    if (this.context.state !== "running") {
      this.context.resume().catch(() => {});
      this.startingUntil = Date.now() + STARTING_MS;
      // The output did not start (an iPhone before the click of a tap):
      // what was given to it meanwhile must not come out at a later tap.
      setTimeout(() => {
        if (this.context?.state !== "running") this.stopAll();
      }, STARTING_MS);
    }
  }

  /** Stop every sound that plays or waits. */
  private stopAll(): void {
    for (const source of this.playing) {
      try {
        source.stop();
      } catch {
        // It ended in this moment.
      }
    }
    this.playing.clear();
  }

  /**
   * Fetch the files of the recorded sounds and read them, once. They
   * come from the site itself. A table asks for this when it opens,
   * before anybody tapped: a browser allows the fetch and the reading,
   * only not the sound.
   *
   * Why not at the first tap: the tap that starts a game can be the
   * first tap of a person, and the cards are dealt 0.03 to 0.2 s after
   * it. A fetch that starts at the tap is not done by then, and the
   * deal was silent.
   */
  prepare(): void {
    if (typeof fetch !== "function") return;
    const reader = fileReader();
    for (const url of Object.values(FILES).flat()) {
      if (this.files.has(url)) continue;
      this.files.set(
        url,
        fetch(url)
          .then(async (reply) => {
            if (!reply.ok) return null;
            const bytes = await reply.arrayBuffer();
            if (reader === null) return bytes;
            const buffer = await reader.decodeAudioData(bytes);
            this.clips.set(url, { buffer, lead: leadOf(buffer) });
            return buffer;
          })
          // A sound that cannot be loaded is not played. The game goes on.
          .catch(() => null),
      );
    }
  }

  /** Make the fetched files ready to play. This needs the sound output. */
  private async load(): Promise<void> {
    const context = this.context;
    if (context === null || this.loading) return;
    this.loading = true;
    this.prepare();
    await Promise.all(
      [...this.files].map(async ([url, file]) => {
        try {
          const bytes = await file;
          // `prepare` read it already, where the browser can.
          if (!(bytes instanceof ArrayBuffer)) return;
          const buffer = await context.decodeAudioData(bytes);
          this.clips.set(url, { buffer, lead: leadOf(buffer) });
        } catch {
          // A sound that cannot be read is not played. The game goes on.
        }
      }),
    );
  }

  /**
   * Turn the sounds on or off. A table does it: on when it opens, if
   * the person has "Game sounds" on, and off when the setting goes off
   * or the table is gone. Off stops what plays.
   *
   * A person who tapped before (in the lobby, or on the switch itself)
   * needs no new tap: the output is made now. A browser that does not
   * start it without a tap starts it at the next tap.
   */
  setOn(on: boolean): void {
    this.on = on;
    if (!on) this.stopAll();
    else if (this.tapped) this.wake();
  }

  /**
   * The sounds can be heard now: the person tapped, and they are on.
   * The output runs, or a tap asked it to start a moment ago: then it
   * takes the sound and plays it when it runs.
   */
  private ready(): AudioContext | null {
    const context = this.context;
    if (!this.on || context === null || this.out === null) return null;
    if (context.state === "running") return context;
    return Date.now() < this.startingUntil ? context : null;
  }

  /**
   * Play a sound, now or `afterMs` from now. It is dropped when the
   * sounds are off, when the person has not tapped yet, and when the
   * page is in the back (but "your turn" plays there).
   *
   * "Your turn" waits until the other sounds are over.
   *
   * The answer stops the sound, if it did not start yet: for a move
   * that does not happen after all.
   */
  play(name: SoundName, afterMs = 0): CancelSound {
    const context = this.ready();
    if (context === null) return nothing;
    const at = context.currentTime + Math.max(0, afterMs) / 1000;
    if (name === "turn") {
      const start = Math.max(at, this.lastEnd + TURN_GAP);
      const notes = [
        this.note(context, 784, start, 0.16),
        this.note(context, 1047, start + 0.11, 0.26),
      ];
      return () => notes.forEach((note) => this.cancel(note, start));
    }
    // Nobody sees the cards of a page in the back.
    if (typeof document !== "undefined" && document.hidden) return nothing;
    const files = FILES[name];
    const clip = this.clips.get(
      files[Math.floor(Math.random() * files.length)]!,
    );
    if (!clip) return nothing;
    const source = context.createBufferSource();
    source.buffer = clip.buffer;
    // No two cards sound the same: a little higher or lower each time.
    const rate = 0.94 + Math.random() * 0.12;
    source.playbackRate.value = rate;
    const level = context.createGain();
    level.gain.value = LEVELS[name];
    source.connect(level).connect(this.out!);
    this.keep(source);
    this.lastEnd = Math.max(
      this.lastEnd,
      at + (clip.buffer.duration - clip.lead) / rate,
    );
    source.start(at, clip.lead);
    return () => this.cancel(source, at);
  }

  /** One soft note of "your turn". */
  private note(
    context: AudioContext,
    hertz: number,
    at: number,
    seconds: number,
  ): AudioScheduledSourceNode {
    const tone = context.createOscillator();
    tone.type = "sine";
    tone.frequency.value = hertz;
    const level = context.createGain();
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(LEVELS.turn, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    tone.connect(level).connect(this.out!);
    this.keep(tone);
    tone.start(at);
    tone.stop(at + seconds + 0.02);
    return tone;
  }

  /** Remember a sound while it plays or waits, so it can be stopped. */
  private keep(source: AudioScheduledSourceNode): void {
    this.playing.add(source);
    source.onended = () => this.playing.delete(source);
  }

  /** Stop a sound that waits. One that plays goes on to its end. */
  private cancel(source: AudioScheduledSourceNode, at: number): void {
    if (!this.playing.has(source)) return;
    if (this.context === null || this.context.currentTime >= at) return;
    this.playing.delete(source);
    try {
      source.stop();
    } catch {
      // It ended in this moment.
    }
  }
}

/** The sounds of the app. */
export const sounds = new Sounds();
