import {
  API,
  LobbyServerMessage,
  SOCKETS,
  type TableInfo,
} from "@charbarg/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { sawTables, takeInvited } from "./invited.ts";
import { call, tellLoggedOut } from "./client.ts";
import { LiveSocket, type EndReason, type SocketStatus } from "./socket.ts";
import type { Loaded } from "./useLoad.ts";

/** What a page holds of one live connection. */
interface Held<T> {
  path: string;
  data: T | null;
  status: SocketStatus;
  reason: EndReason | null;
}

/**
 * Data that the server keeps fresh over a socket.
 *
 * `take` makes the new data from the old data and a message. The data
 * stays while the connection is lost and comes back by itself.
 * It reads as failed when the server ended the connection for good, and
 * when no connection could be made before any data came.
 *
 * `live` says if the connection is open now. `retry` tries at once.
 *
 * `first` asks for the data with a plain call. With it the page has its
 * first data even when the socket hangs or cannot be made: the page is
 * not live then, and the socket keeps trying. What the socket sends
 * always wins. The call is made when the page opens, once more when the
 * first try of the socket failed, and with every `retry`, as long as
 * there is no data.
 *
 * `replaced` is true when the server closed this page because the
 * person has the same thing open in too many other tabs. The data
 * stays, and nothing connects by itself. `takeBack` connects again.
 */
function useLive<In, T>(
  path: string,
  parse: (json: unknown) => In | null,
  take: (data: T | null, message: In) => T | null,
  first?: () => Promise<T>,
  /** Hears every message as it comes in, once, before `take`. */
  hear?: (message: In) => void,
): {
  state: Loaded<T>;
  live: boolean;
  retry: () => void;
  replaced: boolean;
  takeBack: () => void;
} {
  const [held, setHeld] = useState<Held<T>>({
    path,
    data: null,
    status: "connecting",
    reason: null,
  });
  const socket = useRef<LiveSocket<In> | null>(null);
  // The newest functions, without making the connection again.
  const latest = useRef({ parse, take, first, hear });
  useEffect(() => {
    latest.current = { parse, take, first, hear };
  });

  /** Ask for the data with the plain call. The socket may be faster. */
  const askFirst = useCallback(() => {
    latest.current.first?.().then(
      (data) =>
        setHeld((old) =>
          old.path === path && old.data === null ? { ...old, data } : old,
        ),
      () => {
        // The socket goes on trying, and says when it cannot.
      },
    );
  }, [path]);

  useEffect(() => {
    const start: Held<T> = {
      path,
      data: null,
      status: "connecting",
      reason: null,
    };
    // What came in for another path belongs to another page.
    const change = (next: (old: Held<T>) => Held<T>) =>
      setHeld((old) => next(old.path === path ? old : start));
    const live = new LiveSocket<In>({
      path,
      parse: (json) => latest.current.parse(json),
      onMessage: (message) => {
        latest.current.hear?.(message);
        change((old) => ({
          ...old,
          data: latest.current.take(old.data, message),
        }));
      },
      onStatus: (status, reason) => {
        // The login ran out, or it was ended on another device.
        if (reason === "unauthorized") tellLoggedOut();
        change((old) => ({ ...old, status, reason }));
      },
    });
    socket.current = live;
    return () => {
      socket.current = null;
      live.close();
    };
  }, [path]);

  const { data, status, reason } =
    held.path === path
      ? held
      : { data: null, status: "connecting" as const, reason: null };
  // No data yet: when the page opens, and when the socket gave up its
  // first try, the plain call is asked.
  const waiting =
    data === null && (status === "connecting" || status === "lost");
  const asked = waiting ? status : null;
  useEffect(() => {
    if (asked !== null) askFirst();
  }, [asked, askFirst]);
  const replaced = status === "closed" && reason === "replaced";
  const state: Loaded<T> =
    status === "closed" && reason !== "replaced"
      ? { status: "failed", code: reason ?? "internal" }
      : data !== null
        ? { status: "ok", data }
        : status === "lost"
          ? { status: "failed", code: "network" }
          : { status: "loading" };
  return {
    state,
    live: status === "open",
    retry: useCallback(() => {
      socket.current?.retryNow();
      if (waiting) askFirst();
    }, [waiting, askFirst]),
    replaced,
    takeBack: useCallback(() => socket.current?.reopen(), []),
  };
}

/**
 * What the lobby socket says about me: an invite that came in just
 * now, and with each list the table where I sit.
 */
function hearLobby(message: LobbyServerMessage): void {
  if (message.type === "invited") takeInvited(message);
  else sawTables(message.tables);
}

const listTables = async () => (await call(API.listTables, null)).tables;

/**
 * The tables I may see, kept fresh by the lobby socket.
 * While this socket is open, the server knows that I am here: a table I
 * opened and wait at stays open.
 *
 * The first list also comes by a plain call, so a page shows the tables
 * even when its socket hangs.
 *
 * The socket also carries the notes for me (an invite to a table).
 * They go to `site/invited.ts`, which shows them on whatever page is
 * open.
 */
export function useLobbyTables() {
  return useLive<LobbyServerMessage, TableInfo[]>(
    SOCKETS.lobby,
    (json) => LobbyServerMessage.safeParse(json).data ?? null,
    // A note for the person (`invited`) is not a list of tables.
    (old, message) => (message.type === "tables" ? message.tables : old),
    listTables,
    hearLobby,
  );
}
