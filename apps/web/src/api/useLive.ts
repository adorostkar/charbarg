import {
  LobbyServerMessage,
  SOCKETS,
  type TableInfo,
} from "@charbarg/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { tellLoggedOut } from "./client.ts";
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
 * `replaced` is true when the server closed this page because the
 * person has the same thing open in too many other tabs. The data
 * stays, and nothing connects by itself. `takeBack` connects again.
 */
function useLive<In, T>(
  path: string,
  parse: (json: unknown) => In | null,
  take: (data: T | null, message: In) => T | null,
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
  const latest = useRef({ parse, take });
  useEffect(() => {
    latest.current = { parse, take };
  });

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
      onMessage: (message) =>
        change((old) => ({
          ...old,
          data: latest.current.take(old.data, message),
        })),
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
    retry: useCallback(() => socket.current?.retryNow(), []),
    replaced,
    takeBack: useCallback(() => socket.current?.reopen(), []),
  };
}

/**
 * The tables I may see, kept fresh by the lobby socket.
 * While this socket is open, the server knows that I am here: a table I
 * opened and wait at stays open.
 */
export function useLobbyTables() {
  return useLive<LobbyServerMessage, TableInfo[]>(
    SOCKETS.lobby,
    (json) => LobbyServerMessage.safeParse(json).data ?? null,
    (_old, message) => message.tables,
  );
}
