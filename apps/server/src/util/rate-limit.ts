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

  /**
   * Count `tries` at once, or none of them. `false` means: these are
   * more than are left, refuse them all. Nothing is counted then.
   */
  allowAll(key: string, tries: number): boolean {
    if (tries <= 0) return true;
    const now = this.#now();
    if (this.#windows.size > 10_000) this.#sweep(now);
    const window = this.#windows.get(key);
    if (window === undefined || window.resetAt <= now) {
      if (tries > this.#max) return false;
      this.#windows.set(key, { count: tries, resetAt: now + this.#windowMs });
      return true;
    }
    if (window.count + tries > this.#max) return false;
    window.count += tries;
    return true;
  }

  /** Start this key from zero again. */
  forget(key: string): void {
    this.#windows.delete(key);
  }

  /** Start every key that begins with this text from zero again. */
  forgetAll(start: string): void {
    for (const key of this.#windows.keys()) {
      if (key.startsWith(start)) this.#windows.delete(key);
    }
  }

  #sweep(now: number): void {
    for (const [key, window] of this.#windows) {
      if (window.resetAt <= now) this.#windows.delete(key);
    }
  }
}

const MINUTE = 60_000;

/** Every limit of the site, in one place. */
/**
 * The limits on tries. With `on` set to `false` nothing is refused: that
 * is for a test server only. See `RATE_LIMITS` in the settings.
 */
export function createLimits(now: () => number, on = true) {
  const limiter = (max: number, windowMs: number) =>
    new RateLimiter(on ? max : Infinity, windowMs, now);
  return {
    /** Login tries from one address. */
    loginIp: limiter(30, 15 * MINUTE),
    /**
     * Login tries for one account from one address: see `loginKey`.
     * This is the lock against guessing a password. It holds for the
     * address that guesses, so a stranger who knows the email of a
     * member cannot lock that member out. A good login starts it from
     * zero.
     */
    loginEmailIp: limiter(10, 15 * MINUTE),
    /**
     * Login tries for one account, from all addresses together. It is
     * far higher than the lock above, and stops a guesser who has many
     * addresses.
     */
    loginEmail: limiter(100, 15 * MINUTE),
    /**
     * Tries of the current password of one account, when a person who
     * is logged in changes their password. A good one starts it from
     * zero.
     */
    passwordCheck: limiter(10, 15 * MINUTE),
    /** Reset mails asked from one address. */
    forgotIp: limiter(10, 60 * MINUTE),
    /** Reset mails for one account. */
    forgotEmail: limiter(3, 60 * MINUTE),
    /** Tries of links from emails (sign-up, reset, guest) from one address. */
    tokenIp: limiter(20, 10 * MINUTE),
    /**
     * Invites one person sends: mails to the site and to a table, and
     * members chosen from the list of a table, also those who are told
     * on the site with no mail.
     */
    inviteUser: limiter(30, 60 * MINUTE),
    /** Asks for an invite from one address. */
    askIp: limiter(10, 60 * MINUTE),
    /** Mails with an ask for an invite that one host gets. */
    askHost: limiter(10, 60 * MINUTE),
  };
}
export type Limits = ReturnType<typeof createLimits>;

/**
 * The key of `loginEmailIp`: an account and an address together. An
 * email holds no space, so `loginKey(email, "")` is the start of every
 * key of that account.
 */
export function loginKey(email: string, ip: string): string {
  return `${email} ${ip}`;
}
