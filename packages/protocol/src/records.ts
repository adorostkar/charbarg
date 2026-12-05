import { z } from "zod";
import { Id, PublicUser, Timestamp } from "./common.ts";
import { GAME_IDS, GAME_RULES, GameId } from "./games.ts";
import { Amount } from "./tables.ts";

/*
 * Who owes whom. No real money moves on the site: these are only
 * records. All amounts are whole numbers of the smallest unit of the site
 * currency. When the admin changes the currency, old amounts stay as
 * they are.
 */

/** A person in the records. */
export const Person = PublicUser.extend({
  /**
   * `true` for a guest: a person with no account, who came in by a table
   * invite. If the guest signs up later, the same id is a member.
   */
  guest: z.boolean(),
});
export type Person = z.infer<typeof Person>;

/** An amount of money above zero. */
export const PositiveAmount = z.int().positive();

/** An amount of money that can be below zero. */
export const SignedAmount = z.int();

/** `from` owes `amount` to `to`. */
export const Debt = z.object({
  from: Person,
  to: Person,
  amount: PositiveAmount,
});
export type Debt = z.infer<typeof Debt>;

/** My account with one person, in short. */
export const AccountSummary = z.object({
  user: Person,
  /**
   * Above zero: they owe me this much. Below zero: I owe them. Zero: we
   * are even. It is the sum of the `amount` of all lines of the account.
   */
  balance: SignedAmount,
  /**
   * How many games are in this account. A poker table that was settled
   * counts as one.
   */
  games: z.int().nonnegative(),
  /** When the newest line of the account was added. */
  lastAt: Timestamp,
});
export type AccountSummary = z.infer<typeof AccountSummary>;

/** My accounts: the box in the lobby and the top of the full page. */
export const AccountsResponse = z.object({
  /** The sum of the accounts where someone owes me. */
  owedToMe: z.int().nonnegative(),
  /** The sum of the accounts where I owe someone. */
  iOwe: z.int().nonnegative(),
  /** `owedToMe` minus `iOwe`. */
  net: SignedAmount,
  /** One account per person I played with for a stake. Newest first. */
  accounts: z.array(AccountSummary),
  /**
   * Who owes whom among everyone else, one line per two people who are
   * not even. Always empty for a guest: a guest sees only their own
   * accounts.
   */
  others: z.array(Debt),
});
export type AccountsResponse = z.infer<typeof AccountsResponse>;

/**
 * One line of my account with a person.
 *
 * `amount` has a sign, as seen by me. Above zero moves the account my
 * way: they owe me more, or I owe them less. Below zero moves it their
 * way.
 * - `game`: above zero if I won the stake from them, below if I lost it.
 * - `table`: a poker table that was settled when it closed. Above zero
 *   if they owe me from it, below if I owe them.
 * - `payment`: below zero if they paid me, above zero if I paid them.
 */
export const AccountLine = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("game"),
    id: Id,
    /** When the game ended. */
    at: Timestamp,
    amount: SignedAmount,
    gameId: Id,
    game: GameId,
    tableName: z.string(),
  }),
  z.object({
    kind: z.literal("table"),
    id: Id,
    /** When the table closed. */
    at: Timestamp,
    amount: SignedAmount,
    /** Give it to `getTableAccounts` to see the whole table. */
    tableId: Id,
    game: GameId,
    tableName: z.string(),
  }),
  z.object({
    kind: z.literal("payment"),
    id: Id,
    /** When it was marked as paid. */
    at: Timestamp,
    amount: SignedAmount,
    /** The person who marked it: always the one who was owed. */
    markedBy: Person,
  }),
]);
export type AccountLine = z.infer<typeof AccountLine>;

/** My account with one person, with everything behind the amount. */
export const AccountResponse = z.object({
  user: Person,
  /** As in `AccountSummary`. */
  balance: SignedAmount,
  /** The games and payments, newest first. */
  lines: z.array(AccountLine),
});
export type AccountResponse = z.infer<typeof AccountResponse>;

/**
 * Mark that the person paid me. Only the person who is owed can do this.
 * The amount may be a part of what is owed: the rest stays open. More
 * than is owed is refused with `more_than_owed`.
 */
