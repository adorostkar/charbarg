import { z } from "zod";
import { Email, Id, Locale, oneLine, PublicUser, Timestamp } from "./common.ts";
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

/**
 * Seconds for one turn, or `null` for no timer. With no timer a turn
 * still ends when a person takes very long: see `idleTurnSeconds` of
 * the site.
 */
export const TurnSeconds = z.int().min(5).max(300).nullable();

/** An amount of money in the smallest unit of the site currency. */
export const Amount = z.int().min(0).max(1_000_000_000);

export const TableName = oneLine(40);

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
/** A number of chips. At a poker table with a buy-in, chips are money. */
export const Chips = z.int().nonnegative();

export const SeatInfo = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("empty") }),
  z.object({
    kind: z.literal("person"),
    user: PublicUser,
    guest: z.boolean(),
    /** `false` while the person has no open connection to the table. */
    connected: z.boolean(),
    /**
     * For a person who is not there: when the seat is given up, on the
     * clock of the server. Until then the seat is kept for them. `null`
     * for a person who is there. It is set when the last connection of
     * the person closes, and taken back when they return.
     */
    keptUntil: Timestamp.nullable(),
    /**
     * The chips of the person at a table of hands (21, poker), as they
     * were after the last hand. During a hand, the view of the game has
     * the chips of the moment. `null` at a table of a game with no chips.
     * A person with 0 chips gets no cards and may buy in again.
     */
    chips: Chips.nullable(),
  }),
  z.object({
    kind: z.literal("bot"),
    /**
     * The person who left this seat during the game. Only this person may
     * take the seat back. `null` for a bot that filled an empty seat.
     */
    standsInFor: PublicUser.nullable(),
    /** As for a person. */
    chips: Chips.nullable(),
  }),
]);
export type SeatInfo = z.infer<typeof SeatInfo>;

/** One line of the score sheet of a table of hands. */
export const SheetPlayer = z.object({
  /**
   * The person. `null` is the line of the bots: all the bots that sat at
   * this table, together.
   */
  user: PublicUser.nullable(),
  /** The seat the person has now. `null` if they left, and for the bots. */
  seat: z.int().nonnegative().nullable(),
  /** How many times they bought in at this table. */
  buyIns: z.int().nonnegative(),
  /** All their buy-ins together, in chips. */
  boughtIn: Chips,
  /** The chips in front of them now. `null` if they left. */
  chips: Chips.nullable(),
  /** The chips they took away when they left, all stays together. */
  leftWith: Chips,
  /**
   * Up or down at this table: `leftWith + chips - boughtIn`. At a poker
   * table the lines add up to 0.
   */
  net: z.int(),
});
export type SheetPlayer = z.infer<typeof SheetPlayer>;

/** One finished hand on the score sheet. */
export const SheetHand = z.object({
  /** 1 for the first hand at this table. */
  number: z.int().positive(),
  gameId: Id,
  endedAt: Timestamp,
  /** The players of the hand, and what each won or lost in chips. */
  results: z.array(
    z.object({
      /** The seat at the table. */
      seat: z.int().nonnegative(),
      /** `null` for a bot. */
      user: PublicUser.nullable(),
      net: z.int(),
    }),
  ),
  /**
   * What the game says about the hand, as plain JSON. For poker: the
   * pots, who won them and with which hand. Its type comes with the game.
   */
  summary: z.json(),
});
export type SheetHand = z.infer<typeof SheetHand>;

/**
 * The score sheet of a table of hands (21, poker). It lives with the
 * table, so a person who comes back gets all of it.
 */
