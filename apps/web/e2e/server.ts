/**
 * What the browser checks know about the real server they run against.
 * `start-server.ts` starts that server with a fresh database.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = resolve(here, "../../..");
/** The database and the mails of one run. Wiped at every start. */
export const DATA_DIR = resolve(here, "../.e2e-data");
export const MAIL_DIR = join(DATA_DIR, "mail");

export const WEB_PORT = Number(process.env.WEB_E2E_PORT ?? 5199);
export const API_PORT = Number(process.env.API_E2E_PORT ?? 3199);
/** The address people use. The server sends its links to this address. */
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://127.0.0.1:${API_PORT}`;

/** The first account. `start-server.ts` makes it with the server's command. */
export const ADMIN = {
  email: "admin@e2e.test",
  name: "Ada",
  password: "admin-password-1",
};

/**
 * The link in the newest mail to an address. With no mailer set, the
 * server keeps each mail as a file. The mail may come a moment after the
 * page says "sent", so this waits for it.
 */
export async function linkFromMail(to: string): Promise<string> {
  const ending = `-${to}.txt`;
  for (let tries = 0; tries < 50; tries++) {
    const files = existsSync(MAIL_DIR)
      ? readdirSync(MAIL_DIR).filter((name) => name.endsWith(ending))
      : [];
    // The names start with the time, so the last one is the newest.
    const newest = files.sort((a, b) => parseInt(a) - parseInt(b)).at(-1);
    if (newest) {
      const text = readFileSync(join(MAIL_DIR, newest), "utf8");
      const link = /https?:\/\/\S+/.exec(text)?.[0];
      if (link) return link;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`no mail with a link for ${to} in ${MAIL_DIR}`);
}

/** How many mails an address got so far. */
export function mailCount(to: string): number {
  if (!existsSync(MAIL_DIR)) return 0;
  return readdirSync(MAIL_DIR).filter((name) => name.endsWith(`-${to}.txt`))
    .length;
}