export const MarkPaidRequest = z.object({ amount: PositiveAmount });
export type MarkPaidRequest = z.infer<typeof MarkPaidRequest>;

/**
 * What one game added to who owes whom: the slip at the end of a match,
 * or when a player left.
 */
export const GameAccountsResponse = z.object({
  gameId: Id,
  game: GameId,
  tableName: z.string(),
  /** The stake per player of this game. */
  stake: Amount,
  /** Why the game is over, as in the `gameOver` message. */
  reason: z.enum(["finished", "player_left", "table_closed"]),
  /**
   * The player who left, when the game ended because of that. `null`
   * otherwise.
   */
  leftBy: Person.nullable(),
  /** Empty if the game added nothing. */
  lines: z.array(Debt),
});
export type GameAccountsResponse = z.infer<typeof GameAccountsResponse>;

/** One person at a poker table that closed. */
export const TablePlayer = z.object({
  user: Person,
  /** How many times they bought in, over all their stays. */
  buyIns: z.int().nonnegative(),
  /** All their buy-ins together. */
  boughtIn: z.int().nonnegative(),
  /** What their chips were worth when they left, over all their stays. */
  leftWith: z.int().nonnegative(),
  /** `leftWith` minus `boughtIn`: what they won or lost at the table. */
  net: SignedAmount,
  /**
   * What `lines` give them (above zero) or cost them (below). It is the
   * same as `net` when no bot played. When bots won or lost, it is
   * smaller: only what people lost to people is owed.
   */
  settled: SignedAmount,
});
export type TablePlayer = z.infer<typeof TablePlayer>;

/**
 * What one poker table added to who owes whom. A poker table is settled
 * once, when it closes: the gains and losses of its people become the
 * fewest payments. Before that, this call answers `not_found`.
 */
export const TableAccountsResponse = z.object({
  tableId: Id,
  game: GameId,
  tableName: z.string(),
  closedAt: Timestamp,
  /**
   * What one chip was worth, as in `TableInfo`. 0 for play chips: then
   * all amounts are 0 and there are no lines.
   */
  chipValue: z.int().nonnegative().nullable(),
  /** Everyone who played, the one who won the most first. No bots. */
  players: z.array(TablePlayer),
  /** Who owes whom from this table. The largest amount first. */
  lines: z.array(Debt),
});
export type TableAccountsResponse = z.infer<typeof TableAccountsResponse>;

/*
 * Game history.
 */

/** What a game was for one person. `even`: neither won nor lost. */
export const Outcome = z.enum(["won", "lost", "even"]);
export type Outcome = z.infer<typeof Outcome>;

/** One seat of a match in the history. */
export const HistoryPlayer = z.object({
  /**
   * The person the seat belonged to. `null` for a bot that held the seat
   * from the start.
   */
  user: Person.nullable(),
  /** Partners have the same side. */
  side: z.int().nonnegative(),
  /**
   * Who played the seat at the end.
   * - `person`: the person.
   * - `bot`: a bot, from the start or for a person who left.
   * - `nobody`: the person left a table with no bots.
   */
  playedBy: z.enum(["person", "bot", "nobody"]),
});
export type HistoryPlayer = z.infer<typeof HistoryPlayer>;

/**
 * One game of mine that is over.
 * - `match`: a match of Hokm, Shelem, Spades or Charbarg that counts as
 *   played: it was played to its end, or a player left it.
 * - `poker`: one stay at a poker table, from sitting down to leaving.
 *
 * Rounds of 21 are in the stats, and not in this list.
 */