export const TableSheet = z.object({
  /** The people at the table first, by seat. Then those who left. */
  players: z.array(SheetPlayer),
  /** The last hands, oldest first. */
  hands: z.array(SheetHand),
});
export type TableSheet = z.infer<typeof TableSheet>;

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
  /** The score sheet. `null` at a table of a game with no chips. */
  sheet: TableSheet.nullable(),
  /**
   * What one chip is worth at this table, in the smallest unit of the
   * site currency: 100 where one chip is one euro. It turns the chips of
   * the sheet into money. 0 where the chips are play chips, at a poker
   * table with no buy-in. `null` at a table where chips are not money:
   * 21, and every game with no chips. It never changes while the table
   * is open.
   */
  chipValue: Amount.nullable(),
  /**
   * At a table of hands: when the next hand starts. `null` while a hand
   * is in play, while the table waits for the host to start, and at a
   * table of a match game. Compare it with the clock of the server: the
   * `now` of the newest message.
   */
  nextHandAt: Timestamp.nullable(),
  /**
   * Why the table waits though it could not go on by itself, when the
   * seats do not show the reason. `null` in every other case, also
   * when too few players have chips: the page sees that at the seats.
   *
   * - `stack_limit`: a seat holds more chips than a hand can take.
   *   `seats` says which table seats. No hand can start until those
   *   players have left the table; they take their chips with them.
   *   Nobody can start the table until then (`canStart` is false).
   * - `failed`: the next hand could not be started for a fault of the
   *   server. `seats` is empty. The host can start again.
   */
  stopped: z
    .object({
      why: z.enum(["stack_limit", "failed"]),
      seats: z.array(z.int().nonnegative()),
    })
    .nullable(),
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
    /**
     * May I arrange the seats now: `swapSeats` and `shuffleSeats`? Only
     * the host may, at a table of a match game (Hokm, Shelem, Spades,
     * Charbarg), while no match is in play.
     */
    canArrange: z.boolean(),
    /**
     * Someone invited me to this table, and I have not sat down at it
     * since: who, and when. `null` otherwise. It stays until I sit down
     * at the table or the table closes. The lobby shows such a table as
     * "you are invited". See `inviteMembers`.
     */
    invited: z.object({ by: PublicUser, at: Timestamp }).nullable(),
    /**
     * The last time I gave up my seat at this table, if I have not sat
     * down again since. `null` otherwise. It tells a person who comes
     * back what happened: why a bot plays for them, or why their match
     * is over.
     */
    left: z
      .object({
        /** When, on the clock of the server. */
        at: Timestamp,
        /**
         * - `left`: I left the table myself.
         * - `away`: I was not there for too long, and the seat was
         *   given up for me.
         */
        why: z.enum(["left", "away"]),
        /**
         * The game that was in play then, if I played in it. It may
         * still be in play, with a bot or the server on my seat, or it
         * is over: `getGameAccounts` tells how it ended. `null` if no
         * game of mine was in play.
         */
        gameId: Id.nullable(),
      })
      .nullable(),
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
 * Two seats of a table change places: what is on seat `a` goes to seat
 * `b`, and what is on seat `b` goes to seat `a`. With a free seat as
 * one of them, this moves a person to that seat.
 */
export const SwapSeatsRequest = z.object({
  a: z.int().nonnegative(),
  b: z.int().nonnegative(),
});
export type SwapSeatsRequest = z.infer<typeof SwapSeatsRequest>;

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

/** How many members one call of `inviteMembers` may name. */
export const MEMBER_INVITES_PER_CALL = 20;

/**
 * A member who was invited to a table can be invited to the same table
 * again after this many seconds, by anyone.
 */
export const MEMBER_INVITE_AGAIN_SECONDS = 600;

/**
 * A member of the site, as the invite sheet of one table lists them. It
 * holds the name, never the email address.
 */
export const TablePerson = z.object({
  user: PublicUser,
  /** Has the site open right now: the lobby or a table. */
  online: z.boolean(),
  /** Sits at this table. */
  seated: z.boolean(),
  /**
   * Sits at another table now. They can be invited, and must leave
   * that table before they can sit down at this one.
   */
  busy: z.boolean(),
  /**
   * When this person was last invited to this table, if they have not
   * sat down at it since. `null` otherwise.
   */
  invitedAt: Timestamp.nullable(),
  /**
   * Can I invite this person now? `false` for a person who sits at the
   * table, and for one who was invited to it a short time ago: see
   * `MEMBER_INVITE_AGAIN_SECONDS`.
   */
  canInvite: z.boolean(),
});
export type TablePerson = z.infer<typeof TablePerson>;

/**
 * The members I can choose from: every member of the site and the
 * admin, without me and without guests. People who are on the site now
 * come first, then by name.
 */
export const TablePeopleResponse = z.object({ people: z.array(TablePerson) });
export type TablePeopleResponse = z.infer<typeof TablePeopleResponse>;

/** Invite members to a table by choosing them from the list. */
export const InviteMembersRequest = z.object({
  /** The ids of `TablePerson.user`. Each one once. */
  userIds: z.array(Id).min(1).max(MEMBER_INVITES_PER_CALL),
});
export type InviteMembersRequest = z.infer<typeof InviteMembersRequest>;

/**
 * What happened with one invited member.
 * - `told`: they are on the site. Their open pages got the note
 *   (`invited` on the sockets). No email was sent.
 * - `mailed`: they are not on the site. They got the email of a table
 *   invite, in their language.
 * - `mail_failed`: they are not on the site and the email could not be
 *   sent. The invite stands: they see it when they open the site.
 * - `seated`: they sit at this table already. Nothing was sent.
 * - `recent`: they were invited to this table a short time ago. Nothing
 *   was sent again.
 */
export const MemberInviteOutcome = z.enum([
  "told",
  "mailed",
  "mail_failed",
  "seated",
  "recent",
]);
export type MemberInviteOutcome = z.infer<typeof MemberInviteOutcome>;

export const InviteMembersResponse = z.object({
  /** One entry for each member that was named, in the order asked. */
  results: z.array(
    z.object({ user: PublicUser, outcome: MemberInviteOutcome }),
  ),
  /** The list of `listTablePeople` as it is now. */
  people: z.array(TablePerson),
});
export type InviteMembersResponse = z.infer<typeof InviteMembersResponse>;
