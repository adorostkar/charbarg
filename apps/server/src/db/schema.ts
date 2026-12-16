import type {
  GameId,
  Locale,
  Role,
  TableStatus,
  TableVisibility,
} from "@charbarg/protocol";
import type { Kysely } from "kysely";

/**
 * The tables of the database, as the code sees them.
 *
 * The same shapes work in SQLite and in PostgreSQL:
 * - ids and tokens are text,
 * - times are whole numbers (milliseconds since 1970),
 * - yes/no values are 0 or 1,
 * - JSON is kept as text.
 */

export interface UserRow {
  id: string;
  /** Lower case. `null` for a guest. */
  email: string | null;
  name: string;
  /** `null` for a guest. */
  password_hash: string | null;
  role: Role;
  locale: Locale;
  /**
   * The switches this person chose for their own page: JSON, with only
   * the switches the person set. `null`: none. A switch that is not in
   * it has its starting value: see `preferencesOf`.
   */
  preferences: string | null;
  /** The one table a guest may use. */
  guest_table_id: string | null;
  /**
   * For a guest: the address the invite was sent to, in lower case. It
   * ties the guest to a person: one guest row per address. It is not a
   * login, so `email` stays `null`. `null` for admin and members.
   */
  guest_email: string | null;
  /** The user who invited this one. */
  invited_by: string | null;
  /**
   * How many invites to the site this member may have, if the admin
   * gave them a number of their own. `null`: the number of the site
   * holds. It means nothing for the admin and for a guest.
   */
  invite_limit: number | null;
  /**
   * Which round of invites this person is in. It starts at 0. The admin
   * renews the invites of a member by adding 1: only the invites of the
   * round the member is in count against their number.
   */
  invite_round: number;
  /** When the admin last renewed the invites of this person. */
  invites_renewed_at: number | null;
  /**
   * The round of the inviter in which the invite was sent that this
   * person joined from. It stays known when that invite is deleted.
   */
  invited_in_round: number;
  created_at: number;
}

export interface SessionRow {
  /** The hash of the cookie value. The value itself is not stored. */
  token_hash: string;
  user_id: string;
  created_at: number;
  expires_at: number;
}

/** An invite to join the site. */
export interface InviteRow {
  id: string;
  token_hash: string;
  email: string;
  invited_by: string;
  /** The round of invites the sender was in: see `UserRow.invite_round`. */
  invite_round: number;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  /** The user that was made from this invite. */
  accepted_by: string | null;
  revoked_at: number | null;
}

export interface PasswordResetRow {
  token_hash: string;
  user_id: string;
  created_at: number;
  expires_at: number;
  used_at: number | null;
}

export interface SettingRow {
  key: string;
  /** JSON. */
  value: string;
}

/** A table in the lobby. Its settings do not change after it is opened. */
export interface TableRow {
  id: string;
  game: GameId;
  variant: string | null;
  name: string;
  /** The user who opened the table. */
  host_id: string;
  visibility: TableVisibility;
  bots_allowed: number;
  voice: number;
  /** Seconds for one turn, or `null` for no timer. */
  turn_seconds: number | null;
  /** In the smallest unit of the site currency. */
  stake: number;
  /** The settings of the game. JSON. */
  options: string;
  /**
   * What the last game left for the next one, such as chips or a shoe of
   * cards. JSON, or `null`. It can hold hidden cards: it must never be
   * sent to a browser.
   */
  carry: string | null;
  /**
   * At a table with chips: the score sheet. It holds what the seats do
   * not: the last hands, the people who left, and the bots. JSON, or
   * `null`. It holds no hidden cards.
   */
  sheet: string | null;
  /**
   * What one chip is worth at this table, in the smallest unit of the
   * currency, as it was when the table was opened. 0 for play chips.
   * `null` at a table where chips are not money.
   */
  chip_value: number | null;
  /**
   * The people who gave up a seat at this table and did not sit down
   * again: when, why, and the game that was in play. JSON, by user id,
   * or `null`.
   */
  leavers: string | null;
  seat_count: number;
  status: TableStatus;
  created_at: number;
  closed_at: number | null;
}