export const HistoryGame = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("match"),
    /** The id of the game. */
    id: Id,
    game: GameId,
    tableName: z.string(),
    endedAt: Timestamp,
    outcome: Outcome,
    /** The money this game gave me (above zero) or cost me (below). */
    net: SignedAmount,
    /** The stake per player. 0 for a game with no stake. */
    stake: Amount,
    /** `player_left`: the match ended because a player left. */
    reason: z.enum(["finished", "player_left"]),
    /** My side. */
    side: z.int().nonnegative(),
    /**
     * The final score of each side: `score[side]`. `null` if the match
     * was not played to its end.
     */
    score: z.array(z.number()).nullable(),
    /** Everyone in the match, in the order of play. I am one of them. */
    players: z.array(HistoryPlayer),
  }),
  z.object({
    kind: z.literal("poker"),
    /** The id of the stay. */
    id: Id,
    game: z.literal("poker"),
    tableName: z.string(),
    /** When I left the table, or the table closed. */
    endedAt: Timestamp,
    /** `won` if I left with more than I bought in for. */
    outcome: Outcome,
    /** `leftWith` minus `boughtIn`. */
    net: SignedAmount,
    /** How many times I bought in. */
    buyIns: z.int().nonnegative(),
    /** All my buy-ins together. */
    boughtIn: z.int().nonnegative(),
    /** What my chips were worth when I left. */
    leftWith: z.int().nonnegative(),
  }),
]);
export type HistoryGame = z.infer<typeof HistoryGame>;

export const HistoryResponse = z.object({
  /** Newest first. */
  games: z.array(HistoryGame),
  /**
   * Where the older games start, or `null` if these were the oldest.
   * Give it to `getHistoryBefore` to get the next part of the list.
   */
  next: z.string().nullable(),
});
export type HistoryResponse = z.infer<typeof HistoryResponse>;

/*
 * Stats and the leaderboard.
 *
 * What counts as one played game:
 * - Hokm, Shelem, Spades, Charbarg: one match that was played to its end,
 *   or that ended because a player left. Then the one who left lost, the
 *   other side won, and the partner neither won nor lost. A match that
 *   ended because the table closed does not count.
 * - Poker: one stay at a table. Won means: left with more than bought in.
 * - 21: one round in which chips were won or lost.
 */

/** The numbers of one person, for one game or for several together. */
export const Totals = z.object({
  played: z.int().nonnegative(),
  won: z.int().nonnegative(),
  /** `played` minus `won` minus the games that were neither. */
  lost: z.int().nonnegative(),
  /** The money won (above zero) or lost (below) in total. 0 for 21. */
  net: SignedAmount,
});
export type Totals = z.infer<typeof Totals>;

/** The numbers per game. A game that was never played is not in it. */
export const GameTotals = z.partialRecord(GameId, Totals);
export type GameTotals = z.infer<typeof GameTotals>;

/** My own numbers. */
export const StatsResponse = z.object({
  games: GameTotals,
  /**
   * The partner I won the most matches with, and how many matches we
   * played together. `null` if I never won with a partner.
   */
  bestPartner: z
    .object({
      user: Person,
      played: z.int().positive(),
      won: z.int().positive(),
    })
    .nullable(),
});
export type StatsResponse = z.infer<typeof StatsResponse>;

/** The games of the leaderboard: all games with a stake. 21 is not one. */
export const LEADERBOARD_GAMES: readonly GameId[] = GAME_IDS.filter(
  (game) => GAME_RULES[game].stake !== "none",
);

/** One game of the leaderboard, or `all` for all of them together. */
export const LeaderboardFilter = z
  .union([z.literal("all"), GameId])
  .refine((game) => game === "all" || LEADERBOARD_GAMES.includes(game), {
    message: "this game is not on the leaderboard",
  });
export type LeaderboardFilter = z.infer<typeof LeaderboardFilter>;

export const LeaderboardRow = z.object({
  /** 1 for the first place. */
  rank: z.int().positive(),
  user: PublicUser,
  totals: Totals,
});
export type LeaderboardRow = z.infer<typeof LeaderboardRow>;

/**
 * The leaderboard of the members. Guests are not on it. It is sorted by
 * wins. With the same wins, the better share of wins is first.
 */
export const LeaderboardResponse = z.object({
  game: LeaderboardFilter,
  /** The first ten. */
  rows: z.array(LeaderboardRow),
  /**
   * My own row, also when I am not among the first ten. `null` if I have
   * not played such a game.
   */
  you: LeaderboardRow.nullable(),
  /** How many members have played such a game. */
  players: z.int().nonnegative(),
  /** How many members the site has. */
  memberCount: z.int().nonnegative(),
});
export type LeaderboardResponse = z.infer<typeof LeaderboardResponse>;
