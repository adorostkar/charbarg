/**
 * Starts the real server for the browser checks: a fresh SQLite database,
 * the admin account made with the server's own command, and mails kept
 * as files. Playwright runs this and stops it after the checks.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  ADMIN,
  API_PORT,
  DATA_DIR,
  MAIL_DIR,
  REPO_ROOT,
  WEB_URL,
} from "./server.ts";

rmSync(DATA_DIR, { recursive: true, force: true });
mkdirSync(DATA_DIR, { recursive: true });

const env = {
  ...process.env,
  DATABASE_URL: `sqlite:${join(DATA_DIR, "charbarg.db")}`,
  MAIL_DEV_DIR: MAIL_DIR,
  PORT: String(API_PORT),
  PUBLIC_URL: WEB_URL,
  LOG_LEVEL: "warn",
  ADMIN_PASSWORD: ADMIN.password,
  // Bots play fast, so the stories of live play do not wait for them.
  BOT_DELAY_MS: "150",
  // One run signs up more people from one address than a site allows in
  // ten minutes. This server is for the checks only.
  RATE_LIMITS: "off",
  // Every game is dealt from this value, the same in every run, so a
  // story can count on its cards. Do not change the value: the stories
  // of every game are written for the cards it gives. A story that needs
  // other cards gets them by the settings of its table, the seats that
  // play, or the number of the game at its table.
  TEST_DEAL_SEED: "charbarg-e2e",
};
const npm = (args: string[]) => [
  "run",
  ...args.slice(0, 1),
  "-w",
  "@charbarg/server",
  ...args.slice(1),
];

const made = spawnSync(
  "npm",
  npm([
    "cli",
    "--",
    "create-admin",
    "--email",
    ADMIN.email,
    "--name",
    ADMIN.name,
  ]),
  { cwd: REPO_ROOT, env, stdio: "inherit" },
);
if (made.status !== 0) process.exit(made.status ?? 1);

const server = spawn("npm", npm(["start"]), {
  cwd: REPO_ROOT,
  env,
  stdio: "inherit",
});
server.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGTERM", () => server.kill());
process.on("SIGINT", () => server.kill());
