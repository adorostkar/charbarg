import { parseArgs } from "node:util";
import {
  DisplayName,
  Email,
  GameId,
  GameOptions,
  Locale,
  NewPassword,
} from "@charbarg/protocol";
import { z } from "zod";
import { createAdmin } from "./accounts/users.ts";
import { loadConfig } from "./config.ts";
import { createContext } from "./context.ts";
import { copyDatabase } from "./db/copy.ts";
import { openDatabase } from "./db/database.ts";
import { migrate } from "./db/migrations.ts";
import { DevMailer } from "./mail/mailer.ts";
import { defaultGames, tableSeats } from "./tables/registry.ts";
import { showTestDeal } from "./tables/test-deals.ts";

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

  show-deal --seed <TEST_DEAL_SEED> --game <game> [--variant <variant>]
            [--seats <n>] [--players 0,1,...] [--game-number <n>]
            [--options <json>] [--stake <amount>]
      For tests only. Print what a game starts with on a test server
      that has this TEST_DEAL_SEED: the state of the engine, with all
      hidden cards. Use it to find a seed with the cards a test needs.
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
  if (command === "show-deal") {
    const { values } = parseArgs({
      args: rest,
      options: {
        seed: { type: "string" },
        game: { type: "string" },
        variant: { type: "string" },
        seats: { type: "string" },
        players: { type: "string" },
        "game-number": { type: "string", default: "1" },
        options: { type: "string", default: "{}" },
        stake: { type: "string", default: "0" },
      },
    });
    try {
      const parsed = GameId.safeParse(values.game);
      if (!parsed.success) {
        throw new Error(`--game must be one of: ${GameId.options.join(", ")}.`);
      }
      const game = parsed.data;
      const variant = values.variant ?? null;
      const games = defaultGames();
      const entry = games.get(game);
      if (!values.seed) throw new Error("show-deal needs --seed.");
      if (!entry) throw new Error(`This server does not host ${game}`);
      const seats =
        values.seats === undefined
          ? tableSeats(entry, variant).max
          : Number(values.seats);
      const deal = showTestDeal(games, {
        setting: values.seed,
        game,
        variant,
        options: GameOptions.parse(JSON.parse(values.options)),
        stake: Number(values.stake),
        seats,
        players:
          values.players === undefined
            ? Array.from({ length: seats }, (_, seat) => seat)
            : values.players.split(",").map(Number),
        gameNumber: Number(values["game-number"]),
      });
      io.out(readable(deal));
      return 0;
    } catch (error) {
      io.out(`Cannot show this deal. ${(error as Error).message}`);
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
    const ctx = createContext({
      config,
      db,
      mailer: new DevMailer(),
      now: Date.now,
      log: { info: io.out, warn: io.out, error: io.out },
    });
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

/** JSON with one line for each list of cards or numbers. */
function readable(value: unknown, indent = ""): string {
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== "object" || item === null)) {
      return JSON.stringify(value).replaceAll(",", ", ");
    }
    const items = value.map((item) => inner + readable(item, inner));
    return `[\n${items.join(",\n")}\n${indent}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).map(
      ([key, item]) =>
        `${inner}${JSON.stringify(key)}: ${readable(item, inner)}`,
    );
    return entries.length === 0
      ? "{}"
      : `{\n${entries.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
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
