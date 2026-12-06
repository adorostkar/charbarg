import {
  fillPath,
  SOCKETS,
  TableServerMessage,
  type ChatMessage,
  type ErrorCode,
  type GameMessage,
  type GameOverMessage,
  type Reaction,
  type ReactionServerMessage,
  type TableClientMessage,
  type TableInfo,
} from "@charbarg/protocol";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { tellLoggedOut } from "../api/client.ts";
import { sawTable, takeInvited } from "../api/invited.ts";
import {
  LiveSocket,
  type EndReason,
  type SocketStatus,
} from "../api/socket.ts";

/** What the page of a table knows from the socket of the table. */
export interface TableLive {
  status: SocketStatus;
  /** Why the server ended the connection for good, when it did. */
  reason: EndReason | null;
  /** The table: its people and its terms. `null` before the first message. */
  table: TableInfo | null;
  /**
   * The newest step of the game in play. After the game is over it stays,
   * so the page can show how it ended. `null` when no game was seen.
   */
  game: GameMessage | null;
  /** How the game in `game` ended, once it is over. */
  over: GameOverMessage | null;
  /** The chat, oldest first. */
  chat: readonly ChatMessage[];
  /** The last reaction that was sent at the table. */
  reaction: ReactionServerMessage | null;
  /** The last refusal of the server, to tell the person about it once. */
  refusal: { code: ErrorCode; count: number } | null;
}

export const NO_TABLE: TableLive = {
  status: "connecting",
  reason: null,
  table: null,
  game: null,
  over: null,
  chat: [],
  reaction: null,
  refusal: null,
};

/** The chat keeps this many lines on the page. */
const CHAT_KEPT = 200;

/** What a message of the server changes. */
export function takeTableMessage(
  live: TableLive,
  message: TableServerMessage,
): TableLive {
  switch (message.type) {
    case "table":
      return { ...live, table: message.table };
    case "game":
      return {
        ...live,
        game: message,
        // A step of another game means the old game and its end are past.
        over: live.over?.gameId === message.gameId ? live.over : null,
      };
    case "gameOver":
      return { ...live, over: message };
    case "chatHistory":
      return { ...live, chat: message.messages };
    case "chat":
      // After a new connection a line may come twice.
      return live.chat.some((line) => line.id === message.message.id)
        ? live
        : { ...live, chat: [...live.chat, message.message].slice(-CHAT_KEPT) };
    case "reaction":
      return { ...live, reaction: message };
    case "invited":
      // A note for the person, not a change of this table.
      return live;
    case "error":
      // A late action is no news: the next step of the game shows the truth.
      return message.code === "stale_action"
        ? live
        : {
            ...live,
            refusal: {
              code: message.code,
              count: (live.refusal?.count ?? 0) + 1,
            },
          };
  }
}

type Change =
  | { kind: "message"; message: TableServerMessage }
  | { kind: "status"; status: SocketStatus; reason: EndReason | null }
  | { kind: "forget" }
  | { kind: "reset" };

function reduce(live: TableLive, change: Change): TableLive {
  switch (change.kind) {
    case "message":
      return takeTableMessage(live, change.message);
    case "status":
      return { ...live, status: change.status, reason: change.reason };
    case "forget":
      return { ...live, game: null, over: null };
    case "reset":
      return NO_TABLE;
  }
}

/**
 * The live connection of the page of one table. While it is open, the
 * server knows that I am at the table.
 *
 * `act`, `sendChat` and `react` send to the server. They return `false`
 * when there is no connection now. `forgetGame` puts a finished game
 * away, so the page shows the table before the next game.
 *
 * `takeBack` connects again after the server closed this page because
 * the table is open in too many other tabs (`reason` is `replaced`).
 */
export function useTableSocket(
  tableId: string,
  /** `false`: no connection, as for a guest who left the table. */
  on = true,
): {
  live: TableLive;
  act: (action: unknown) => boolean;
  sendChat: (text: string) => boolean;
  react: (reaction: Reaction) => boolean;
  forgetGame: () => void;
  retry: () => void;
  takeBack: () => void;
} {
  const [live, change] = useReducer(reduce, NO_TABLE);
  const socket = useRef<LiveSocket<
    TableServerMessage,
    TableClientMessage
  > | null>(null);
  // The step an action answers, and a number to tell actions apart.
  const game = useRef<GameMessage | null>(null);
  const sent = useRef(0);
  useEffect(() => {
    game.current = live.game;
  });

  useEffect(() => {
    if (!on) return;
    const made = new LiveSocket<TableServerMessage, TableClientMessage>({
      path: fillPath(SOCKETS.table, { tableId }),
      parse: (json) => TableServerMessage.safeParse(json).data ?? null,
      onMessage: (message) => {
        // What the socket says about me goes to the notes of the site:
        // an invite that came in just now, and whether I sit here.
        if (message.type === "invited") takeInvited(message);
        else if (message.type === "table") sawTable(message.table);
        change({ kind: "message", message });
      },
      onStatus: (status, reason) => {
        if (reason === "unauthorized") tellLoggedOut();
        change({ kind: "status", status, reason });
      },
    });
    socket.current = made;
    return () => {
      socket.current = null;
      made.close();
      // Another table starts with nothing.
      change({ kind: "reset" });
    };
  }, [tableId, on]);

  return {
    live,
    act: useCallback((action: unknown) => {
      const step = game.current;
      if (!step || !socket.current) return false;
      sent.current += 1;
      return socket.current.send({
        type: "action",
        id: `a${sent.current}`,
        gameId: step.gameId,
        seq: step.seq,
        action,
      });
    }, []),
    sendChat: useCallback(
      (text: string) => socket.current?.send({ type: "chat", text }) ?? false,
      [],
    ),
    react: useCallback(
      (reaction: Reaction) =>
        socket.current?.send({ type: "reaction", reaction }) ?? false,
      [],
    ),
    forgetGame: useCallback(() => change({ kind: "forget" }), []),
    retry: useCallback(() => socket.current?.retryNow(), []),
    takeBack: useCallback(() => socket.current?.reopen(), []),
  };
}
