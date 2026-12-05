import type { Config } from "./config.ts";
import type { Db } from "./db/schema.ts";
import type { Mailer } from "./mail/mailer.ts";
import type { Limits } from "./util/rate-limit.ts";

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
}
