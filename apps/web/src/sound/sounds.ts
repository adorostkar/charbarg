import deal1 from "./files/deal-1.mp3?no-inline";
import deal2 from "./files/deal-2.mp3?no-inline";
import deal3 from "./files/deal-3.mp3?no-inline";
import land1 from "./files/land-1.mp3?no-inline";
import land2 from "./files/land-2.mp3?no-inline";
import slap from "./files/slap.mp3?no-inline";
import swish1 from "./files/swish-1.mp3?no-inline";
import swish2 from "./files/swish-2.mp3?no-inline";
import take from "./files/take.mp3?no-inline";

/*
 * The files are small, and a build would put a small file into the
 * script as a `data:` address. The page policy of the site allows the
 * page to fetch from the site only, not from a `data:` address. So each
 * file stays a file of its own (`?no-inline`).
 */

/*
 * The sounds of a game: a card that is dealt, played and taken, the
 * trump, and "your turn".
 *
 * The card sounds are recorded sounds, cut from "Casino Audio" by Kenney
 * (CC0): see `files/README.md`. "Your turn" is two soft notes that the
 * browser makes itself.
 *
 * The rules:
 * - No sound before the person tapped or pressed a key: a browser allows
 *   none before that. A sound that is asked for before is dropped, not
 *   kept for later.
 * - The person can turn the sounds off in the settings ("Game sounds").
 *   Then nothing plays, and what plays stops.
 * - The level is low: people talk by voice at the same table.
 *
 * See "Sounds and motion" in design/tilework/DESIGN.md.
 */

/** The sounds by name. */
export type SoundName =
  /** A packet of cards goes to a seat. */
  | "deal"
  /** A card leaves a hand. */
  | "swish"
  /** A card lands on the cloth. */
  | "land"
  /** The cards of a trick slide to the player who won it. */
  | "take"
  /** The trump is named. */
  | "slap"
  /** It is my turn. */
  | "turn";

/** The files of each recorded sound: one of them plays, by chance. */
const FILES: Record<Exclude<SoundName, "turn">, readonly string[]> = {
  deal: [deal1, deal2, deal3],
  swish: [swish1, swish2],
  land: [land1, land2],
  take: [take],
  slap: [slap],
};

/** How loud each sound is, from 0 to 1, before the level of all sounds. */
const LEVELS: Record<SoundName, number> = {
  deal: 0.32,
  swish: 0.6,
  land: 0.7,
  take: 0.6,
  slap: 1,
  turn: 0.5,
};

/** The level of all sounds together. Low, under the voices of the table. */
export const SOUND_LEVEL = 0.4;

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
  private clips = new Map<string, Clip>();
  private loading = false;
  private playing = new Set<AudioScheduledSourceNode>();
  private on = true;
  private watching = false;

  /**
   * Wait for the first tap or key of the person. From then on the
   * browser allows sound. Call it once, when the app starts.
   */
  watchForTap(): void {
    if (this.watching || audioContextClass() === null) return;
    this.watching = true;
    const wake = () => this.wake();
    for (const event of ["pointerdown", "keydown", "touchend"]) {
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
    }
  }

  /** Fetch the recorded sounds, once. They come from the site itself. */
  private async load(): Promise<void> {
    const context = this.context;
    if (context === null || this.loading) return;
    this.loading = true;
    const urls = Object.values(FILES).flat();
    await Promise.all(
      urls.map(async (url) => {
        try {
          const reply = await fetch(url);
          if (!reply.ok) return;
          const buffer = await context.decodeAudioData(
            await reply.arrayBuffer(),
          );
          this.clips.set(url, { buffer, lead: leadOf(buffer) });
        } catch {
          // A sound that cannot be loaded is not played. The game goes on.
        }
      }),
    );
  }

  /** The setting "Game sounds" of the person. Off stops what plays. */
  setOn(on: boolean): void {
    this.on = on;
    if (on) return;
    for (const source of this.playing) {
      try {
        source.stop();
      } catch {
        // It ended in this moment.
      }
    }
    this.playing.clear();
  }

  /** The sounds can be heard now: the person tapped, and they are on. */
  private ready(): AudioContext | null {
    const context = this.context;
    if (!this.on || context === null || this.out === null) return null;
    return context.state === "running" ? context : null;
  }

  /**
   * Play a sound, now or `afterMs` from now. It is dropped when the
   * sounds are off or the person has not tapped yet.
   */
  play(name: SoundName, afterMs = 0): void {
    const context = this.ready();
    if (context === null) return;
    const at = context.currentTime + Math.max(0, afterMs) / 1000;
    if (name === "turn") {
      this.note(context, 784, at, 0.16);
      this.note(context, 1047, at + 0.11, 0.26);
      return;
    }
    const files = FILES[name];
    const clip = this.clips.get(
      files[Math.floor(Math.random() * files.length)]!,
    );
    if (!clip) return;
    const source = context.createBufferSource();
    source.buffer = clip.buffer;
    // No two cards sound the same: a little higher or lower each time.
    source.playbackRate.value = 0.94 + Math.random() * 0.12;
    const level = context.createGain();
    level.gain.value = LEVELS[name];
    source.connect(level).connect(this.out!);
    this.keep(source);
    source.start(at, clip.lead);
  }

  /** One soft note of "your turn". */
  private note(
    context: AudioContext,
    hertz: number,
    at: number,
    seconds: number,
  ): void {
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
  }

  /** Remember a sound while it plays, so "off" can stop it. */
  private keep(source: AudioScheduledSourceNode): void {
    this.playing.add(source);
    source.onended = () => this.playing.delete(source);
  }
}

/** The sounds of the app. */
export const sounds = new Sounds();
