import { z } from "zod";
import { TIMING } from "./timing.ts";

/** All settings of the server. They come from the environment. */
export interface Config {
  host: string;
  port: number;
  /**
   * The address people type in the browser, such as
   * https://cards.example.com. Links in emails start with it, and a
   * browser request from any other origin is refused.
   */
  publicUrl: string;
  /**
   * Is `publicUrl` an https address? That is the sign of a real site.
   * It is read once, from the parsed address, so `HTTPS://` in capital
   * letters counts too. Everything that asks "is this a real site?"
   * reads it here: the `Secure` flag of the login cookie, the rule that
   * a real site needs a mailer, and the guards of the test settings.
   */
  https: boolean;
  /**
   * Whose `X-Forwarded-*` headers to believe. `false` for none, `true` for
   * all, a number for that many proxies in front, or a list of addresses.
   * Behind nginx on the same machine, use `1`.
   */
  trustProxy: boolean | number | string;
  /** `sqlite:<file>` or `postgres://user:password@host:port/database`. */
  databaseUrl: string;
  logLevel: string;
  mail: {
    /** The sender, such as `Charbarg <cards@example.com>`. */
    from: string;
    resendApiKey: string | null;
    /** `smtp://user:password@host:587` or `smtps://...`. */
    smtpUrl: string | null;
    /**
     * With no Resend key and no SMTP address, no mail is sent. That is
     * meant for development. On an https site the server then refuses to
     * start, unless this says that it is wanted.
     */
    dev: boolean;
    /** Without real mail: also write each mail to a file in this folder. */
    devDir: string | null;
  };
  /** How long a login lasts. */
  sessionDays: number;
  /** How long a sign-up link works. */
  inviteDays: number;
  /** How long a password reset link works. */
  resetMinutes: number;
  /** How long a guest link to a table works. */
  tableInviteHours: number;
  /**
   * How long a seat waits for a player who has no open connection. After
   * that the player has left for good.
   */
  seatGraceSeconds: number;
  /**
   * How often the server asks every WebSocket if the other end is still
   * there. A socket that does not answer until the next time is closed.
   */
  heartbeatSeconds: number;
  /**
   * How many WebSockets the server has open at most, for all people
   * together. One more is refused.
   */
  maxSockets: number;
  /** How long a bot waits before it plays. */
  botDelayMs: number;
  /** At a table of hands: the wait from one hand to the next. */
  nextHandSeconds: number;
  /**
   * How long seats have that must act at the same time, at a table with
   * no turn timer.
   */
  actTogetherSeconds: number;
  /**
   * How long a person has for one turn at a table with no turn timer,
   * while other people wait.
   */
  idleTurnSeconds: number;
  /**
   * `false` lifts the limits on tries of logins, links and mails. It is
   * for a test server only: browser tests use more tries than a person.
   * It is refused together with an https `publicUrl`, and when
   * `NODE_ENV` is `production`.
   */
  rateLimits: boolean;
  /**
   * For a test server only: with it, the cards of every game come from
   * this value, so that a test in a browser gets the same cards every
   * time. `null` on every real site: each game gets a fresh secret seed.
   * It is refused together with an https `publicUrl`, and when
   * `NODE_ENV` is `production`.
   */
  testDealSeed: string | null;
  /**
   * The folder with the built web app, or `null`. With it, the server
   * also sends the pages of the site. See `http/web-routes.ts`.
   */
  webDir: string | null;
  /** Voice at the tables. `null`: this site runs without voice. */
  voice: VoiceConfig | null;
}

/** How the server and the browsers reach the voice service (LiveKit). */
export interface VoiceConfig {
  /** Where the server reaches it, such as `http://voice:7880`. */
  apiUrl: string;
  /** Where a browser reaches it: `wss://cards.example.com`. */
  url: string;
  /** The name of the key that the server and the service share. */
  key: string;
  /** The secret of that key. It signs everything between the two. */
  secret: string;
}

const number = (fallback: number, min: number) =>
  z.coerce.number().int().min(min).default(fallback);

/** A length of time in seconds. It may be a part of a second. */
const seconds = (fallback: number) =>
  z.coerce.number().min(0.05).default(fallback);

