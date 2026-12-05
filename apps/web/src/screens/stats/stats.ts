import { GAME_RULES, type GameId, type PublicUser } from "@charbarg/protocol";
import { dateLocale, type Lang } from "../../i18n/format.ts";
import type { MessageKey } from "../../i18n/messages.ts";

/*
 * The shapes of the stats page. They are not in the protocol yet.
 * Money is in the smallest unit of the site currency.
 */

/** Matches of one game: how many played, how many won, and the money. */
export interface Totals {
  played: number;
  won: number;
  /** Money won (plus) or lost (minus) in total. */
  net: number;
}

export type GameTotals = Partial<Record<GameId, Totals>>;

/** One member on the leaderboard, with their numbers per game. */
export interface PlayerStats {
  user: PublicUser;
  games: GameTotals;
}

/** One finished game of mine. */
export interface RecentGame {
  id: string;
  game: GameId;
  tableName: string;
  endedAt: number;
  won: boolean;
  /** The final score, mine first. `null` for a game with no such score. */
  score: readonly [number, number] | null;
  partner: PublicUser | null;
  opponents: readonly PublicUser[];
  /** Poker: what I sat down with and what I left with. */
  chips: { in: number; out: number } | null;
  net: number;
}

export interface StatsData {
  /** My numbers per game. For a game with no stake, `net` is 0. */
  mine: GameTotals;
  /** The most active members. */
  players: readonly PlayerStats[];
  /** How many members the site has. */
  memberCount: number;
  /** My last games, newest first. */
  recent: readonly RecentGame[];
  bestPartner: { user: PublicUser; won: number; played: number } | null;
}

/** The stats of a site where no game is finished yet. */
export const NO_STATS: StatsData = {
  mine: {},
  players: [],
  memberCount: 0,
  recent: [],
  bestPartner: null,
};

/** A game with a stake counts for money and for the leaderboard. 21 does not. */
export function hasStake(game: GameId): boolean {
  return GAME_RULES[game].stake !== "none";
}

const NOTHING: Totals = { played: 0, won: 0, net: 0 };

/** The sum over the games with a stake. */
export function sumTotals(
  totals: GameTotals,
  games: readonly GameId[],
): Totals {
  return games.filter(hasStake).reduce((sum, game) => {
    const one = totals[game] ?? NOTHING;
    return {
      played: sum.played + one.played,
      won: sum.won + one.won,
      net: sum.net + one.net,
    };
  }, NOTHING);
}

export interface BoardRow {
  user: PublicUser;
  totals: Totals;
}

/**
 * The leaderboard for one game, or for all games with a stake.
 * It is sorted by wins. With the same wins, the better win rate is first.
 */
export function leaderboard(
  players: readonly PlayerStats[],
  filter: "all" | GameId,
  games: readonly GameId[],
): BoardRow[] {
  const rate = (t: Totals) => (t.played > 0 ? t.won / t.played : 0);
  return players
    .map((player) => ({
      user: player.user,
      totals:
        filter === "all"
          ? sumTotals(player.games, games)
          : (player.games[filter] ?? NOTHING),
    }))
    .sort(
      (a, b) => b.totals.won - a.totals.won || rate(b.totals) - rate(a.totals),
    );
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * When a game ended, in words: "Yesterday", "3 days ago", "A week ago",
 * "12 days ago", "2 weeks ago". Days are counted up to two weeks, then
 * whole weeks. After five weeks it is the date.
 */
export function agoText(
  endedAt: number,
  now: number,
  lang: Lang,
  t: (key: MessageKey, ...values: (string | number)[]) => string,
): string {
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(endedAt)) / DAY);
  if (days <= 0) return t("ago_today");
  if (days === 1) return t("ago_yesterday");
  if (days === 7) return t("ago_week");
  if (days < 14) return t("ago_days", days);
  if (days < 35) return t("ago_weeks", Math.floor(days / 7));
  return new Intl.DateTimeFormat(dateLocale(lang), {
    dateStyle: "medium",
  }).format(endedAt);
}
