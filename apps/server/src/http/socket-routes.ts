import {
  CLOSE_CODES,
  type LobbyServerMessage,
  SOCKETS,
  TableClientMessage,
  type TableServerMessage,
} from "@charbarg/protocol";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { sessionLives } from "../accounts/sessions.ts";
import type { Context } from "../context.ts";
import { ApiFailure } from "../errors.ts";
import type { Connection } from "../tables/connection.ts";
import type { Lobby } from "../tables/lobby.ts";
import { RateLimiter } from "../util/rate-limit.ts";

/** How many messages one socket may send in ten seconds. */
const MESSAGES_PER_TEN_SECONDS = 40;

function sender<Message = TableServerMessage>(socket: WebSocket) {
  return (message: Message) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };
}

export function socketRoutes(
  app: FastifyInstance,
  ctx: Context,
  lobby: Lobby,
): void {
  // A browser can vanish without a word: a closed laptop, a lost network.
  // The server asks every socket now and then if the other end is there.
  // A socket that has not answered by the next time is closed, so that
  // its person does not count as present.
  const alive = new Map<WebSocket, boolean>();
  const heartbeat = setInterval(() => {
    for (const [socket, answered] of alive) {
      if (!answered) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
  }, ctx.config.heartbeatSeconds * 1000);
  heartbeat.unref();
  app.addHook("onClose", async () => clearInterval(heartbeat));
  /** Keep an eye on a socket from now until it closes. */
  const watchOver = (socket: WebSocket) => {
    alive.set(socket, true);
    socket.on("pong", () => alive.set(socket, true));
    socket.on("close", () => alive.delete(socket));
  };

  /**
   * A socket lives as long as the login it came in with. Whoever ends
   * the login closes the socket through `ctx.sockets`.
   */
  const tieToLogin = (socket: WebSocket, request: FastifyRequest) => {
    const token = request.sessionToken;
    const end = () => socket.close(CLOSE_CODES.unauthorized);
    if (!request.user || !token) return end();
    socket.on("close", ctx.sockets.add(token, request.user, end));
    // The login was read a moment ago. It may have ended since, before
    // this socket was on the list. Look once more, now that it is.
    sessionLives(ctx, token).then(
      (lives) => {
        if (!lives) end();
      },
      (error: unknown) => {
        request.log.error(error);
        end();
      },
    );
  };

  /**
   * The socket of the lobby. The server sends the list of tables when it
   * opens and after every change. The client sends nothing.
   */
  app.get(SOCKETS.lobby, { websocket: true }, (socket, request) => {
    const user = request.user;
    if (!user) {
      socket.close(CLOSE_CODES.unauthorized);
      return;
    }
    watchOver(socket);
    tieToLogin(socket, request);
    const connection = { user, send: sender<LobbyServerMessage>(socket) };
    // This socket is for listening. A client that talks on it is wrong.
    socket.on("message", () => socket.close(CLOSE_CODES.rateLimited));
    socket.on("close", () => lobby.unwatch(connection));
    socket.on("error", () => socket.close());
    lobby.watch(connection);
  });

  /**
   * The socket of one table. A person who sits at the table plays through
   * it. A person who does not sit there watches. The login cookie says
   * who it is: the same check as for every other call runs first.
   */
  app.get(SOCKETS.table, { websocket: true }, (socket, request) => {
    const user = request.user;
    if (!user) {
      socket.close(CLOSE_CODES.unauthorized);
      return;
    }
    const { tableId } = request.params as { tableId: string };
    // A guest may open the table of the invite and no other.
    if (user.role === "guest" && user.guest_table_id !== tableId) {
      socket.close(CLOSE_CODES.forbidden);
      return;
    }
    let table;
    try {
      table = lobby.find(user, tableId);
    } catch {
      // A table this person may not see looks like no table at all.
      socket.close(CLOSE_CODES.notFound);
      return;
    }

    watchOver(socket);
    tieToLogin(socket, request);
    const send = sender(socket);
    const connection: Connection = {
      user,
      send,
      close: (code) => socket.close(code),
    };
    // On the clock of the server, like every other limit.
    const limiter = new RateLimiter(MESSAGES_PER_TEN_SECONDS, 10_000, ctx.now);

    // Listen first, then do the work. A handler that is added later can
    // miss a message that came in the meantime.
    socket.on("message", (data) => {
      if (!limiter.allow("")) {
        socket.close(CLOSE_CODES.rateLimited);
        return;
      }
      let parsed;
      try {
        parsed = TableClientMessage.safeParse(JSON.parse(String(data)));
      } catch {
        parsed = { success: false as const };
      }
      if (!parsed.success) {
        send({
          type: "error",
          code: "bad_request",
          message: "This is not a message of the table socket",
          replyTo: null,
        });
        return;
      }
      const message = parsed.data;
      const work =
        message.type === "action"
          ? table.act(user.id, message.gameId, message.seq, message.action)
          : message.type === "chat"
            ? table.chat(connection, message.text)
            : table.reaction(connection, message.reaction);
      work.catch((error: unknown) => {
        if (!(error instanceof ApiFailure)) request.log.error(error);
        send({
          type: "error",
          code: error instanceof ApiFailure ? error.code : "internal",
          message:
            error instanceof ApiFailure
              ? error.message
              : "Something broke on the server",
          // Only an action has an id to answer to.
          replyTo: message.type === "action" ? message.id : null,
        });
      });
    });
    socket.on("close", () => void table.disconnect(connection));
    socket.on("error", () => socket.close());

    void table.connect(connection);
  });
}
