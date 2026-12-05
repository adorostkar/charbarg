import {
  GAME_RULES,
  type GameId,
  type GameTotals,
  type HistoryGame,
  type HistoryPlayer,
} from "@charbarg/protocol";
import { dateLocale, type Lang } from "../../i18n/format.ts";
import type { MessageKey } from "../../i18n/messages.ts";

/*
 * What the stats page works out from the answers of the server.
 * Money is in the smallest unit of the site currency.
 */

/** A game with a stake counts for money and for the leaderboard. 21 does not. */
export function hasStake(game: GameId): boolean {
  return GAME_RULES[game].stake !== "none";
}

/** The sum over the games with a stake: the three large numbers. */
export function sumTotals(
  totals: GameTotals,
  games: readonly GameId[],
): { played: number; won: number; net: number } {
  return games.filter(hasStake).reduce(
    (sum, game) => {
      const one = totals[game];
      if (!one) return sum;
      return {
        played: sum.played + one.played,
        won: sum.won + one.won,
        net: sum.net + one.net,
      };
    },
    { played: 0, won: 0, net: 0 },
  );
}

/** The names of a match in the history, as seen by me. */
export interface MatchPeople {
  /** The others on my side. Empty in a game with no partners. */
  partners: string[];
  /** Everyone on another side. */
  opponents: string[];
  /**
   * The match ended because this player left: a name, or `"me"`.
   * `null` for a match played to its end.
   */
  leftBy: string | "me" | null;
}

/**
 * Who I played a match with and against. A bot that held a seat from the
 * start is "Bot"; with more than one, "Bot 1", "Bot 2" in the order of
 * play.
 */
export function matchPeople(
  game: Extract<HistoryGame, { kind: "match" }>,
  myId: string,
  words: { bot: string; botN: (n: number) => string },
): MatchPeople {
  const bots = game.players.filter((player) => player.user === null);
  const nameOf = (player: HistoryPlayer) =>
    player.user
      ? player.user.name
      : bots.length > 1
        ? words.botN(bots.indexOf(player) + 1)
        : words.bot;
  const others = game.players.filter((player) => player.user?.id !== myId);
  // A match that ends because a player left is at a table with no bots:
  // nobody plays that seat at the end.
  const gone =
    game.reason === "player_left"
      ? game.players.find((player) => player.playedBy === "nobody")
      : undefined;
  return {
    partners: others.filter((p) => p.side === game.side).map(nameOf),
    opponents: others.filter((p) => p.side !== game.side).map(nameOf),
    leftBy: !gone ? null : gone.user?.id === myId ? "me" : nameOf(gone),
  };
}

/** The final score of a match, my side first. */
export function scoreMineFirst(
  game: Extract<HistoryGame, { kind: "match" }>,
): number[] | null {
  if (!game.score) return null;
  const mine = game.score[game.side];
  if (mine === undefined) return null;
  return [mine, ...game.score.filter((_, side) => side !== game.side)];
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
