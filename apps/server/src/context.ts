import { LoginSockets } from "./accounts/login-sockets.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db/schema.ts";
import type { Mailer } from "./mail/mailer.ts";
import { createLimits, type Limits } from "./util/rate-limit.ts";

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** What every part of the server needs to do its work. */
export interface Context {
  config: Config;
  db: Db;
  mailer: Mailer;
  /** The clock. Tests can move it. */
  now: () => number;
  log: Logger;
  limits: Limits;
  /** The open sockets. Whoever ends a login closes its sockets here. */
  sockets: LoginSockets;
  /**
   * Do some work after the reply is sent. The caller does not wait for
   * it, so the reply takes the same time whatever the work turns out to
   * be. A failure is written to the log.
   */
  later(name: string, work: () => Promise<void>): void;
  /** Resolves when all work given to `later` is done. */
  idle(): Promise<void>;
}

export function createContext(
  parts: Pick<Context, "config" | "db" | "mailer" | "now" | "log">,
): Context {
  const pending = new Set<Promise<void>>();
  if (!parts.config.rateLimits) {
    parts.log.warn(
      "RATE LIMITS ARE OFF (RATE_LIMITS=off). Logins, links from emails " +
        "and mails can be tried without end. This is only right for a " +
        "test server.",
    );
  }
  if (parts.config.testDealSeed !== null) {
    parts.log.warn(
      "THE CARDS ARE NOT SECRET (TEST_DEAL_SEED is set). Every game is " +
        "dealt from that value, the same every time, and anyone who " +
        "knows it knows all the cards. This is only right for a test " +
        "server.",
    );
  }
  return {
    ...parts,
    limits: createLimits(parts.now, parts.config.rateLimits),
    sockets: new LoginSockets(),
    later(name, work) {
      const run = work()
        .catch((error: unknown) => {
          parts.log.error(`${name} failed: ${String(error)}`);
        })
        .finally(() => pending.delete(run));
      pending.add(run);
    },
    async idle() {
      while (pending.size > 0) await Promise.all(pending);
    },
  };
}
