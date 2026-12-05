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

export interface Schema {
  users: UserRow;
  sessions: SessionRow;
  invites: InviteRow;
  password_resets: PasswordResetRow;
  settings: SettingRow;
  tables: TableRow;
  table_seats: TableSeatRow;
  table_invites: TableInviteRow;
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
] as const satisfies readonly (keyof Schema)[];

export type Db = Kysely<Schema>;