const Env = z.object({
  HOST: z.string().default("127.0.0.1"),
  PORT: number(3000, 0),
  PUBLIC_URL: z.url().default("http://localhost:3000"),
  TRUST_PROXY: z.string().default("false"),
  DATABASE_URL: z.string().default("sqlite:data/charbarg.db"),
  LOG_LEVEL: z.string().default("info"),
  MAIL_FROM: z.string().default("Charbarg <charbarg@localhost>"),
  RESEND_API_KEY: z.string().optional(),
  SMTP_URL: z.string().optional(),
  MAIL_DEV: z.enum(["true", "false"]).default("false"),
  MAIL_DEV_DIR: z.string().optional(),
  SESSION_DAYS: number(30, 1),
  INVITE_DAYS: number(7, 1),
  RESET_MINUTES: number(60, 1),
  TABLE_INVITE_HOURS: number(24, 1),
  SEAT_GRACE_SECONDS: seconds(120),
  HEARTBEAT_SECONDS: seconds(30),
  MAX_SOCKETS: number(1000, 1),
  BOT_DELAY_MS: number(900, 0),
  NEXT_HAND_SECONDS: seconds(TIMING.nextHandSeconds),
  ACT_TOGETHER_SECONDS: seconds(TIMING.actTogetherSeconds),
  IDLE_TURN_SECONDS: seconds(TIMING.idleTurnSeconds),
  RATE_LIMITS: z.enum(["on", "off"]).default("on"),
  TEST_DEAL_SEED: z.string().min(1).max(200).optional(),
  NODE_ENV: z.string().optional(),
  WEB_DIR: z.string().optional(),
  VOICE_API_URL: z.url({ protocol: /^https?$/ }).optional(),
  VOICE_URL: z.url({ protocol: /^wss?$/ }).optional(),
  VOICE_KEY: z.string().min(1).default("charbarg"),
  VOICE_SECRET: z.string().optional(),
});

/** The voice service wants a secret of at least this many characters. */
const VOICE_SECRET_MIN_LENGTH = 32;

function voiceConfig(e: z.infer<typeof Env>): VoiceConfig | null {
  // The address of the voice service is the switch. Without it the
  // site runs without voice, whatever else is set.
  if (e.VOICE_API_URL === undefined) return null;
  if ((e.VOICE_SECRET ?? "").length < VOICE_SECRET_MIN_LENGTH) {
    throw new Error(
      "Bad settings:\nVoice is on (VOICE_API_URL is set), so VOICE_SECRET " +
        `must be set, with at least ${VOICE_SECRET_MIN_LENGTH} characters. ` +
        "Make one with: openssl rand -hex 32",
    );
  }
  return {
    apiUrl: e.VOICE_API_URL.replace(/\/+$/, ""),
    // The default is the address of the site: nginx passes the voice
    // connection on to the voice service.
    url: (e.VOICE_URL ?? e.PUBLIC_URL.replace(/^http/, "ws")).replace(
      /\/+$/,
      "",
    ),
    key: e.VOICE_KEY,
    secret: e.VOICE_SECRET!,
  };
}

function parseTrustProxy(value: string): boolean | number | string {
  if (value === "true") return true;
  if (value === "false" || value === "") return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

/** Read the settings. Throws with a clear message if one is wrong. */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): Config {
  // An empty value means "not set".
  const set = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== ""),
  );
  const parsed = Env.safeParse(set);
  if (!parsed.success) {
    throw new Error(`Bad settings:\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;
  // The scheme as the address parser reads it, not as it was typed:
  // `HTTPS://cards.example.com` is an https site too.
  const https = new URL(e.PUBLIC_URL).protocol === "https:";
  // The image of the site sets NODE_ENV to production.
  const production = e.NODE_ENV?.trim().toLowerCase() === "production";
  // A real site must never run with a test setting by accident: with
  // cards that anyone can work out, or with no limits on tries.
  const testSettings = [
    ...(e.TEST_DEAL_SEED === undefined ? [] : ["TEST_DEAL_SEED"]),
    ...(e.RATE_LIMITS === "off" ? ["RATE_LIMITS=off"] : []),
  ];
  for (const setting of testSettings) {
    const why = https
      ? `an https PUBLIC_URL (${e.PUBLIC_URL})`
      : production
        ? "NODE_ENV=production"
        : null;
    if (why === null) continue;
    throw new Error(
      `Bad settings:\n${setting} is for a test server only. ` +
        `It cannot be used with ${why}.`,
    );
  }
  return {
    host: e.HOST,
    port: e.PORT,
    publicUrl: e.PUBLIC_URL.replace(/\/+$/, ""),
    https,
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    databaseUrl: e.DATABASE_URL,
    logLevel: e.LOG_LEVEL,
    mail: {
      from: e.MAIL_FROM,
      resendApiKey: e.RESEND_API_KEY ?? null,
      smtpUrl: e.SMTP_URL ?? null,
      dev: e.MAIL_DEV === "true",
      devDir: e.MAIL_DEV_DIR ?? null,
    },
    sessionDays: e.SESSION_DAYS,
    inviteDays: e.INVITE_DAYS,
    resetMinutes: e.RESET_MINUTES,
    tableInviteHours: e.TABLE_INVITE_HOURS,
    seatGraceSeconds: e.SEAT_GRACE_SECONDS,
    heartbeatSeconds: e.HEARTBEAT_SECONDS,
    maxSockets: e.MAX_SOCKETS,
    botDelayMs: e.BOT_DELAY_MS,
    nextHandSeconds: e.NEXT_HAND_SECONDS,
    actTogetherSeconds: e.ACT_TOGETHER_SECONDS,
    idleTurnSeconds: e.IDLE_TURN_SECONDS,
    rateLimits: e.RATE_LIMITS === "on",
    testDealSeed: e.TEST_DEAL_SEED ?? null,
    webDir: e.WEB_DIR ?? null,
    voice: voiceConfig(e),
  };
}
