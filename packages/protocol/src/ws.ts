import { z } from "zod";
import { ErrorCode, Id, PublicUser, Timestamp } from "./common.ts";
import { Reaction } from "./games.ts";
import { TableInfo } from "./tables.ts";

/**
 * The live part of the site runs over two kinds of WebSocket. Both are on
 * the same origin as the pages and use the login cookie. Every message is
 * one JSON object with a `type`.
 *
 * - The lobby socket only sends. It sends the list of tables when it opens
 *   and again after every change.
 * - Both kinds also carry the notes for the person, whatever the socket
 *   is open for: see `InvitedMessage`.
 * - A table socket is for one table. A person who is seated plays through
 *   it. A person who is not seated watches.
 */

/** Why the server closed a socket. These are WebSocket close codes. */
export const CLOSE_CODES = {
  /**
   * Not logged in. Also sent to an open socket when its login ends: a
   * log out, a new password, a guest who is logged out.
   */
  unauthorized: 4401,
  /** This person may not open this table. */
  forbidden: 4403,
  /** No such table. */
  notFound: 4404,
  /**
   * This person opened the same thing too many times: a table or the
   * lobby, in other tabs or on other devices. The server keeps the
   * newest ones and closed this one, the oldest. The page must not
   * connect again by itself: it would close another page of the same
   * person. See `SOCKETS_PER_PERSON`.
   */
  replaced: 4409,
  /** The table was closed. */
  tableClosed: 4410,
  /** The client sent too much or too fast. */
  rateLimited: 4429,
} as const;

/**
 * How many sockets one person may have open at the same time: to one
 * table, and to the lobby. One more closes the oldest, with the close
 * code `replaced`.
 */
export const SOCKETS_PER_PERSON = { table: 3, lobby: 5 } as const;

// --------------------------------------------------------------- person

/**
 * A note for one person: someone invited me to a table just now. It is
 * sent once, to every socket I have open at that moment: the lobby, and
 * a table I play or watch at, also another table than the one of the
 * invite. A person with several open sockets gets it on each: `table.id`
 * and `at` together tell one invite from the next.
 *
 * It is not sent again after a new connection. What stays is
 * `you.invited` of the table, in the lobby list and at the table.
 */
export const InvitedMessage = z.object({
  type: z.literal("invited"),
  /** The table, as I see it now: `you.canSit` says if I can sit down. */
  table: TableInfo,
  /** The person who invited me. */
  by: PublicUser,
  at: Timestamp,
});
export type InvitedMessage = z.infer<typeof InvitedMessage>;

// ---------------------------------------------------------------- lobby

/** The tables this person may see. Sent whole each time. */
export const LobbyTablesMessage = z.object({
  type: z.literal("tables"),
  tables: z.array(TableInfo),
});
export type LobbyTablesMessage = z.infer<typeof LobbyTablesMessage>;

export const LobbyServerMessage = z.discriminatedUnion("type", [
  LobbyTablesMessage,
  InvitedMessage,
]);
export type LobbyServerMessage = z.infer<typeof LobbyServerMessage>;

// ---------------------------------------------------------------- table

export const CHAT_MAX_LENGTH = 500;