/** A seat that is taken. An empty seat has no row. */
export interface TableSeatRow {
  table_id: string;
  seat: number;
  kind: "person" | "bot";
  /** The person in the seat. `null` for a bot. One seat per person. */
  user_id: string | null;
  /** For a bot: the person who left this seat and may take it back. */
  stands_in_for: string | null;
  sat_at: number;
  /**
   * At a table with chips (21, poker): the chips of the seat after the
   * last hand. `null` at other tables.
   */
  chips: number | null;
  /** How many times the person bought in during this stay. */
  buy_ins: number | null;
  /** All buy-ins of this stay together, in chips. */
  bought_in: number | null;
}

/**
 * An invite to one table, sent by email. For a member it opens a private
 * table. For a person with no account it is a link that lets them in as
 * a guest.
 */
export interface TableInviteRow {
  id: string;
  table_id: string;
  /** Lower case. */
  email: string;
  /** The hash of the guest link. `null` for an invite to a member. */
  token_hash: string | null;
  invited_by: string;
  created_at: number;
  /** When the guest link stops working. `null` for a member. */
  expires_at: number | null;
  /** When the guest link was used. It works once. */
  used_at: number | null;
  /** The guest that was made from this invite. */
  guest_user_id: string | null;
}

/**
 * The ended login of a guest whose table closed. It is no login. For a
 * day it lets the goodbye page of that guest ask the host for an invite.
 */
export interface GuestGoodbyeRow {
  /** The hash of the cookie value of the login that ended. */
  token_hash: string;
  user_id: string;
  /** The table that closed. */
  table_id: string;
  expires_at: number;
}

/** A guest asked a host for an invite. One row per guest and host. */
export interface InviteAskRow {
  guest_user_id: string;
  host_id: string;
  /** The table the guest was at. */
  table_id: string;
  asked_at: number;
}

/** Who plays a seat of a game right now. */
export type SeatControl =
  /** The person who sits there. */
  | "person"
  /** A bot: from the start, or for a person who left. */
  | "bot"
  /** Nobody: the person left and bots are not allowed. The server plays
   * the default action, so the others can finish the hand. */
  | "auto";

/**
 * One game at a table: a match of Hokm, or one hand of 21 or poker. The
 * row stays when the game is over, as the record of who played and how
 * it ended.
 */
export interface GameRow {
  id: string;
  table_id: string;
  game: GameId;
  variant: string | null;
  /** The settings of the game. JSON. */
  options: string;
  /** The secret seed. It must never be sent to a browser. */
  seed: string;
  /** The stake of the table when the game started. */
  stake: number;
  /** `seat_map[gameSeat]` is the table seat. JSON. */
  seat_map: string;
  /** Who held each table seat at the start. JSON. See `SeatedPlayer`. */
  seats: string;
  status: "active" | "finished" | "abandoned";
  /** Why it is over: `finished`, `player_left` or `table_closed`. */
  end_reason: string | null;
  /**
   * The full state of the engine, with all hidden cards. JSON. It is
   * saved after every action, so a game goes on after a restart. `null`
   * once the game is over.
   */
  state: string | null;
  /** How many steps were played. */
  seq: number;
  /** The result of the engine. JSON. `null` if the game was not finished. */
  result: string | null;
  started_at: number;
  ended_at: number | null;
}

/** One seat of a game: who sat where. */
export interface GameSeatRow {
  game_id: string;
  /** The seat number in the game. */
  seat: number;
  table_seat: number;
  /** The person who started in this seat. `null` for a bot. */
  user_id: string | null;
  /** The name at the start, kept for the record. */
  name: string;
  control: SeatControl;
  /** When the person left the game for good. */
  left_at: number | null;
}

