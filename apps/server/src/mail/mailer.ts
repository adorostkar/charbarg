import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import type { Config } from "../config.ts";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** Send one mail. Throws if it could not be handed over. */
  send(mail: Mail): Promise<void>;
}

/**
 * The mailer for development and tests. It sends nothing. Every mail is
 * kept in `outbox`, and written to a file if a folder is given, so a
 * developer can open the links.
 */
export class DevMailer implements Mailer {
  readonly outbox: Mail[] = [];
  readonly #dir: string | null;
  readonly #note: (message: string) => void;

  constructor(
    dir: string | null = null,
    note: (message: string) => void = () => {},
  ) {
    this.#dir = dir;
    this.#note = note;
  }

  async send(mail: Mail): Promise<void> {
    this.outbox.push(mail);
    if (this.#dir === null) {
      this.#note(
        `Mail to ${mail.to} was not sent (development): ${mail.subject}`,
      );
      return;
    }
    await mkdir(this.#dir, { recursive: true });
    const name = `${Date.now()}-${this.outbox.length}-${mail.to.replace(/[^a-z0-9@.+-]/gi, "_")}.txt`;
    const file = join(this.#dir, name);
    await writeFile(
      file,
      `To: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n`,
    );
    this.#note(`Mail to ${mail.to} was not sent (development). See ${file}`);
  }

  /** The newest mail to this address, or `undefined`. */
  last(to: string): Mail | undefined {
    return this.outbox.findLast((mail) => mail.to === to);
  }
}

/** Sends through the HTTP API of Resend (https://resend.com). */
export class ResendMailer implements Mailer {
  readonly #apiKey: string;
  readonly #from: string;
  readonly #fetch: typeof fetch;

  constructor(apiKey: string, from: string, fetchFn: typeof fetch = fetch) {
    this.#apiKey = apiKey;
    this.#from = from;
    this.#fetch = fetchFn;
  }

  async send(mail: Mail): Promise<void> {
    const response = await this.#fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.#apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: this.#from,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`Resend answered ${response.status}: ${detail}`);
    }
  }
}

/** Sends through an SMTP server. */
export class SmtpMailer implements Mailer {
  readonly #transport: Transporter;
  readonly #from: string;

  constructor(url: string, from: string) {
    this.#transport = nodemailer.createTransport({
      url,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    this.#from = from;
  }

  async send(mail: Mail): Promise<void> {
    await this.#transport.sendMail({ from: this.#from, ...mail });
  }
}

/** Tries each mailer in turn until one works. */
export class FallbackMailer implements Mailer {
  readonly #mailers: Mailer[];
  readonly #warn: (message: string) => void;

  constructor(mailers: Mailer[], warn: (message: string) => void = () => {}) {
    this.#mailers = mailers;
    this.#warn = warn;
  }

  async send(mail: Mail): Promise<void> {
    const errors: unknown[] = [];
    for (const mailer of this.#mailers) {
      try {
        await mailer.send(mail);
        return;
      } catch (error) {
        errors.push(error);
        this.#warn(
          `${mailer.constructor.name} could not send: ${String(error)}`,
        );
      }
    }
    throw new AggregateError(errors, "No mailer could send the mail");
  }
}

/**
 * The mailer the settings ask for: Resend first, then SMTP.
 *
 * With neither, no mail can be sent. That is fine on a developer machine
 * and wrong on the real site, where invites and resets would reach
 * nobody. So an https site refuses to start without a mailer, unless
 * `MAIL_DEV=true` says that this is wanted.
 */
export function createMailer(
  config: Pick<Config, "mail" | "publicUrl">,
  log: { info(message: string): void; warn(message: string): void },
): Mailer {
  const { mail } = config;
  const mailers: Mailer[] = [];
  if (mail.resendApiKey) {
    mailers.push(new ResendMailer(mail.resendApiKey, mail.from));
  }
  if (mail.smtpUrl) mailers.push(new SmtpMailer(mail.smtpUrl, mail.from));
  if (mailers.length > 0) {
    return new FallbackMailer(mailers, (message) => log.warn(message));
  }
  if (config.publicUrl.startsWith("https:") && !mail.dev) {
    throw new Error(
      "No mail can be sent: RESEND_API_KEY and SMTP_URL are both not set, " +
        `and PUBLIC_URL (${config.publicUrl}) is a real https site. ` +
        "Set one of them. To run with no real mail on purpose, set MAIL_DEV=true.",
    );
  }
  log.warn(
    "MAIL IS NOT SENT. RESEND_API_KEY and SMTP_URL are both not set, so " +
      "invites and password resets reach nobody. This is only right for " +
      "development. " +
      (mail.devDir
        ? `Each mail is written to a file in ${mail.devDir}.`
        : "Set MAIL_DEV_DIR to get each mail as a file."),
  );
  return new DevMailer(mail.devDir, (message) => log.warn(message));
}
