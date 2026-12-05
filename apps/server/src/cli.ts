import { parseArgs } from "node:util";
import { DisplayName, Email, Locale, NewPassword } from "@charbarg/protocol";
import { z } from "zod";
import { createAdmin } from "./accounts/users.ts";
import { loadConfig } from "./config.ts";
import type { Context } from "./context.ts";
import { copyDatabase } from "./db/copy.ts";
import { openDatabase } from "./db/database.ts";
import { migrate } from "./db/migrations.ts";
import { DevMailer } from "./mail/mailer.ts";
import { createLimits } from "./util/rate-limit.ts";

const HELP = `Charbarg server commands

  create-admin --email <email> --name <name> [--locale en|fa]
      Make the admin account. The site has one admin: the first account.
      The password is asked for. To pass it without a question, set
      ADMIN_PASSWORD or pipe it in.

  migrate
      Bring the database up to date. The server also does this at start.

  copy-db --from <DATABASE_URL> --to <DATABASE_URL>
      Copy all data to another, empty database. Use it to move from
      SQLite to PostgreSQL. Stop the server first.
`;

export interface CliIo {
  env: Record<string, string | undefined>;
  out(line: string): void;
  /** Ask for a password without showing it. */
  askPassword(question: string): Promise<string>;
}

/** Run one command. Returns the exit code. */
export async function runCli(args: string[], io: CliIo): Promise<number> {
  const [command, ...rest] = args;
  if (command === undefined || command === "help" || command === "--help") {
    io.out(HELP);
    return command === undefined ? 1 : 0;
  }
  if (command === "copy-db") {
    const { values } = parseArgs({
      args: rest,
      options: { from: { type: "string" }, to: { type: "string" } },
    });
    if (!values.from || !values.to) {
      io.out("copy-db needs --from and --to.");
      return 1;
    }
    try {
      const counts = await copyDatabase(values.from, values.to);
      for (const [table, rows] of Object.entries(counts)) {
        io.out(`${table}: ${rows} rows`);
      }
      io.out("Done. Now set DATABASE_URL to the new database.");
      return 0;
    } catch (error) {
      io.out(`Nothing was copied. ${(error as Error).message}`);
      return 1;
    }
  }
  if (command !== "create-admin" && command !== "migrate") {
    io.out(`Unknown command: ${command}\n\n${HELP}`);
    return 1;
  }

  const config = loadConfig(io.env);
  const db = openDatabase(config.databaseUrl);
  try {
    await migrate(db);
    if (command === "migrate") {
      io.out("The database is up to date.");
      return 0;
    }

    const { values } = parseArgs({
      args: rest,
      options: {
        email: { type: "string" },
        name: { type: "string" },
        locale: { type: "string", default: "en" },
      },
    });
    const password =
      io.env.ADMIN_PASSWORD ?? (await io.askPassword("Password: "));
    const input = z
      .object({
        email: Email,
        name: DisplayName,
        locale: Locale,
        password: NewPassword,
      })
      .safeParse({ ...values, password });
    if (!input.success) {
      io.out(`Cannot make the admin:\n${z.prettifyError(input.error)}`);
      return 1;
    }
    const ctx: Context = {
      config,
      db,
      mailer: new DevMailer(),
      now: Date.now,
      log: { info: io.out, warn: io.out, error: io.out },
      limits: createLimits(Date.now),
    };
    try {
      const admin = await createAdmin(ctx, input.data);
      io.out(`Made the admin account ${admin.email}.`);
      return 0;
    } catch (error) {
      io.out((error as Error).message);
      return 1;
    }
  } finally {
    await db.destroy();
  }
}

/** Read a password from the terminal without showing it, or from a pipe. */
async function askPassword(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    let piped = "";
    for await (const chunk of stdin) piped += String(chunk);
    return piped.replace(/\r?\n$/, "");
  }
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  try {
    let password = "";
    for await (const chunk of stdin) {
      for (const key of String(chunk)) {
        if (key === "\r" || key === "\n") return password;
        // Ctrl+C
        if (key === "\u0003") process.exit(130);
        if (key === "\u007f" || key === "\b") password = password.slice(0, -1);
        else password += key;
      }
    }
    return password;
  } finally {
    stdin.setRawMode(false);
    stdin.pause();
    stdout.write("\n");
  }
}

if (import.meta.main) {
  process.exitCode = await runCli(process.argv.slice(2), {
    env: process.env,
    out: (line) => console.log(line),
    askPassword,
  });
}
