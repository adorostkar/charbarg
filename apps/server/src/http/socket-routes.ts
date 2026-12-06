import {
  CLOSE_CODES,
  type LobbyServerMessage,
  SOCKETS,
  SOCKETS_PER_PERSON,
  TableClientMessage,
  type TableServerMessage,
} from "@charbarg/protocol";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { sessionLives } from "../accounts/sessions.ts";
import type { PersonMessage } from "../accounts/login-sockets.ts";
import type { Context } from "../context.ts";
import { ApiFailure } from "../errors.ts";
import type { Connection } from "../tables/connection.ts";
import type { Lobby } from "../tables/lobby.ts";
import { RateLimiter } from "../util/rate-limit.ts";

/** How many messages one socket may send in ten seconds. */
const MESSAGES_PER_TEN_SECONDS = 40;

/**
 * How much may wait to be sent to one socket, in bytes. A browser that
 * does not read what it is sent makes the server keep it in memory.
 * Past this much the server cuts the socket. A page that is only slow
 * connects again and gets the newest picture.
 */
export const MAX_WAITING_BYTES = 1024 * 1024;

/**
 * The standard close code for "try again later". It is sent when the
 * server has as many sockets open as it takes: see `MAX_SOCKETS`.
 */
const TRY_AGAIN_LATER = 1013;

/** How long a socket that was closed has to say goodbye, before it is cut. */
const CLOSE_WAIT_MS = 1000;

/** The place of one open socket among the sockets of its person. */
interface Place {
  socket: WebSocket;
  /** Take the socket away from the table or the lobby. */
  leave: () => void;
}

type Sendable = Pick<
  WebSocket,
  "readyState" | "OPEN" | "bufferedAmount" | "send" | "terminate"
>;

export function sender<Message = TableServerMessage>(socket: Sendable) {
  return (message: Message) => {
    if (socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > MAX_WAITING_BYTES) {
      // Not `close`: that would wait for all of it to be sent first.
      socket.terminate();
      return;
    }
    socket.send(JSON.stringify(message));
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
   * One person can have a few sockets to the same thing: two tabs, a
   * phone and a laptop. Without a limit, one person with a script could
   * open a thousand, and the server would do nothing but talk to them.
   * So a new socket over the limit takes the place of the oldest one.
   * The server as a whole has a limit too, for all people together.
   *
   * Returns the place of the socket, or `null` if it was refused. The
   * caller sets `leave`: what to do when the socket is gone.
   */
  const places = new Map<string, Place[]>();
  let taken = 0;
  const admit = (socket: WebSocket, key: string, limit: number) => {
    if (taken >= ctx.config.maxSockets) {
      socket.close(TRY_AGAIN_LATER);
      return null;
    }
    const mine = places.get(key) ?? [];
    places.set(key, mine);
    const place: Place = { socket, leave: () => {} };
    const giveUp = (which: Place) => {
      const at = mine.indexOf(which);
      if (at < 0) return;
      mine.splice(at, 1);
      taken -= 1;
      if (mine.length === 0 && places.get(key) === mine) places.delete(key);
      which.leave();
    };
    mine.push(place);
    taken += 1;
    socket.on("close", () => giveUp(place));
    while (mine.length > limit) {
      const oldest = mine[0]!;
      // It is out at once, and not when the other end agrees to close:
      // a page that never answers must not keep its place.
      giveUp(oldest);
      oldest.socket.close(CLOSE_CODES.replaced);
      setTimeout(() => oldest.socket.terminate(), CLOSE_WAIT_MS).unref();
    }
    return place;
  };

  /**
   * A socket lives as long as the login it came in with. Whoever ends
   * the login closes the socket through `ctx.sockets`. Until then the
   * person counts as on the site, and gets the notes for them on it.
   */
  const tieToLogin = (
    socket: WebSocket,
    request: FastifyRequest,
    tell: (message: PersonMessage) => void,
  ) => {
    const token = request.sessionToken;
    const end = () => socket.close(CLOSE_CODES.unauthorized);
    if (!request.user || !token) return end();
    socket.on("close", ctx.sockets.add(token, request.user, end, tell));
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
    const place = admit(socket, `lobby ${user.id}`, SOCKETS_PER_PERSON.lobby);
    if (!place) return;
    watchOver(socket);
    const connection = { user, send: sender<LobbyServerMessage>(socket) };
    tieToLogin(socket, request, connection.send);
    // This socket is for listening. A client that talks on it is wrong.
    socket.on("message", () => socket.close(CLOSE_CODES.rateLimited));
    place.leave = () => lobby.unwatch(connection);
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

    const key = `table ${tableId} ${user.id}`;
    const place = admit(socket, key, SOCKETS_PER_PERSON.table);
    if (!place) return;
    watchOver(socket);
    const send = sender(socket);
    tieToLogin(socket, request, send);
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
      // A socket that is closing has no say any more.
      if (socket.readyState !== socket.OPEN) return;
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
    place.leave = () => void table.disconnect(connection);
    socket.on("error", () => socket.close());

    void table.connect(connection);
  });
}
