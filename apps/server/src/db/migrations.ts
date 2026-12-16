import { type Kysely, sql } from "kysely";
import { type Migration, Migrator } from "kysely/migration";
import type { Db } from "./schema.ts";

/**
 * The steps that build the database, oldest first. Never change a step
 * that was released. Add a new one. Each step must work in SQLite and in
 * PostgreSQL, so it uses only `text`, `integer` and `bigint`.
 */
const migrations: Record<string, Migration> = {
  "001_accounts": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("users")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("email", "text", (c) => c.unique())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("password_hash", "text")
        .addColumn("role", "text", (c) => c.notNull())
        .addColumn("locale", "text", (c) => c.notNull())
        .addColumn("guest_table_id", "text")
        .addColumn("invited_by", "text")
        .addColumn("created_at", "bigint", (c) => c.notNull())
        .execute();

      await db.schema
        .createTable("sessions")
        .addColumn("token_hash", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("created_at", "bigint", (c) => c.notNull())
        .addColumn("expires_at", "bigint", (c) => c.notNull())
        .execute();
      await db.schema
        .createIndex("sessions_user_id")
        .on("sessions")
        .column("user_id")
        .execute();

      await db.schema
        .createTable("invites")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("token_hash", "text", (c) => c.notNull().unique())
        .addColumn("email", "text", (c) => c.notNull())
        .addColumn("invited_by", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("created_at", "bigint", (c) => c.notNull())
        .addColumn("expires_at", "bigint", (c) => c.notNull())
        .addColumn("accepted_at", "bigint")
        .addColumn("accepted_by", "text")
        .addColumn("revoked_at", "bigint")
        .execute();
      await db.schema
        .createIndex("invites_invited_by")
        .on("invites")
        .column("invited_by")
        .execute();
      await db.schema
        .createIndex("invites_email")
        .on("invites")
        .column("email")
        .execute();

      await db.schema
        .createTable("password_resets")
        .addColumn("token_hash", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("created_at", "bigint", (c) => c.notNull())
        .addColumn("expires_at", "bigint", (c) => c.notNull())
        .addColumn("used_at", "bigint")
        .execute();

      await db.schema
        .createTable("settings")
        .addColumn("key", "text", (c) => c.primaryKey())
        .addColumn("value", "text", (c) => c.notNull())
        .execute();
    },
  },

  "002_one_admin": {
    async up(db: Kysely<unknown>) {
      // The database itself refuses a second admin.
      await db.schema
        .createIndex("users_one_admin")
        .unique()
        .on("users")
        .column("role")
        .where(sql.ref("role"), "=", "admin")
        .execute();
    },
  },

  "003_tables": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("tables")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("game", "text", (c) => c.notNull())
        .addColumn("variant", "text")
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("host_id", "text", (c) => c.notNull().references("users.id"))
        .addColumn("visibility", "text", (c) => c.notNull())
        .addColumn("bots_allowed", "integer", (c) => c.notNull())
        .addColumn("voice", "integer", (c) => c.notNull())
        .addColumn("turn_seconds", "real")
        .addColumn("stake", "bigint", (c) => c.notNull())
        .addColumn("options", "text", (c) => c.notNull())
        .addColumn("carry", "text")
        .addColumn("seat_count", "integer", (c) => c.notNull())
        .addColumn("status", "text", (c) => c.notNull())
        .addColumn("created_at", "bigint", (c) => c.notNull())
        .addColumn("closed_at", "bigint")
        .execute();
      await db.schema
        .createIndex("tables_status")
        .on("tables")
        .column("status")
        .execute();

      await db.schema
        .createTable("table_seats")
        .addColumn("table_id", "text", (c) =>
          c.notNull().references("tables.id").onDelete("cascade"),
        )
        .addColumn("seat", "integer", (c) => c.notNull())
        .addColumn("kind", "text", (c) => c.notNull())
        // A person sits at one table at a time.
        .addColumn("user_id", "text", (c) => c.unique().references("users.id"))
        .addColumn("stands_in_for", "text", (c) => c.references("users.id"))
        .addColumn("sat_at", "bigint", (c) => c.notNull())
        .addPrimaryKeyConstraint("table_seats_pk", ["table_id", "seat"])
        .execute();
    },
  },

  "004_table_invites": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("table_invites")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("table_id", "text", (c) =>
          c.notNull().references("tables.id").onDelete("cascade"),
        )
        .addColumn("email", "text", (c) => c.notNull())
        .addColumn("token_hash", "text", (c) => c.unique())
        .addColumn("invited_by", "text", (c) =>
          c.notNull().references("users.id"),
        )
        .addColumn("created_at", "bigint", (c) => c.notNull())
        .addColumn("expires_at", "bigint")
        .addColumn("used_at", "bigint")
        .addColumn("guest_user_id", "text")
        .execute();
      await db.schema
        .createIndex("table_invites_table_id")
        .on("table_invites")
        .column("table_id")
        .execute();
    },
  },

  "005_guest_email": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("users")
        .addColumn("guest_email", "text")
        .execute();
      // One guest per address. Rows with no guest address do not count.
      await db.schema
        .createIndex("users_guest_email")
        .unique()
        .on("users")
        .column("guest_email")
        .execute();
      // A guest from before this step: take the address from the invite.
      await sql`
        update users set guest_email = (
          select min(table_invites.email) from table_invites
          where table_invites.guest_user_id = users.id
        )
        where role = 'guest'
          and guest_email is null
          and (
            select count(*) from users as other
            join table_invites on table_invites.guest_user_id = other.id
            where other.role = 'guest' and table_invites.email = (
              select min(mine.email) from table_invites as mine
              where mine.guest_user_id = users.id
            )
          ) = 1
      `.execute(db);
    },
  },

  "006_games": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("games")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("table_id", "text", (c) =>
          c.notNull().references("tables.id"),
        )
        .addColumn("game", "text", (c) => c.notNull())
        .addColumn("variant", "text")
        .addColumn("options", "text", (c) => c.notNull())
        .addColumn("seed", "text", (c) => c.notNull())
        .addColumn("stake", "bigint", (c) => c.notNull())
        .addColumn("seat_map", "text", (c) => c.notNull())
        .addColumn("seats", "text", (c) => c.notNull())
        .addColumn("status", "text", (c) => c.notNull())
        .addColumn("end_reason", "text")
        .addColumn("state", "text")
        .addColumn("seq", "integer", (c) => c.notNull())
        .addColumn("result", "text")
        .addColumn("started_at", "bigint", (c) => c.notNull())
        .addColumn("ended_at", "bigint")
        .execute();
      await db.schema
        .createIndex("games_table_id")
        .on("games")
        .column("table_id")
        .execute();
      // A table has one game in play at a time.
      await db.schema
        .createIndex("games_one_active")
        .unique()
        .on("games")
        .column("table_id")
        .where(sql.ref("status"), "=", "active")
        .execute();

      await db.schema
        .createTable("game_seats")
        .addColumn("game_id", "text", (c) =>
          c.notNull().references("games.id").onDelete("cascade"),
        )
        .addColumn("seat", "integer", (c) => c.notNull())
        .addColumn("table_seat", "integer", (c) => c.notNull())
        .addColumn("user_id", "text", (c) => c.references("users.id"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("control", "text", (c) => c.notNull())
        .addColumn("left_at", "bigint")
        .addPrimaryKeyConstraint("game_seats_pk", ["game_id", "seat"])
        .execute();
      await db.schema
        .createIndex("game_seats_user_id")
        .on("game_seats")
        .column("user_id")
        .execute();
    },
  },

  "007_records": {
    async up(db: Kysely<unknown>) {
      // One row per ended game that was counted. The primary key makes
      // sure that no game is counted twice.
      await db.schema
        .createTable("game_records")
        .addColumn("game_id", "text", (c) =>
          c.primaryKey().references("games.id"),
        )
        .addColumn("winner", "integer")
        .addColumn("score", "text")
        .addColumn("recorded_at", "bigint", (c) => c.notNull())
        .execute();

      await db.schema
        .createTable("game_results")
        .addColumn("game_id", "text", (c) =>
          c.notNull().references("game_records.game_id"),
        )
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id"))
        .addColumn("game", "text", (c) => c.notNull())
        .addColumn("seat", "integer", (c) => c.notNull())
        .addColumn("side", "integer", (c) => c.notNull())
        .addColumn("outcome", "text", (c) => c.notNull())
        .addColumn("net", "bigint", (c) => c.notNull())
        .addColumn("ended_at", "bigint", (c) => c.notNull())
        .addPrimaryKeyConstraint("game_results_pk", ["game_id", "user_id"])
        .execute();
      await db.schema
        .createIndex("game_results_user_ended")
        .on("game_results")
        .columns(["user_id", "ended_at"])
        .execute();

      await db.schema
        .createTable("account_lines")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("kind", "text", (c) => c.notNull())
        .addColumn("from_id", "text", (c) => c.notNull().references("users.id"))
        .addColumn("to_id", "text", (c) => c.notNull().references("users.id"))
        .addColumn("amount", "bigint", (c) => c.notNull())
        .addColumn("game_id", "text", (c) => c.references("games.id"))
        .addColumn("table_id", "text", (c) => c.references("tables.id"))
        .addColumn("marked_by", "text", (c) => c.references("users.id"))
        .addColumn("at", "bigint", (c) => c.notNull())
        .execute();
      // One line per game from one person to another. A payment has no
      // game, and rows with no game do not count for this rule.
      await db.schema
        .createIndex("account_lines_game_pair")
        .unique()
        .on("account_lines")
        .columns(["game_id", "from_id", "to_id"])
        .execute();
      await db.schema
        .createIndex("account_lines_from")
        .on("account_lines")
        .column("from_id")
        .execute();
      await db.schema
        .createIndex("account_lines_to")
        .on("account_lines")
        .column("to_id")
        .execute();

      await db.schema
        .createTable("poker_visits")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("table_id", "text", (c) =>
          c.notNull().references("tables.id"),
        )
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id"))
        .addColumn("buy_ins", "integer", (c) => c.notNull())
        .addColumn("bought_in", "bigint", (c) => c.notNull())
        .addColumn("left_with", "bigint", (c) => c.notNull())
        .addColumn("left_at", "bigint", (c) => c.notNull())
        .execute();
      await db.schema
        .createIndex("poker_visits_user_left")
        .on("poker_visits")
        .columns(["user_id", "left_at"])
        .execute();
    },
  },

  "008_chips": {
    async up(db: Kysely<unknown>) {
      // Chips stay with the seat from hand to hand.
      for (const [column, type] of [
        ["chips", "bigint"],
        ["buy_ins", "integer"],
        ["bought_in", "bigint"],
      ] as const) {
        await db.schema
          .alterTable("table_seats")
          .addColumn(column, type)
          .execute();
      }
      await db.schema.alterTable("tables").addColumn("sheet", "text").execute();
    },
  },

  "009_chip_value": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("tables")
        .addColumn("chip_value", "bigint")
        .execute();
    },
  },

  "010_leavers": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .alterTable("tables")
        .addColumn("leavers", "text")
        .execute();
    },
  },

  "011_table_records": {
    async up(db: Kysely<unknown>) {
      // One row per closed table that was settled. The primary key makes
      // sure that no table is settled twice.
      await db.schema
        .createTable("table_records")
        .addColumn("table_id", "text", (c) =>
          c.primaryKey().references("tables.id"),
        )
        .addColumn("recorded_at", "bigint", (c) => c.notNull())
        .execute();
      // One line per table from one person to another, for the lines
      // that come from a whole table.
      await db.schema
        .createIndex("account_lines_table_pair")
        .unique()
        .on("account_lines")
        .columns(["table_id", "from_id", "to_id"])
        .where(sql.ref("kind"), "=", "table")
        .execute();
    },
  },

  "012_invite_asks": {
    async up(db: Kysely<unknown>) {
      // The ended logins of guests whose table closed, kept for a day.
      await db.schema
        .createTable("guest_goodbyes")
        .addColumn("token_hash", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("table_id", "text", (c) => c.notNull())
        .addColumn("expires_at", "bigint", (c) => c.notNull())
        .execute();
      // Who asked which host for an invite, and when. One row per pair.
      await db.schema
        .createTable("invite_asks")
        .addColumn("guest_user_id", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("host_id", "text", (c) =>
          c.notNull().references("users.id").onDelete("cascade"),
        )
        .addColumn("table_id", "text", (c) => c.notNull())
        .addColumn("asked_at", "bigint", (c) => c.notNull())
        .addPrimaryKeyConstraint("invite_asks_pair", [
          "guest_user_id",
          "host_id",
        ])
        .execute();
    },
  },

  "013_invite_limit": {
    async up(db: Kysely<unknown>) {
      // The number of invites of one member alone. Empty for everyone
      // at first: the number of the site holds.
      await db.schema
        .alterTable("users")
        .addColumn("invite_limit", "integer")
        .execute();
    },
  },

  "014_invite_rounds": {
    async up(db: Kysely<unknown>) {
      // The admin can renew the invites of a member: the count starts
      // again from zero. Each renew begins a new round, and only the
      // invites of the round a member is in count. Everything from
      // before is round 0.
      await db.schema
        .alterTable("users")
        .addColumn("invite_round", "integer", (c) => c.notNull().defaultTo(0))
        .execute();
      await db.schema
        .alterTable("users")
        .addColumn("invites_renewed_at", "bigint")
        .execute();
      await db.schema
        .alterTable("users")
        .addColumn("invited_in_round", "integer", (c) =>
          c.notNull().defaultTo(0),
        )
        .execute();
      await db.schema
        .alterTable("invites")
        .addColumn("invite_round", "integer", (c) => c.notNull().defaultTo(0))
        .execute();
    },
  },

  "015_preferences": {
    async up(db: Kysely<unknown>) {
      // The switches of a person for their own page. Empty for everyone
      // at first: the starting values hold.
      await db.schema
        .alterTable("users")
        .addColumn("preferences", "text")
        .execute();
    },
  },
};

/**
 * Bring the database up to date. Safe to run at every start.
 *
 * With `upTo`, stop after the step of that name. Tests use it to build a
 * database as it was before a later step.
 */
export async function migrate(db: Db, upTo?: string): Promise<void> {
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
  });
  const { error } =
    upTo === undefined
      ? await migrator.migrateToLatest()
      : await migrator.migrateTo(upTo);
  if (error) throw error;
}
