import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  SOUND_LEVEL,
  Sounds,
  STARTING_MS,
  TURN_GAP,
} from "../../src/sound/sounds.ts";

/*
 * The rules of the game sounds, with a stand-in for the sound output of
 * a browser.
 */

/** What the stand-in output was asked to play. */
interface Started {
  kind: "clip" | "tone";
  at: number;
  stopped: boolean;
}

let started: Started[];
let contexts: FakeContext[];

class FakeNode {
  gain = {
    value: 1,
    setValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  };
  playbackRate = { value: 1 };
  frequency = { value: 0 };
  type = "sine";
  buffer: unknown = null;
  onended: (() => void) | null = null;
  private record: Started | null = null;
  private readonly kind: Started["kind"];
  constructor(kind: Started["kind"]) {
    this.kind = kind;
  }
  connect<T>(next: T): T {
    return next;
  }
  start(at: number) {
    this.record = { kind: this.kind, at, stopped: false };
    started.push(this.record);
  }
  /** With a time: the planned end of a note. With none: stop it now. */
  stop(at?: number) {
    if (at === undefined && this.record) this.record.stopped = true;
  }
}

class FakeContext {
  state: "suspended" | "running" = "suspended";
  currentTime = 10;
  destination = {};
  constructor() {
    contexts.push(this);
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  createGain() {
    return new FakeNode("clip");
  }
  createBufferSource() {
    return new FakeNode("clip");
  }
  createOscillator() {
    return new FakeNode("tone");
  }
  decodeAudioData() {
    // A sound of 0.3 seconds.
    return Promise.resolve({
      sampleRate: 44100,
      duration: 0.3,
      getChannelData: () => new Float32Array([0.5]),
    });
  }
}

/** Let the loading of the sound files finish. */
const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};
const tap = () => window.dispatchEvent(new Event("pointerdown"));

