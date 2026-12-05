// ChaCha20 block function, as in RFC 8439 section 2.3. Internal to the
// random source. All numbers are words of 32 bits.

const rotl = (value: number, bits: number) =>
  (value << bits) | (value >>> (32 - bits));

function quarterRound(x: number[], a: number, b: number, c: number, d: number) {
  let xa = x[a]!;
  let xb = x[b]!;
  let xc = x[c]!;
  let xd = x[d]!;
  xa = (xa + xb) | 0;
  xd = rotl(xd ^ xa, 16);
  xc = (xc + xd) | 0;
  xb = rotl(xb ^ xc, 12);
  xa = (xa + xb) | 0;
  xd = rotl(xd ^ xa, 8);
  xc = (xc + xd) | 0;
  xb = rotl(xb ^ xc, 7);
  x[a] = xa;
  x[b] = xb;
  x[c] = xc;
  x[d] = xd;
}

/**
 * One ChaCha20 block: 16 words that look random to anyone who does not
 * know the key. `key` is 8 words, `nonce` is 3 words.
 */
export function chacha20Block(
  key: readonly number[],
  counter: number,
  nonce: readonly number[],
): number[] {
  const start = [
    0x61707865,
    0x3320646e,
    0x79622d32,
    0x6b206574,
    ...key,
    counter,
    ...nonce,
  ];
  const x = [...start];
  for (let round = 0; round < 10; round++) {
    quarterRound(x, 0, 4, 8, 12);
    quarterRound(x, 1, 5, 9, 13);
    quarterRound(x, 2, 6, 10, 14);
    quarterRound(x, 3, 7, 11, 15);
    quarterRound(x, 0, 5, 10, 15);
    quarterRound(x, 1, 6, 11, 12);
    quarterRound(x, 2, 7, 8, 13);
    quarterRound(x, 3, 4, 9, 14);
  }
  return x.map((word, i) => (word + start[i]!) >>> 0);
}