export const ChatMessage = z.object({
  id: Id,
  from: PublicUser,
  text: z.string(),
  at: Timestamp,
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** The table changed: seats, watchers, status. Also sent on connect. */
export const TableMessage = z.object({
  type: z.literal("table"),
  table: TableInfo,
});
export type TableMessage = z.infer<typeof TableMessage>;

/**
 * The game moved one step, or this is the picture of the game right after
 * connect. The seat numbers in `view`, `events` and `turn` are game seats.
 * Use `seatMap` to find the table seat.
 */
export const GameMessage = z.object({
  type: z.literal("game"),
  gameId: Id,
  /** Counts the steps of this game. 0 is the start. */
  seq: z.int().nonnegative(),
  /** `seatMap[gameSeat]` is the table seat of that game seat. */
  seatMap: z.array(z.int().nonnegative()),
  /**
   * Who plays this game: one entry per game seat, like `seatMap`. `null`
   * for a game seat with nobody. The cards of a game seat belong to this
   * player, whoever sits at that seat of the table now: a person who
   * leaves in a hand frees the seat of the table at once, and another
   * person may take it and play from the next hand.
   */
  players: z.array(
    z
      .object({
        /** The person who started the game in this seat. `null`: a bot. */
        user: PublicUser.nullable(),
        /**
         * `true` once this player has left the game. The server, or a
         * bot that stands in, plays the seat. It is `false` again if the
         * person takes the seat back.
         */
        left: z.boolean(),
      })
      .nullable(),
  ),
  /**
   * What this connection may see: the view of its own seat, or the
   * spectator view. Its type comes from the game in `@charbarg/engine`.
   */
  view: z.unknown(),
  /** The public events of this step. Empty in the picture after connect. */
  events: z.array(z.unknown()),
  /**
   * The game seats that the server acted for in this step because the
   * time of their person ran out: the turn timer of the table, or the
   * limit for seats that act at the same time. What the server did for
   * them is in `events`. Empty in every other step, and in the picture
   * after connect.
   *
   * A step that the server plays for a seat whose player has left is
   * not in here: see `left` in `players`. A step of a bot is not either.
   */
  timedOut: z.array(z.int().nonnegative()),
  /** The seats that must act now. */
  turn: z.array(
    z.object({
      seat: z.int().nonnegative(),
      /**
       * When the server acts for this seat. At a table with no turn
       * timer this is far away (`idleTurnSeconds` of the site), and
       * `null` only where nobody waits: a seat that a bot plays, and a
       * person with no other person in a hand of 21 or poker.
       */
      deadline: Timestamp.nullable(),
    }),
  ),
  /** The server clock when this was sent. Compare deadlines with it. */
  now: Timestamp,
});
export type GameMessage = z.infer<typeof GameMessage>;

/**
 * The game is over.
 * - `finished`: it was played to the end. `result` is the engine result.
 * - `player_left`: a player left for good and bots are not allowed.
 * - `table_closed`: the table was closed.
 */
export const GameOverMessage = z.object({
  type: z.literal("gameOver"),
  gameId: Id,
  reason: z.enum(["finished", "player_left", "table_closed"]),
  result: z.unknown().nullable(),
});
export type GameOverMessage = z.infer<typeof GameOverMessage>;

/** The last chat lines, oldest first. Sent once after connect. */
export const ChatHistoryMessage = z.object({
  type: z.literal("chatHistory"),
  messages: z.array(ChatMessage),
});
export type ChatHistoryMessage = z.infer<typeof ChatHistoryMessage>;

export const ChatServerMessage = z.object({
  type: z.literal("chat"),
  message: ChatMessage,
});
export type ChatServerMessage = z.infer<typeof ChatServerMessage>;

export const ReactionServerMessage = z.object({
  type: z.literal("reaction"),
  from: PublicUser,
  /** The table seat of the sender. */
  seat: z.int().nonnegative(),
  reaction: Reaction,
  at: Timestamp,
});
export type ReactionServerMessage = z.infer<typeof ReactionServerMessage>;

/** The server refused a message of this connection. */
export const ErrorMessage = z.object({
  type: z.literal("error"),
  code: ErrorCode,
  /** Plain English, for developers. */
  message: z.string(),
  /** The `id` of the action that was refused, if there was one. */
  replyTo: z.string().nullable(),
});
export type ErrorMessage = z.infer<typeof ErrorMessage>;

export const TableServerMessage = z.discriminatedUnion("type", [
  TableMessage,
  GameMessage,
  GameOverMessage,
  ChatHistoryMessage,
  ChatServerMessage,
  ReactionServerMessage,
  ErrorMessage,
  InvitedMessage,
]);
export type TableServerMessage = z.infer<typeof TableServerMessage>;

/**
 * Play one action. On success the answer is the next `game` message. If
 * the server refuses, the answer is an `error` with `replyTo` set to `id`.
 */
export const ActionClientMessage = z.object({
  type: z.literal("action"),
  /** Any text the client picks, to match an `error` to this action. */
  id: z.string().min(1).max(40),
  gameId: Id,
  /**
   * The `seq` of the `game` message this action answers. When several
   * seats act at the same time, the game moves on while a person thinks.
   * The server still takes the action if the turn of this seat is the
   * same. If the seat acted in the meantime, or the clock played for it,
   * the answer is `stale_action`.
   */
  seq: z.int().nonnegative(),
  /** One action of the game, as `@charbarg/engine` defines it. */
  action: z.unknown(),
});
export type ActionClientMessage = z.infer<typeof ActionClientMessage>;

export const ChatClientMessage = z.object({
  type: z.literal("chat"),
  text: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});
export type ChatClientMessage = z.infer<typeof ChatClientMessage>;

export const ReactionClientMessage = z.object({
  type: z.literal("reaction"),
  reaction: Reaction,
});
export type ReactionClientMessage = z.infer<typeof ReactionClientMessage>;

/** Only seated players may send these. Watchers only receive. */
export const TableClientMessage = z.discriminatedUnion("type", [
  ActionClientMessage,
  ChatClientMessage,
  ReactionClientMessage,
]);
export type TableClientMessage = z.infer<typeof TableClientMessage>;