/**
 * An ended game that was counted for who owes whom, the history and the
 * stats. One row per game: a game with a row here is never counted
 * again. The facts of the game itself stay in `games` and `game_seats`.
 */
export interface GameRecordRow {
  game_id: string;
  /** The side that won. `null` if no side won. */
  winner: number | null;
  /** The final score of each side. JSON. `null` if there is none. */
  score: string | null;
  recorded_at: number;
}

/**
 * What a counted game was for one person who took part: one played game
 * in the stats. A game that does not count as played has no rows here.
 */
export interface GameResultRow {
  game_id: string;
  user_id: string;
  /** A copy from `games`, to group by. */
  game: GameId;
  /** The seat number in the game. */
  seat: number;
  side: number;
  /** `even`: neither won nor lost. */
  outcome: "won" | "lost" | "even";
  /**
   * The money this game gave (above 0) or cost (below 0) this person.
   * It is the sum of the person's lines of this game in `account_lines`.
   */
  net: number;
  /** A copy from `games`, to sort by. */
  ended_at: number;
}

/**
 * One line of who owes whom.
 * - `game`: `from_id` owes `amount` to `to_id`, from a game with a stake.
 * - `table`: `from_id` owes `amount` to `to_id`, from a whole table that
 *   was settled when it closed: a poker table.
 * - `payment`: `from_id` paid `amount` to `to_id`. No real money moves:
 *   `marked_by` said so.
 *
 * A line is never changed and never removed. What one person owes
 * another is the sum of the lines between them.
 */
export interface AccountLineRow {
  id: string;
  kind: "game" | "table" | "payment";
  from_id: string;
  to_id: string;
  /** Above 0. In the smallest unit of the site currency. */
  amount: number;
  /** The game of a `game` line. */
  game_id: string | null;
  /** The table the line comes from. `null` for a payment. */
  table_id: string | null;
  /** For a payment: the person who marked it. */
  marked_by: string | null;
  /**
   * When: the end of the game, the time the table closed, or when the
   * payment was marked.
   */
  at: number;
}

/**
 * One stay of a person at a poker table, from sitting down to leaving.
 * The table host writes one row when the person leaves or the table
 * closes, and never changes it. Amounts are money, in the smallest unit
 * of the site currency, not chips.
 */
export interface PokerVisitRow {
  id: string;
  table_id: string;
  user_id: string;
  /** How many times the person bought in. */
  buy_ins: number;
  /** All buy-ins of the stay together. */
  bought_in: number;
  /** What the chips of the person were worth at the end of the stay. */
  left_with: number;
  left_at: number;
}

/**
 * A closed table that was settled for who owes whom: a poker table. One
 * row per table: a table with a row here is never settled again. The
 * row is also there when the table added nothing.
 */
export interface TableRecordRow {
  table_id: string;
  recorded_at: number;
}

export interface Schema {
  users: UserRow;
  sessions: SessionRow;
  invites: InviteRow;
  password_resets: PasswordResetRow;
  settings: SettingRow;
  tables: TableRow;
  table_seats: TableSeatRow;
  table_invites: TableInviteRow;
  games: GameRow;
  game_seats: GameSeatRow;
  game_records: GameRecordRow;
  game_results: GameResultRow;
  account_lines: AccountLineRow;
  poker_visits: PokerVisitRow;
  table_records: TableRecordRow;
  guest_goodbyes: GuestGoodbyeRow;
  invite_asks: InviteAskRow;
}

/**
 * The tables in an order that is safe to copy: a table comes after the
 * tables it points to.
 */
export const TABLES_IN_COPY_ORDER = [
  "users",
  "sessions",
  "invites",
  "password_resets",
  "settings",
  "tables",
  "table_seats",
  "table_invites",
  "games",
  "game_seats",
  "game_records",
  "game_results",
  "account_lines",
  "poker_visits",
  "table_records",
  "guest_goodbyes",
  "invite_asks",
] as const satisfies readonly (keyof Schema)[];

export type Db = Kysely<Schema>;