beforeEach(() => {
  started = [];
  contexts = [];
  // Every sound at its own speed: not higher, not lower.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      }),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the game sounds", () => {
  /** The sounds after the first tap of a person, with the files loaded. */
  const awake = async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    tap();
    await settle();
    return sounds;
  };

  test("no sound before the person tapped, and none is kept for later", async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    sounds.play("card");
    sounds.play("turn");
    // Nothing was made, and nothing was fetched.
    expect(contexts).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();

    tap();
    await settle();
    // The old sounds do not play now.
    expect(started).toEqual([]);
    sounds.play("card");
    expect(started).toHaveLength(1);
  });

  test("after a tap a sound plays, now or a little later, at a low level", async () => {
    const sounds = await awake();
    // One output for all sounds, and the files come from the site.
    expect(contexts).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(9);
    expect(SOUND_LEVEL).toBeLessThanOrEqual(0.5);

    sounds.play("card");
    sounds.play("take", 300);
    expect(started.map((one) => one.at)).toEqual([10, 10.3]);
  });

  test('"your turn" is two notes, and it never plays together with another sound', async () => {
    const sounds = await awake();
    // Nothing else sounds: the notes start at once.
    sounds.play("turn");
    expect(started).toEqual([
      { kind: "tone", at: 10, stopped: false },
      { kind: "tone", at: 10.11, stopped: false },
    ]);

    // The card of the player before me sounds for 0.3 seconds. The
    // notes come when it is over, and a little later.
    started.length = 0;
    sounds.play("card");
    sounds.play("turn");
    expect(started[1]!.at).toBeCloseTo(10 + 0.3 + TURN_GAP);
    expect(TURN_GAP).toBeGreaterThanOrEqual(0.2);

    // A sound that still waits for its move counts too.
    started.length = 0;
    sounds.play("take", 1100);
    sounds.play("turn");
    expect(started[1]!.at).toBeCloseTo(10 + 1.1 + 0.3 + TURN_GAP);
  });

  test("a sound that waits for its move can be stopped, and one that plays goes on", async () => {
    const sounds = await awake();
    const now = sounds.play("card");
    const later = sounds.play("take", 1100);
    now();
    later();
    expect(started.map((one) => one.stopped)).toEqual([false, true]);

    // I played before my notes started: they do not play.
    started.length = 0;
    sounds.play("card");
    const notes = sounds.play("turn");
    notes();
    expect(started.map((one) => one.stopped)).toEqual([false, true, true]);
  });

  test('a page in the back plays no card sound, but "your turn" plays', async () => {
    const sounds = await awake();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    sounds.play("card");
    sounds.play("deal");
    sounds.play("take", 500);
    expect(started).toEqual([]);
    sounds.play("turn");
    expect(started.map((one) => one.kind)).toEqual(["tone", "tone"]);
  });

  test("with the sounds turned off nothing plays, and what plays stops", async () => {
    const sounds = await awake();
    sounds.play("take");
    sounds.play("deal", 900);
    sounds.setOn(false);
    expect(started.map((one) => one.stopped)).toEqual([true, true]);
    sounds.play("card");
    sounds.play("turn");
    expect(started).toHaveLength(2);
    // On again: the next sound plays.
    sounds.setOn(true);
    sounds.play("card");
    expect(started).toHaveLength(3);
  });

  test("a table fetches the files when it opens, so a sound right after the first tap plays", async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    // A table opens: the files are fetched, with no sound output yet.
    sounds.prepare();
    sounds.prepare();
    expect(fetch).toHaveBeenCalledTimes(9);
    expect(contexts).toHaveLength(0);
    await settle();
    // The first tap starts the game, and the cards are dealt at once.
    tap();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(9);
    sounds.play("deal");
    expect(started).toHaveLength(1);
  });

  /** An output that starts only when the browser allows it, as on a phone. */
  let allowed = false;
  class SlowContext extends FakeContext {
    override resume() {
      if (allowed) this.state = "running";
      return Promise.resolve();
    }
  }

  test("a sound that is asked for while the output starts is given to it, and plays when it runs", async () => {
    // Safari and Firefox need 0.05 to 0.15 s to start the output after
    // the first tap. The tap started the game, and the cards are dealt
    // before the output runs.
    allowed = false;
    vi.stubGlobal("AudioContext", SlowContext);
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    sounds.prepare();
    await settle();
    tap();
    await settle();
    expect(contexts[0]!.state).toBe("suspended");
    sounds.play("deal");
    // The output has it. Its clock stands still until it runs.
    expect(started).toEqual([{ kind: "clip", at: 10, stopped: false }]);
  });

  test("when the output does not start, what was given to it is stopped: nothing waits for a later tap", async () => {
    vi.useFakeTimers();
    allowed = false;
    vi.stubGlobal("AudioContext", SlowContext);
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    sounds.prepare();
    await settle();
    // A finger touches the page and scrolls: no click follows, and a
    // phone does not start the output.
    window.dispatchEvent(new Event("pointerdown"));
    await settle();
    sounds.play("card");
    expect(started.map((one) => one.stopped)).toEqual([false]);
    vi.advanceTimersByTime(STARTING_MS);
    expect(started.map((one) => one.stopped)).toEqual([true]);
    // From now on a sound is dropped, until a tap starts the output.
    sounds.play("card");
    expect(started).toHaveLength(1);
    vi.useRealTimers();
  });

  test("on an iPhone only the click of a tap allows sound: one tap is enough", async () => {
    // Safari on an iPhone: the output can start only inside a click. A
    // start that is asked for at the touch before it does nothing.
    allowed = false;
    vi.stubGlobal("AudioContext", SlowContext);
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    // One tap of a finger: the touch, then its click.
    window.dispatchEvent(new Event("pointerdown"));
    window.dispatchEvent(new Event("touchend"));
    await settle();
    expect(contexts[0]!.state).toBe("suspended");
    allowed = true;
    window.dispatchEvent(new Event("click"));
    allowed = false;
    await settle();
    // The same tap started the output: one output, and it runs.
    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.state).toBe("running");
    sounds.play("card");
    expect(started).toHaveLength(1);
  });

  test("where the browser can read a file with no sound output, the files are ready before the first tap", async () => {
    const read = vi.fn(() =>
      Promise.resolve({
        sampleRate: 44100,
        duration: 0.3,
        getChannelData: () => new Float32Array([0.5]),
      }),
    );
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        decodeAudioData = read;
      },
    );
    const live = vi.spyOn(FakeContext.prototype, "decodeAudioData");
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    sounds.prepare();
    await settle();
    // All nine are read, and no sound output was made for it.
    expect(read).toHaveBeenCalledTimes(9);
    expect(contexts).toHaveLength(0);
    tap();
    // No waiting: the sound right after the tap plays.
    sounds.play("deal");
    expect(started).toHaveLength(1);
    await settle();
    expect(live).not.toHaveBeenCalled();
  });

  test("with the sounds off a tap wakes nothing: no sound output, and no file is fetched", async () => {
    // No table is open, or its person has "Game sounds" off.
    const sounds = new Sounds();
    sounds.watchForTap();
    tap();
    window.dispatchEvent(new Event("click"));
    await settle();
    sounds.play("card");
    expect(contexts).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(started).toEqual([]);

    // A table opens with the sounds on. The person tapped before, in
    // the lobby: no new tap is needed.
    sounds.setOn(true);
    sounds.prepare();
    await settle();
    expect(contexts).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(9);
    sounds.play("card");
    expect(started).toHaveLength(1);

    // The table is gone: the sound stops, and a tap wakes nothing again.
    sounds.setOn(false);
    expect(started[0]!.stopped).toBe(true);
    tap();
    sounds.play("card");
    expect(started).toHaveLength(1);
  });

  test("a sound that cannot be loaded is left out, and the others play", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.includes("slap")
          ? Promise.reject(new Error("no network"))
          : Promise.resolve({
              ok: true,
              arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
            }),
      ),
    );
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    tap();
    await settle();
    sounds.play("slap");
    expect(started).toHaveLength(0);
    sounds.play("take");
    expect(started).toHaveLength(1);
  });

  test("a browser with no sound output plays nothing and breaks nothing", () => {
    vi.stubGlobal("AudioContext", undefined);
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.setOn(true);
    tap();
    sounds.play("card");
    expect(started).toEqual([]);
  });
});
