import { z } from "zod";

/** The two languages of the site. */
export const LOCALES = ["en", "fa"] as const;
export const Locale = z.enum(LOCALES);
export type Locale = z.infer<typeof Locale>;

/** An id made by the server. Treat it as an opaque text. */
export const Id = z.string().min(1).max(64);
export type Id = z.infer<typeof Id>;

/** An email address. It is trimmed and made lower case. */
export const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export type Email = z.infer<typeof Email>;

/**
 * The marks that turn the direction of the text around them: the
 * embeddings and overrides (U+202A to U+202E) and the isolates (U+2066
 * to U+2069). With them a name can show its letters in another order
 * than it holds them, or turn the text after it. A name needs none of
 * them. The joiner of Persian (U+200C) is not one of them.
 */
export const DIRECTION_MARKS = /[\u202A-\u202E\u2066-\u2069]/g;

/**
 * A short text of one line that people choose and others read: a name.
 * It holds no line break and no other control character, so it cannot
 * add lines of its own to a mail or a page. Direction marks are taken
 * out, and spaces at both ends are cut off, before the rest is
 * checked.
 */
export const oneLine = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(DIRECTION_MARKS, "").trim())
    .pipe(
      z
        .string()
        .min(1)
        .max(max)
        .regex(/^[^\p{Cc}\u2028\u2029]*$/u, "must be one line of plain text"),
    );

/** The name a person shows to others. */
export const DisplayName = oneLine(40);
export type DisplayName = z.infer<typeof DisplayName>;

export const PASSWORD_MIN_LENGTH = 8;
/** A new password. A login accepts any text, so old passwords keep working. */
export const NewPassword = z.string().min(PASSWORD_MIN_LENGTH).max(200);

/** The secret part of a link from an email. */
export const Token = z.string().min(16).max(200);

/** A moment in time: milliseconds since 1970 (as `Date.now()` gives). */
export const Timestamp = z.int().nonnegative();
export type Timestamp = z.infer<typeof Timestamp>;

/** A person, as others may see them. */
export const PublicUser = z.object({ id: Id, name: z.string() });
export type PublicUser = z.infer<typeof PublicUser>;

/** A reply with nothing in it. */
export const Empty = z.object({});
export type Empty = z.infer<typeof Empty>;

/**
 * Every reason the server can refuse something. The web app shows its own
 * text for each code, in the language of the user.
 */
export const ERROR_CODES = [
  /** The request does not have the right shape. */
  "bad_request",
  /** Not logged in. */
  "unauthorized",
  /** Logged in, but not allowed to do this. */
  "forbidden",
  /** No such thing, or you may not know that it exists. */
  "not_found",
  /** Too many tries. Wait and try again. */
  "rate_limited",
  /** Wrong email or password. */
  "invalid_credentials",
  /**
   * The current password is not right. Only `changePassword` gives it:
   * the person is logged in, and stays logged in.
   */
  "wrong_password",
  /** The link is wrong, too old, or was used before. */
  "invalid_token",
  /** You have no invites left. */
  "invite_limit_reached",
  /** This email already has an account. */
  "already_member",
  /** This email already has an open invite. */
  "already_invited",
  /**
   * Another person has this name: a member, or a guest who is at a
   * table now. Names are compared without regard to capital letters.
   * Sign-up, a guest who comes in, and a change of name can get it.
   */
  "name_taken",
  /** You already sit at another table. */
  "already_seated",
  /** Someone else has this seat. */
  "seat_taken",
  /** No seat is free. */
  "table_full",
  /** The table is closed. */
  "table_closed",
  /** This cannot be done while a game is in play. */
  "game_in_progress",
  /** Not enough players to start. */
  "not_enough_players",
  /** You must sit at the table to do this. */
  "not_seated",
  /** This server cannot host this game yet. */
  "game_unavailable",
  /** The rules do not allow this action now. */
  "illegal_action",
  /** The game moved on before this action arrived. */
  "stale_action",
  /** This is more than this person owes you. Nothing was marked as paid. */
  "more_than_owed",
  /** The email could not be sent. Nothing was saved. Try again later. */
  "mail_failed",
  /** Something broke on the server. */
  "internal",
] as const;
export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** The body of every HTTP reply that is not a success. */
export const ApiError = z.object({
  error: z.object({
    code: ErrorCode,
    /** Plain English, for developers and logs. Do not show it to users. */
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;
