import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SOUND_LEVEL, Sounds } from "../../src/sound/sounds.ts";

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
  stop() {
    if (this.record) this.record.stopped = true;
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
    return Promise.resolve({
      sampleRate: 44100,
      getChannelData: () => new Float32Array([0, 0, 0.5]),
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
afterEach(() => vi.unstubAllGlobals());

describe("the game sounds", () => {
  test("no sound before the person tapped, and none is kept for later", async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
    sounds.play("swish");
    sounds.play("turn");
    // Nothing was made, and nothing was fetched.
    expect(contexts).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();

    tap();
    await settle();
    // The old sounds do not play now.
    expect(started).toEqual([]);
    sounds.play("swish");
    expect(started).toHaveLength(1);
  });

  test("after a tap a sound plays, now or a little later, at a low level", async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
    tap();
    await settle();
    // One output for all sounds, and the files come from the site.
    expect(contexts).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(9);
    expect(SOUND_LEVEL).toBeLessThanOrEqual(0.5);

    sounds.play("land");
    sounds.play("deal", 300);
    expect(started.map((one) => one.at)).toEqual([10, 10.3]);
    // "Your turn" is two notes the browser makes itself.
    sounds.play("turn");
    expect(started.slice(2).map((one) => one.kind)).toEqual(["tone", "tone"]);
  });

  test("with the sounds turned off nothing plays, and what plays stops", async () => {
    const sounds = new Sounds();
    sounds.watchForTap();
    tap();
    await settle();
    sounds.play("take");
    sounds.play("deal", 900);
    sounds.setOn(false);
    expect(started.map((one) => one.stopped)).toEqual([true, true]);
    sounds.play("swish");
    sounds.play("turn");
    expect(started).toHaveLength(2);
    // On again: the next sound plays.
    sounds.setOn(true);
    sounds.play("swish");
    expect(started).toHaveLength(3);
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
    sounds.play("swish");
    expect(started).toEqual([]);
  });
});
