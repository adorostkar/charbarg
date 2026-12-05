import { z } from "zod";
import { Email, Id, Locale, PublicUser, Timestamp } from "./common.ts";
import { GAME_RULES, GameId, seatRange } from "./games.ts";

/** `open`: every member may see and join. `private`: only invited people. */
export const TableVisibility = z.enum(["open", "private"]);
export type TableVisibility = z.infer<typeof TableVisibility>;

/**
 * - `waiting`: no game is in play. People sit down and the host starts.
 * - `playing`: a game is in play.
 * - `closed`: the table is gone. This is the last message about it.
 */
export const TableStatus = z.enum(["waiting", "playing", "closed"]);
export type TableStatus = z.infer<typeof TableStatus>;

/** The timer the new-table form offers. */
export const DEFAULT_TURN_SECONDS = 20;

/** Seconds for one turn, or `null` for no timer. */
export const TurnSeconds = z.int().min(5).max(300).nullable();

/** An amount of money in the smallest unit of the site currency. */
export const Amount = z.int().min(0).max(1_000_000_000);

export const TableName = z.string().trim().min(1).max(40);

/**
 * The settings of one game, such as the blinds in poker. This package does
 * not know them: they are plain JSON, and their real type is the `options`
 * of the game in `@charbarg/engine`. The server checks them against the
 * game when the table is opened. A game with no settings has `{}`.
 */
export const GameOptions = z.record(z.string(), z.json());
export type GameOptions = z.infer<typeof GameOptions>;

/** What the new-table form sends. `GAME_RULES` says what each game allows. */
export const CreateTableRequest = z
  .object({
    game: GameId,
    /** One of the variants of the game, or `null` if it has none. */
    variant: z.string().max(40).nullable(),
    name: TableName,
    visibility: TableVisibility,
    /** Bots fill empty seats and take over when a player leaves. */
    botsAllowed: z.boolean(),
    voice: z.boolean(),
    turnSeconds: TurnSeconds,
    /** The stake per match or the buy-in. It may be 0. */
    stake: Amount,
    /** The settings of this game. Send `{}` if the game has none. */
    options: GameOptions,
    /**
     * How many seats the table has, for a game that can have more or
     * fewer: see `seatRange`. Leave it out to get the most seats.
     */
    seats: z.int().min(1).max(9).optional(),
  })
  .superRefine((table, ctx) => {
    const rules = GAME_RULES[table.game];
    const variantOk =
      rules.variants.length === 0
        ? table.variant === null
        : table.variant !== null && rules.variants.includes(table.variant);
    if (!variantOk) {
      ctx.addIssue({
        code: "custom",
        path: ["variant"],
        message: "not a variant of this game",
      });
    }
    if (table.seats !== undefined && variantOk) {
      const range = seatRange(table.game, table.variant);
      if (table.seats < range.min || table.seats > range.max) {
        ctx.addIssue({
          code: "custom",
          path: ["seats"],
          message: "this game cannot have this many seats",
        });
      }
    }
    if (!rules.bots && table.botsAllowed) {
      ctx.addIssue({
        code: "custom",
        path: ["botsAllowed"],
        message: "this game has no bots",
      });
    }
    if (rules.stake === "none" && table.stake !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["stake"],
        message: "this game has no stake",
      });
    }
  });
export type CreateTableRequest = z.infer<typeof CreateTableRequest>;

/** One seat of a table. */
export const SeatInfo = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("empty") }),
  z.object({
    kind: z.literal("person"),
    user: PublicUser,
    guest: z.boolean(),
    /** `false` while the person has no open connection to the table. */
    connected: z.boolean(),
  }),
  z.object({
    kind: z.literal("bot"),
    /**
     * The person who left this seat during the game. Only this person may
     * take the seat back. `null` for a bot that filled an empty seat.
     */
    standsInFor: PublicUser.nullable(),
  }),
]);
export type SeatInfo = z.infer<typeof SeatInfo>;

/** A table, as one person sees it. Used in the lobby and at the table. */
export const TableInfo = z.object({
  id: Id,
  game: GameId,
  variant: z.string().nullable(),
  name: z.string(),
  /** The person who opened the table. */
  host: PublicUser,
  visibility: TableVisibility,
  botsAllowed: z.boolean(),
  voice: z.boolean(),
  turnSeconds: TurnSeconds,
  stake: Amount,
  /** The settings of the game, as the host chose them. */
  options: GameOptions,
  status: TableStatus,
  /** One entry per seat. The index is the seat number. */
  seats: z.array(SeatInfo),
  /** People with an open connection to the table who are not seated. */
  watchers: z.array(PublicUser),
  createdAt: Timestamp,
  /** What the person who asked is and may do at this table. */
  you: z.object({
    /** My seat number, or `null` if I am not seated. */
    seat: z.int().nonnegative().nullable(),
    isHost: z.boolean(),
    canSit: z.boolean(),
    canStart: z.boolean(),
    canInvite: z.boolean(),
  }),
});
export type TableInfo = z.infer<typeof TableInfo>;

/**
 * The part of a table that is the same for everyone who may see it. It
 * holds names, never an email address.
 */
export const TablePublic = TableInfo.omit({ you: true });
export type TablePublic = z.infer<typeof TablePublic>;

export const TablesResponse = z.object({ tables: z.array(TableInfo) });
export type TablesResponse = z.infer<typeof TablesResponse>;

export const TableResponse = z.object({ table: TableInfo });
export type TableResponse = z.infer<typeof TableResponse>;

export const SitRequest = z.object({
  /** The seat I want. Leave it out to get the first free seat. */
  seat: z.int().nonnegative().optional(),
});
export type SitRequest = z.infer<typeof SitRequest>;

/**
 * Invite someone to a table by email. A member gets a link to the table.
 * A person with no account gets a link that lets them in as a guest.
 */
export const TableInviteRequest = z.object({
  email: Email,
  /** The language of a guest's email. A member gets their own language. */
  locale: Locale.optional(),
});
export type TableInviteRequest = z.infer<typeof TableInviteRequest>;
