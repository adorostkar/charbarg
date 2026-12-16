import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SOUND_LEVEL, Sounds, TURN_GAP } from "../../src/sound/sounds.ts";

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
    tap();
    await settle();
    return sounds;
  };

  test("no sound before the person tapped, and none is kept for later", async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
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

  test("on an iPhone only the click of a tap allows sound: one tap is enough", async () => {
    // Safari on an iPhone: the output can start only inside a click. A
    // start that is asked for at the touch before it does nothing.
    let allowed = false;
    class PhoneContext extends FakeContext {
      override resume() {
        if (allowed) this.state = "running";
        return Promise.resolve();
      }
    }
    vi.stubGlobal("AudioContext", PhoneContext);
    const sounds = new Sounds();
    sounds.watchForTap();
    // One tap of a finger: the touch, then its click.
    window.dispatchEvent(new Event("pointerdown"));
    window.dispatchEvent(new Event("touchend"));
    await settle();
    sounds.play("card");
    expect(started).toEqual([]);
    allowed = true;
    window.dispatchEvent(new Event("click"));
    allowed = false;
    await settle();
    // The same tap woke the sounds: the next card sounds.
    expect(contexts).toHaveLength(1);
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
    tap();
    sounds.play("card");
    expect(started).toEqual([]);
  });
});
