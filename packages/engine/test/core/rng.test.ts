import { describe, expect, it } from "vitest";
import { createRng, seedRng } from "../../src/index.ts";

function draw(seed: string, count: number, limit = 1000): number[] {
  const rng = createRng(seedRng(seed));
  return Array.from({ length: count }, () => rng.int(limit));
}

describe("seeded random", () => {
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
});
