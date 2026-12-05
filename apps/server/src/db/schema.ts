import type { Locale, Role } from "@charbarg/protocol";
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

export interface Schema {
  users: UserRow;
  sessions: SessionRow;
  invites: InviteRow;
  password_resets: PasswordResetRow;
  settings: SettingRow;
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
] as const satisfies readonly (keyof Schema)[];

export type Db = Kysely<Schema>;
