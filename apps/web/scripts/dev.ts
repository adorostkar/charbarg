/**
 * Runs the server and the web app together, for development.
 * Start it from the root of the repo with `npm run dev`.
 *
 * - PORT: the port of the server. The default is 3000.
 * - WEB_PORT: the port of the pages. The default is 5173.
 *
 * The server takes the address of the pages as its PUBLIC_URL, so links
 * in mails lead to the pages, and requests from the pages pass the origin
 * check. With no mailer set, mails are kept as files in MAIL_DEV_DIR.
 */
import { spawn, type ChildProcess } from "node:child_process";

const serverPort = process.env.PORT ?? "3000";
const webPort = process.env.WEB_PORT ?? "5173";

const env = {
  ...process.env,
  PORT: serverPort,
  PUBLIC_URL: process.env.PUBLIC_URL ?? `http://localhost:${webPort}`,
  // Relative to apps/server. Git ignores the data folder.
  MAIL_DEV_DIR: process.env.MAIL_DEV_DIR ?? "data/mail",
  API_TARGET: `http://127.0.0.1:${serverPort}`,
};

const children: ChildProcess[] = [];
let stopping = false;

function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}

function run(args: string[]): void {
  const child = spawn("npm", args, { stdio: "inherit", env });
  // When one of the two ends, the other ends too.
  child.on("exit", (code) => stop(code ?? 0));
  children.push(child);
}

run(["run", "dev", "-w", "@charbarg/server"]);
run([
  "run",
  "dev",
  "-w",
  "@charbarg/web",
  "--",
  "--port",
  webPort,
  "--strictPort",
]);

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
