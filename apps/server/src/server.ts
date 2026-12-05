import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance } from "fastify";
import { sweepInvites } from "./accounts/sent-invites.ts";
import { findSession, SESSION_COOKIE } from "./accounts/sessions.ts";
import type { Config } from "./config.ts";
import { type Context, createContext } from "./context.ts";
import type { Db } from "./db/schema.ts";
import { ApiFailure } from "./errors.ts";
import {
  authRoutes,
  clearSessionCookie,
  setSessionCookie,
} from "./http/auth-routes.ts";
import { inviteRoutes } from "./http/invite-routes.ts";
import { recordRoutes } from "./http/record-routes.ts";
import { siteRoutes } from "./http/site-routes.ts";
import { socketRoutes } from "./http/socket-routes.ts";
import { tableRoutes } from "./http/table-routes.ts";
import { voiceRoutes } from "./http/voice-routes.ts";
import { webRoutes } from "./http/web-routes.ts";
import { createMailer, type Mailer } from "./mail/mailer.ts";
import { findGoodbye } from "./tables/asks.ts";
import { Records } from "./records/record.ts";
import { Lobby } from "./tables/lobby.ts";
import { defaultGames, type GameRegistry } from "./tables/registry.ts";
import { Voice } from "./voice/voice.ts";

export interface ServerOptions {
  config: Config;
  /** An open database that is up to date. */
  db: Db;
  /** The default is the mailer the settings ask for. */
  mailer?: Mailer;
  /** The default is the real clock. */
  now?: () => number;
  /** The games to host. The default is the games of the site. */
  games?: GameRegistry;
}

export interface Server {
  app: FastifyInstance;
  ctx: Context;
  lobby: Lobby;
}

/** Build the server. It does not listen yet: call `app.listen`. */
export async function createServer(options: ServerOptions): Promise<Server> {
  const { config, db } = options;
  const now = options.now ?? Date.now;
  const app = Fastify({
    logger: config.logLevel === "silent" ? false : { level: config.logLevel },
    trustProxy:
      typeof config.trustProxy === "number"
        ? // Believe this many proxies, counted from the server outwards.
          (_address: string, hop: number) => hop < (config.trustProxy as number)
        : config.trustProxy,
    bodyLimit: 64 * 1024,
  });
  const log = {
    info: (message: string) => app.log.info(message),
    warn: (message: string) => app.log.warn(message),
    error: (message: string) => app.log.error(message),
  };
  const ctx: Context = createContext({
    config,
    db,
    mailer: options.mailer ?? createMailer(config, log),
    now,
    log,
  });
  app.addHook("onClose", () => ctx.idle());

  await app.register(cookie);
  // A message of a table socket is small. Refuse anything large.
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  app.decorateRequest("user", null);
  app.decorateRequest("sessionToken", null);

  const publicOrigin = new URL(config.publicUrl).origin;
  app.addHook("onRequest", async (request, reply) => {
    // A browser names the page a request comes from. Pages of other sites
    // get nothing, so they cannot act for a logged-in person. This also
    // covers WebSockets.
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== publicOrigin) {
      throw new ApiFailure("forbidden", "This request comes from another site");
    }
    // A browser may say "JSON" for a request with no body. Take it as none.
    if (request.headers["content-length"] === "0") {
      delete request.headers["content-type"];
    }
    reply.header("cache-control", "no-store");

    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const session = await findSession(ctx, token);
    if (!session) {
      // The ended login of a guest whose table closed stays in the
      // browser for a day: it is how that guest can still ask the host
      // for an invite. It is no login.
      if (!(await findGoodbye(ctx, token))) clearSessionCookie(reply);
      return;
    }
    request.user = session.user;
    request.sessionToken = token;
    if (session.renewed) setSessionCookie(ctx, reply, token);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiFailure) {
      return reply
        .status(error.status)
        .send({ error: { code: error.code, message: error.message } });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      // The request itself is broken: not JSON, too large and so on.
      return reply.status(status).send({
        error: { code: "bad_request", message: (error as Error).message },
      });
    }
    request.log.error(error);
    return reply.status(500).send({
      error: { code: "internal", message: "Something broke on the server" },
    });
  });
  app.setNotFoundHandler((_request, reply) =>
    reply
      .status(404)
      .send({ error: { code: "not_found", message: "No such address" } }),
  );

  const games = options.games ?? defaultGames();
  const lobby = new Lobby(ctx, games);
  authRoutes(app, ctx, lobby);
  const voice = new Voice(ctx, lobby);
  app.addHook("onClose", async () => voice.stop());
  // The tables that were open when the server stopped are open again.
  await lobby.load();
  await voice.start();
  // No clock of a table may run on after the server has stopped.
  app.addHook("onClose", async () => lobby.shutdown());

  siteRoutes(app, ctx, games);
  tableRoutes(app, ctx, lobby);
  inviteRoutes(app, ctx, lobby);
  socketRoutes(app, ctx, lobby);
  voiceRoutes(app, ctx, lobby, voice);
  recordRoutes(app, ctx, new Records(ctx));
  webRoutes(app, config.webDir);

  // Invites that ended long ago are deleted: now, and once a day while
  // the server runs. So no job outside the server is needed for it.
  await sweepInvites(ctx);
  const sweep = setInterval(() => void sweepInvites(ctx), 24 * 60 * 60 * 1000);
  // A clock must not keep the server from stopping.
  sweep.unref();
  app.addHook("onClose", async () => clearInterval(sweep));

  return { app, ctx, lobby };
}
