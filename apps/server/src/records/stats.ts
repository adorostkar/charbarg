import {
  type GameId,
  type GameTotals,
  LEADERBOARD_GAMES,
  type LeaderboardFilter,
  type LeaderboardResponse,
  type LeaderboardRow,
  type StatsResponse,
  type Totals,
} from "@charbarg/protocol";
import { sql } from "kysely";
import type { Db, UserRow } from "../db/schema.ts";
import { people } from "./people.ts";

/** How many members the leaderboard shows. */
export const LEADERBOARD_ROWS = 10;

const nothing = (): Totals => ({ played: 0, won: 0, lost: 0, net: 0 });

/** Add games of one outcome to the numbers of a person. */
function count(
  totals: Totals,
  outcome: "won" | "lost" | "even",
  games: number,
  net: number,
): void {
  totals.played += games;
  if (outcome === "won") totals.won += games;
  if (outcome === "lost") totals.lost += games;
  totals.net += net;
}

/**
 * The stays at poker tables, added up per person. A stay is won if the
 * person left with more than they bought in for.
 */
function pokerSums(db: Db) {
  return db
    .selectFrom("poker_visits")
    .select((eb) => [
      "poker_visits.user_id",
      eb.fn.countAll<number>().as("played"),
      sql<number>`cast(sum(case when left_with > bought_in then 1 else 0 end) as bigint)`.as(
        "won",
      ),
      sql<number>`cast(sum(case when left_with < bought_in then 1 else 0 end) as bigint)`.as(
        "lost",
      ),
      sql<number>`cast(sum(left_with - bought_in) as bigint)`.as("net"),
    ])
    .groupBy("poker_visits.user_id");
}

/** The numbers of one person per game, and their best partner. */
export async function getStats(db: Db, me: UserRow): Promise<StatsResponse> {
  const games: GameTotals = {};
  const of = (game: GameId) => (games[game] ??= nothing());

  const results = await db
    .selectFrom("game_results")
    .select((eb) => [
      "game",
      "outcome",
      eb.fn.countAll<number>().as("games"),
      sql<number>`cast(sum(${eb.ref("net")}) as bigint)`.as("net"),
    ])
    .where("user_id", "=", me.id)
    .groupBy(["game", "outcome"])
    .execute();
  for (const row of results) {
    count(of(row.game), row.outcome, Number(row.games), Number(row.net));
  }
  const poker = await pokerSums(db)
    .where("poker_visits.user_id", "=", me.id)
    .executeTakeFirst();
  if (poker) {
    of("poker").played += Number(poker.played);
    of("poker").won += Number(poker.won);
    of("poker").lost += Number(poker.lost);
    of("poker").net += Number(poker.net);
  }

  // The people who were on my side in a game, with how often and how
  // many of those games we won.
  const partners = await db
    .selectFrom("game_results as mine")
    .innerJoin("game_results as theirs", (join) =>
      join
        .onRef("theirs.game_id", "=", "mine.game_id")
        .onRef("theirs.side", "=", "mine.side")
        .onRef("theirs.user_id", "!=", "mine.user_id"),
    )
    .select((eb) => [
      "theirs.user_id",
      eb.fn.countAll<number>().as("played"),
      sql<number>`cast(sum(case when mine.outcome = 'won' then 1 else 0 end) as bigint)`.as(
        "won",
      ),
    ])
    .where("mine.user_id", "=", me.id)
    .groupBy("theirs.user_id")
    .execute();
  const person = await people(
    db,
    partners.map((partner) => partner.user_id),
  );
  const [best] = partners
    .map((partner) => ({
      user: person.get(partner.user_id)!,
      played: Number(partner.played),
      won: Number(partner.won),
    }))
    .filter((partner) => partner.won > 0)
    .sort(
      (a, b) =>
        b.won - a.won ||
        a.played - b.played ||
        a.user.name.localeCompare(b.user.name) ||
        a.user.id.localeCompare(b.user.id),
    );
  return { games, bestPartner: best ?? null };
}

/**
 * The leaderboard of the members for one game, or for all games with a
 * stake together. Guests are not on it.
 *
 * It is sorted by wins. With the same wins, the better share of wins is
 * first, then the one with more money won.
 */
export async function getLeaderboard(
  db: Db,
  me: UserRow,
  filter: LeaderboardFilter,
): Promise<LeaderboardResponse> {
  const wanted = filter === "all" ? LEADERBOARD_GAMES : [filter];
  const totals = new Map<string, Totals>();
  const of = (userId: string) => {
    const mine = totals.get(userId) ?? nothing();
    totals.set(userId, mine);
    return mine;
  };

  const matches = wanted.filter((game) => game !== "poker");
  if (matches.length > 0) {
    const rows = await db
      .selectFrom("game_results")
      .innerJoin("users", "users.id", "game_results.user_id")
      .select((eb) => [
        "game_results.user_id",
        "game_results.outcome",
        eb.fn.countAll<number>().as("games"),
        sql<number>`cast(sum(${eb.ref("game_results.net")}) as bigint)`.as(
          "net",
        ),
      ])
      .where("users.role", "!=", "guest")
      .where("game_results.game", "in", matches)
      .groupBy(["game_results.user_id", "game_results.outcome"])
      .execute();
    for (const row of rows) {
      count(of(row.user_id), row.outcome, Number(row.games), Number(row.net));
    }
  }
  if (wanted.includes("poker")) {
    const rows = await pokerSums(db)
      .innerJoin("users", "users.id", "poker_visits.user_id")
      .where("users.role", "!=", "guest")
      .execute();
    for (const row of rows) {
      const mine = of(row.user_id);
      mine.played += Number(row.played);
      mine.won += Number(row.won);
      mine.lost += Number(row.lost);
      mine.net += Number(row.net);
    }
  }

  const person = await people(db, [...totals.keys()]);
  const share = (t: Totals) => (t.played > 0 ? t.won / t.played : 0);
  const rows: LeaderboardRow[] = [...totals]
    .map(([id, mine]) => ({ user: person.get(id)!, totals: mine }))
    .sort(
      (a, b) =>
        b.totals.won - a.totals.won ||
        share(b.totals) - share(a.totals) ||
        b.totals.net - a.totals.net ||
        a.user.name.localeCompare(b.user.name) ||
        a.user.id.localeCompare(b.user.id),
    )
    .map(({ user, totals: mine }, index) => ({
      rank: index + 1,
      user: { id: user.id, name: user.name },
      totals: mine,
    }));

  const { members } = await db
    .selectFrom("users")
    .select((eb) => eb.fn.countAll<number>().as("members"))
    .where("role", "!=", "guest")
    .executeTakeFirstOrThrow();
  return {
    game: filter,
    rows: rows.slice(0, LEADERBOARD_ROWS),
    you: rows.find((row) => row.user.id === me.id) ?? null,
    players: rows.length,
    memberCount: Number(members),
  };
}
