/**
 * Counts tries per key in a window of time. It lives in memory, which is
 * enough for one server process. A restart forgets the counts.
 */
export class RateLimiter {
  readonly #max: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #windows = new Map<string, { count: number; resetAt: number }>();

  constructor(max: number, windowMs: number, now: () => number = Date.now) {
    this.#max = max;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Count one try. `false` means: too many, refuse it. */
  allow(key: string): boolean {
    const now = this.#now();
    if (this.#windows.size > 10_000) this.#sweep(now);
    const window = this.#windows.get(key);
    if (window === undefined || window.resetAt <= now) {
      this.#windows.set(key, { count: 1, resetAt: now + this.#windowMs });
      return this.#max >= 1;
    }
    window.count += 1;
    return window.count <= this.#max;
  }

  /** Start this key from zero again. */
  forget(key: string): void {
    this.#windows.delete(key);
  }

  #sweep(now: number): void {
    for (const [key, window] of this.#windows) {
      if (window.resetAt <= now) this.#windows.delete(key);
    }
  }
}

const MINUTE = 60_000;

/** Every limit of the site, in one place. */
export function createLimits(now: () => number) {
  return {
    /** Login tries from one address. */
    loginIp: new RateLimiter(30, 15 * MINUTE, now),
    /** Login tries for one account. A good login starts it from zero. */
    loginEmail: new RateLimiter(10, 15 * MINUTE, now),
    /** Reset mails asked from one address. */
    forgotIp: new RateLimiter(10, 60 * MINUTE, now),
    /** Reset mails for one account. */
    forgotEmail: new RateLimiter(3, 60 * MINUTE, now),
    /** Tries of links from emails (sign-up, reset, guest) from one address. */
    tokenIp: new RateLimiter(20, 10 * MINUTE, now),
    /** Invite mails one person sends (site and table invites). */
    inviteUser: new RateLimiter(30, 60 * MINUTE, now),
  };
}
export type Limits = ReturnType<typeof createLimits>;
