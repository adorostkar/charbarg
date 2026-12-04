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
