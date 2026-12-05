import type { Endpoint, ErrorCode } from "@charbarg/protocol";
import { API, fillPath, type Me } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import { createAdmin } from "../../src/accounts/users.ts";
import { type Config, loadConfig } from "../../src/config.ts";
import type { Context } from "../../src/context.ts";
import { openDatabase } from "../../src/db/database.ts";
import { migrate } from "../../src/db/migrations.ts";
import type { Db, UserRow } from "../../src/db/schema.ts";
import { DevMailer, type Mail } from "../../src/mail/mailer.ts";
import { createServer } from "../../src/server.ts";
import type { Lobby } from "../../src/tables/lobby.ts";
import type { GameRegistry } from "../../src/tables/registry.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

export const ADMIN = {
  email: "admin@example.com",
  name: "Ali",
  password: "admin password",
  locale: "en",
} as const;

/** The secret at the end of the link in a mail. */
export function linkToken(mail: Mail | undefined): string {
  const token = mail?.text.match(/https?:\/\/\S+\/([\w-]+)/)?.[1];
  if (!token) throw new Error("There is no mail with a link");
  return token;
}

type Body<E extends Endpoint> = E["request"] extends z.ZodType
  ? z.input<E["request"]>
  : undefined;

/** One browser: it keeps the login cookie between calls. */
export class Client {
  readonly #app: FastifyInstance;
  /** The address the calls seem to come from. */
  ip: string;
  /** The `name=value` of the login cookie, or `null`. */
  cookie: string | null = null;

  constructor(app: FastifyInstance, ip = "10.0.0.1") {
    this.#app = app;
    this.ip = ip;
  }

  async #send(
    endpoint: Endpoint,
    body: unknown,
    params: Record<string, string>,
    headers: Record<string, string>,
  ) {
    const response = await this.#app.inject({
      method: endpoint.method,
      url: fillPath(endpoint.path, params),
      remoteAddress: this.ip,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      ...(body === undefined ? {} : { payload: body as object }),
    });
    for (const cookie of response.cookies) {
      this.cookie =
        cookie.value === "" ? null : `${cookie.name}=${cookie.value}`;
    }
    return response;
  }

  /** Make a call that must work. Returns the reply. */
  async ok<E extends Endpoint>(
    endpoint: E,
    body?: Body<E>,
    params: Record<string, string> = {},
  ): Promise<z.output<E["response"]>> {
    const response = await this.#send(endpoint, body, params, {});
    if (response.statusCode !== 200) {
      throw new Error(
        `${endpoint.method} ${endpoint.path} gave ${response.statusCode}: ${response.body}`,
      );
    }
    return endpoint.response.parse(response.json()) as z.output<E["response"]>;
  }

  /** Make a call that must be refused. Returns the status and the code. */
  async fail<E extends Endpoint>(
    endpoint: E,
    body?: unknown,
    params: Record<string, string> = {},
    headers: Record<string, string> = {},
  ): Promise<{ status: number; code: ErrorCode }> {
    const response = await this.#send(endpoint, body, params, headers);
    if (response.statusCode < 400) {
      throw new Error(
        `${endpoint.method} ${endpoint.path} was not refused: ${response.body}`,
      );
    }
    return { status: response.statusCode, code: response.json().error.code };
  }

  /** The raw reply, for tests about headers. */
  raw(
    endpoint: Endpoint,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return this.#send(endpoint, body, {}, headers);
  }
}

export interface TestServer {
  app: FastifyInstance;
  ctx: Context;
  lobby: Lobby;
  db: Db;
  config: Config;
  mailer: DevMailer;
  /** Wait for the work the server does after a reply, such as a mail. */
  idle(): Promise<void>;
  /** `http://127.0.0.1:<port>` if the server listens, else `null`. */
  address: string | null;
  /** Move the clock of the server forward. */
  advance(ms: number): void;
  /** A new browser with no login. */
  client(ip?: string): Client;
  /** Make the admin account. */
  makeAdmin(): Promise<UserRow>;
  /** A browser that is logged in as the admin. Makes the admin if needed. */
  admin(): Promise<Client>;
  /** Invite a new member as the admin, sign them up, and log them in. */
  member(name: string): Promise<{ browser: Client; user: Me }>;
  /** Stop the server. The database stays, for a restart. */
  stop(): Promise<void>;
  /** Stop the server and remove the database. */
  close(): Promise<void>;
}

/**
 * A server for one test, with its own empty database, a mailer that sends
 * nothing and a clock the test can move. Pass the `database` of a stopped
 * server to start a new one on the same data.
 */
export async function startTestServer(
  options: {
    database?: TestDatabase;
    env?: Record<string, string>;
    /** The games to host. The default is the games of the site. */
    games?: GameRegistry;
    /** Listen on a real port, for tests with real WebSockets. */
    listen?: boolean;
  } = {},
): Promise<TestServer & { database: TestDatabase }> {
  const database = options.database ?? (await createTestDatabase());
  const config = loadConfig({
    DATABASE_URL: database.url,
    PUBLIC_URL: "https://cards.example.com",
    LOG_LEVEL: "silent",
    ...options.env,
  });
  const db = openDatabase(config.databaseUrl);
  await migrate(db);
  const mailer = new DevMailer();
  let offset = 0;
  const { app, ctx, lobby } = await createServer({
    config,
    db,
    mailer,
    now: () => Date.now() + offset,
    ...(options.games ? { games: options.games } : {}),
  });
  await app.ready();
  // With no port to listen on, tests call the app without a network.
  const address = options.listen
    ? await app.listen({ port: 0, host: "127.0.0.1" })
    : null;
  const stop = async () => {
    await app.close();
    await db.destroy();
  };
  const admin = async () => {
    const exists = await db
      .selectFrom("users")
      .select("id")
      .where("role", "=", "admin")
      .executeTakeFirst();
    if (!exists) await createAdmin(ctx, ADMIN);
    const browser = new Client(app);
    await browser.ok(API.login, {
      email: ADMIN.email,
      password: ADMIN.password,
    });
    return browser;
  };
  const member = async (name: string) => {
    const email = `${name.toLowerCase()}@example.com`;
    await (await admin()).ok(API.createInvite, { email });
    const browser = new Client(app);
    const { user } = await browser.ok(API.signUp, {
      token: linkToken(mailer.last(email)),
      name,
      password: `${name} password`,
      locale: "en",
    });
    return { browser, user };
  };
  return {
    admin,
    member,
    app,
    ctx,
    lobby,
    db,
    config,
    mailer,
    database,
    address,
    idle: () => ctx.idle(),
    advance: (ms) => {
      offset += ms;
    },
    client: (ip) => new Client(app, ip),
    makeAdmin: () => createAdmin(ctx, ADMIN),
    stop,
    close: async () => {
      await stop();
      await database.drop();
    },
  };
}
