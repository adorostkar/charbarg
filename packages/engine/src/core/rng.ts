/**
 * The saved state of a random source. It is plain data, so it can sit inside
 * a game state. It must never be sent to a browser.
 */
export type RngState = readonly [number, number, number, number];

/** A seeded random source. The same state always gives the same numbers. */
export interface Rng {
  /** A whole number from 0 up to, but not including, `limit`. */
  int(limit: number): number;
  /** The state to save, so a later random source can go on from here. */
  state(): RngState;
}

const UINT32_RANGE = 0x1_0000_0000;

/**
 * Turn a seed text into a starting state. For real games the server must
 * make the seed with a secure random source and keep it secret.
 */
export function seedRng(seed: string): RngState {
  // cyrb128 hash: spreads the seed text over four 32-bit numbers.
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  const rng = createRng([
    h1 >>> 0,
    (h2 ^ h1) >>> 0,
    (h3 ^ h1) >>> 0,
    (h4 ^ h1) >>> 0,
  ]);
  // The first numbers of a fresh state are not well mixed. Skip them.
  for (let i = 0; i < 16; i++) rng.int(2);
  return rng.state();
}

/** Make a random source that goes on from a saved state. */
export function createRng(state: RngState): Rng {
  let [a, b, c, d] = state;

  // sfc32: a small, fast generator with good statistical quality.
  function nextUint32(): number {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  }

  return {
    int(limit) {
      if (!Number.isInteger(limit) || limit < 1 || limit > UINT32_RANGE) {
        throw new RangeError(`limit must be a whole number from 1 to 2^32`);
      }
      // Throw away the top of the range, so every result is equally likely.
      const usable = UINT32_RANGE - (UINT32_RANGE % limit);
      let n = nextUint32();
      while (n >= usable) n = nextUint32();
      return n % limit;
    },
    state: () => [a >>> 0, b >>> 0, c >>> 0, d >>> 0],
  };
}
