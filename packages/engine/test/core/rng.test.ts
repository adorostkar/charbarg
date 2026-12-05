import { describe, expect, it } from "vitest";
import { createRng, seedRng, type RngState } from "../../src/index.ts";

function draw(seed: string, count: number, limit = 1000): number[] {
  const rng = createRng(seedRng(seed));
  return Array.from({ length: count }, () => rng.int(limit));
}

const ZERO_KEY: RngState = { key: [0, 0, 0, 0, 0, 0, 0, 0], block: 0, word: 0 };

describe("seeded random", () => {
  it("gives the ChaCha20 key stream of RFC 8439, appendix A.1", () => {
    // Test vectors 1 and 2: key and nonce of zeros, block counters 0 and 1.
    // A limit of 2^32 gives the numbers of the generator as they are.
    const rng = createRng(ZERO_KEY);
    const numbers = Array.from({ length: 32 }, () => rng.int(2 ** 32));
    expect(numbers).toEqual([
      0xade0b876, 0x903df1a0, 0xe56a5d40, 0x28bd8653, 0xb819d2bd, 0x1aed8da0,
      0xccef36a8, 0xc70d778b, 0x7c5941da, 0x8d485751, 0x3fe02477, 0x374ad8b8,
      0xf4b8436a, 0x1ca11815, 0x69b687c3, 0x8665eeb2, 0xbee7079f, 0x7a385155,
      0x7c97ba98, 0x0d082d73, 0xa0290fcb, 0x6965e348, 0x3e53c612, 0xed7aee32,
      0x7621b729, 0x434ee69c, 0xb03371d5, 0xd539d874, 0x281fed31, 0x45fb0a51,
      0x1f0ae1ac, 0x6f4d794b,
    ]);
    expect(rng.state()).toEqual({ ...ZERO_KEY, block: 2 });
  });

  it("uses the SHA-256 hash of the seed as the key", () => {
    // SHA-256 of "abc" is ba7816bf 8f01cfea ... f20015ad. The key holds
    // the same bytes, as words with the low byte first.
    expect(seedRng("abc")).toEqual({
      key: [
        0xbf1678ba, 0xeacf018f, 0xde404141, 0x2322ae5d, 0xa36103b0, 0x9c7a1796,
        0x61ff10b4, 0xad1500f2,
      ],
      block: 0,
      word: 0,
    });
  });

  it("gives the same numbers for the same seed", () => {
    expect(draw("table-1", 50)).toEqual(draw("table-1", 50));
  });

  it("gives other numbers for another seed", () => {
    expect(draw("table-1", 50)).not.toEqual(draw("table-2", 50));
  });

  it("goes on from a saved state, also after a trip through JSON", () => {
    const rng = createRng(seedRng("save"));
    for (let i = 0; i < 10; i++) rng.int(52);
    const saved = JSON.parse(JSON.stringify(rng.state()));
    const expected = Array.from({ length: 20 }, () => rng.int(52));

    const resumed = createRng(saved);
    expect(Array.from({ length: 20 }, () => resumed.int(52))).toEqual(expected);
  });

  it("stays in range and hits every value about equally often", () => {
    const counts = [0, 0, 0, 0, 0, 0];
    for (const n of draw("dice", 60_000, 6)) {
      expect(Number.isInteger(n) && n >= 0 && n < 6).toBe(true);
      counts[n]! += 1;
    }
    for (const count of counts) {
      expect(count).toBeGreaterThan(9_500);
      expect(count).toBeLessThan(10_500);
    }
  });

  it("refuses a limit that is not a whole number of 1 or more", () => {
    const rng = createRng(seedRng("x"));
    expect(() => rng.int(0)).toThrow(RangeError);
    expect(() => rng.int(2.5)).toThrow(RangeError);
  });

  it("refuses a state that is broken", () => {
    const broken = [
      { ...ZERO_KEY, key: [0, 0, 0, 0] },
      { ...ZERO_KEY, key: [0, 0, 0, 0, 0, 0, 0, -1] },
      { ...ZERO_KEY, word: 16 },
      { ...ZERO_KEY, block: 0.5 },
      [1, 2, 3, 4],
    ];
    for (const state of broken) {
      expect(() => createRng(state as RngState)).toThrow("not a state");
    }
  });

  it("stops with an error, and does not start again, when it is used up", () => {
    const rng = createRng({ ...ZERO_KEY, block: 2 ** 32 - 1, word: 15 });
    rng.int(2);
    expect(() => rng.int(2)).toThrow("used up");
  });
});
