import { chacha20Block } from "./chacha20.ts";
import { sha256, utf8Bytes } from "./sha256.ts";

/**
 * The saved state of a random source. It is plain data, so it can sit inside
 * a game state. It must never be sent to a browser: who knows it, knows
 * every shuffle to come.
 */
export interface RngState {
  /** The secret key: 8 numbers of 32 bits. */
  readonly key: readonly number[];
  /** How many blocks of 16 numbers are used up. */
  readonly block: number;
  /** How many numbers of the current block are used up: 0 to 15. */
  readonly word: number;
}

/** A seeded random source. The same state always gives the same numbers. */
export interface Rng {
  /** A whole number from 0 up to, but not including, `limit`. */
  int(limit: number): number;
  /** The state to save, so a later random source can go on from here. */
  state(): RngState;
}

const UINT32_RANGE = 0x1_0000_0000;
const WORDS_PER_BLOCK = 16;
const NO_NONCE = [0, 0, 0];

const isUint32 = (value: unknown) =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value < UINT32_RANGE;

/**
 * Turn a seed text into a starting state. The key is the SHA-256 hash of
 * the seed in UTF-8.
 *
 * The numbers are only as secret as the seed. For real games the server
 * must make the seed with a secure random source, with at least 128 random
 * bits (32 hex letters), and keep it secret.
 */
export function seedRng(seed: string): RngState {
  const hash = sha256(utf8Bytes(seed));
  // ChaCha20 reads its key as words with the low byte first.
  const key = Array.from({ length: 8 }, (_, i) => {
    const [b0, b1, b2, b3] = hash.slice(i * 4, i * 4 + 4) as [
      number,
      number,
      number,
      number,
    ];
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
  });
  return { key, block: 0, word: 0 };
}

/**
 * Make a random source that goes on from a saved state.
 *
 * The numbers are the ChaCha20 key stream (RFC 8439) for the key, with a
 * nonce of zero and a block counter that starts at 0. Without the key,
 * nobody can work out the next numbers from the numbers seen so far.
 */
export function createRng(state: RngState): Rng {
  const isValid =
    Array.isArray(state.key) &&
    state.key.length === 8 &&
    state.key.every(isUint32) &&
    isUint32(state.block) &&
    isUint32(state.word) &&
    state.word < WORDS_PER_BLOCK;
  if (!isValid) throw new Error("this is not a state of the random source");

  const key = [...state.key];
  let block = state.block;
  let word = state.word;
  // The 16 numbers of the current block. Made when first needed.
  let words: number[] | null = null;

  function nextUint32(): number {
    if (words === null) {
      if (!isUint32(block)) throw new Error("the random source is used up");
      words = chacha20Block(key, block, NO_NONCE);
    }
    const value = words[word]!;
    word += 1;
    if (word === WORDS_PER_BLOCK) {
      word = 0;
      block += 1;
      words = null;
    }
    return value;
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
    state: () => ({ key: [...key], block, word }),
  };
}
