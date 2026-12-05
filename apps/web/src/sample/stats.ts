import type {
  GameId,
  GameTotals,
  HistoryGame,
  HistoryPlayer,
  LeaderboardFilter,
  LeaderboardResponse,
  Person,
  PublicUser,
  StatsResponse,
  Totals,
} from "@charbarg/protocol";
import type { Lang } from "../i18n/format.ts";
import { samplePeople, type SampleId } from "./people.ts";

/*
 * Sample stats: the numbers of the approved design.
 * [matches played, won, money in whole euros] for the ten most active
 * members, per game.
 */
type Row = [played: number, won: number, euros: number];

const BOARD: Record<Exclude<GameId, "twenty-one">, Record<string, Row>> = {
  hokm: {
    ali: [46, 27, 85],
    shirin: [52, 33, 120],
    babak: [49, 26, 40],
    mina: [44, 20, -60],
    kaveh: [38, 19, -15],
    omid: [31, 14, -35],
    leila: [29, 15, 10],
    dariush: [12, 5, -20],
    nasrin: [18, 9, 0],
    saman: [21, 9, -45],
  },
  shelem: {
    ali: [22, 10, -40],
    shirin: [20, 11, 30],
    babak: [18, 8, -25],
    mina: [15, 8, 20],
    kaveh: [34, 21, 150],
    omid: [25, 13, 45],
    leila: [12, 5, -30],
    dariush: [9, 3, -50],
    nasrin: [27, 15, 60],
    saman: [14, 6, -10],
  },
  spades: {
    ali: [9, 5, 10],
    shirin: [6, 3, 0],
    babak: [11, 5, -10],
    mina: [8, 3, -20],
    kaveh: [5, 2, -10],
    omid: [13, 7, 15],
    leila: [10, 5, 5],
    dariush: [4, 1, -15],
    nasrin: [22, 13, 40],
    saman: [24, 15, 70],
  },
  poker: {
    ali: [14, 6, 30],
    shirin: [8, 3, -45],
    babak: [22, 10, 60],
    mina: [6, 2, -70],
    kaveh: [12, 5, -40],
    omid: [9, 4, 15],
    leila: [5, 1, -55],
    dariush: [31, 17, 310],
    nasrin: [16, 8, 90],
    saman: [19, 7, -120],
  },
  charbarg: {
    ali: [17, 9, 5],
    shirin: [14, 8, 10],
    babak: [6, 2, -10],
    mina: [21, 11, 15],
    kaveh: [8, 4, 0],
    omid: [10, 4, -10],
    leila: [30, 19, 45],
    dariush: [3, 1, -5],
    nasrin: [12, 6, 5],
    saman: [7, 3, -5],
  },
};
const ACTIVE: SampleId[] = [
  "ali",
  "shirin",
  "babak",
  "mina",
  "kaveh",
  "omid",
  "leila",
  "dariush",
  "nasrin",
  "saman",
];

type Staked = keyof typeof BOARD;
const STAKED = Object.keys(BOARD) as Staked[];

function totals([played, won, euros]: Row): Totals {
  return { played, won, lost: played - won, net: euros * 100 };
}
function totalsOf(id: SampleId): GameTotals {
  const all: GameTotals = {};
  for (const game of STAKED) all[game] = totals(BOARD[game][id]!);
  return all;
}

/**
 * Which sample stats.
 * - `full`: the numbers of the approved design.
 * - `site`: a new site, nobody has finished a game.
 * - `me`: the others have played, I have not.
 */
export type SampleStatsKind = "full" | "site" | "me";

export interface SampleStats {
  stats: StatsResponse;
  history: HistoryGame[];
  /** The leaderboard for a filter, as the server would give it. */
  board: (filter: LeaderboardFilter) => LeaderboardResponse;
}

const DAY = 24 * 60 * 60 * 1000;
const NONE: LeaderboardResponse = {
  game: "all",
  rows: [],
  you: null,
  players: 0,
  memberCount: 21,
};

/** The sample stats. `now` sets when the recent games ended. */
export function sampleStats(
  lang: Lang,
  now: number,
  kind: SampleStatsKind = "full",
): SampleStats {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  const person = (user: PublicUser): Person => ({ ...user, guest: false });
  const seat = (id: SampleId, side: number): HistoryPlayer => ({
    user: person(p[id]),
    side,
    playedBy: "person",
  });

  // Sorted by wins. With the same wins, the better share of wins is first.
  const board = (filter: LeaderboardFilter): LeaderboardResponse => {
    if (kind === "site") return { ...NONE, game: filter };
    const rate = (t: Totals) => (t.played > 0 ? t.won / t.played : 0);
    const rows = ACTIVE.filter((id) => kind === "full" || id !== "ali")
      .map((id) => ({
        user: p[id],
        totals: totals(
          (filter === "all" ? STAKED : [filter as Staked]).reduce<Row>(
            (sum, game) => {
              const [played, won, euros] = BOARD[game][id]!;
              return [sum[0] + played, sum[1] + won, sum[2] + euros];
            },
            [0, 0, 0],
          ),
        ),
      }))
      .sort(
        (a, b) =>
          b.totals.won - a.totals.won || rate(b.totals) - rate(a.totals),
      )
      .map((row, index) => ({ rank: index + 1, ...row }));
    return {
      game: filter,
      rows,
      you: rows.find((row) => row.user.id === p.ali.id) ?? null,
      players: rows.length,
      memberCount: 21,
    };
  };

  if (kind !== "full") {
    return { stats: { games: {}, bestPartner: null }, history: [], board };
  }
  return {
    stats: {
      // 21: hands against the computer. It has no stake.
      games: {
        ...totalsOf("ali"),
        "twenty-one": { played: 120, won: 52, lost: 68, net: 0 },
      },
      bestPartner: { user: person(p.shirin), won: 19, played: 28 },
    },
    board,
    history: [
      {
        kind: "match",
        id: "r1",
        game: "hokm",
        tableName: fa ? "حکمِ سرپایی" : "Quick Hokm",
        endedAt: now - DAY,
        outcome: "won",
        net: 1000,
        stake: 1000,
        reason: "finished",
        side: 0,
        score: [7, 4],
        players: [
          seat("ali", 0),
          seat("babak", 1),
          seat("shirin", 0),
          seat("mina", 1),
        ],
      },
      {
        kind: "poker",
        id: "r2",
        game: "poker",
        tableName: fa ? "هولدمِ آرام" : "Slow Hold’em",
        endedAt: now - 3 * DAY,
        outcome: "lost",
        net: -3500,
        buyIns: 1,
        boughtIn: 10000,
        leftWith: 6500,
      },
      {
        kind: "match",
        id: "r3",
        game: "shelem",
        tableName: fa ? "شلمِ کاوه" : "Kaveh’s Shelem",
        endedAt: now - 5 * DAY,
        outcome: "lost",
        net: -3000,
        stake: 3000,
        reason: "finished",
        side: 0,
        score: [870, 1180],
        players: [
          seat("ali", 0),
          seat("kaveh", 1),
          seat("omid", 0),
          seat("nasrin", 1),
        ],
      },
      {
        kind: "match",
        id: "r4",
        game: "charbarg",
        tableName: fa ? "چهاربرگِ دونفره" : "Charbarg for two",
        endedAt: now - 6 * DAY,
        outcome: "won",
        net: 500,
        stake: 500,
        reason: "finished",
        side: 0,
        score: [62, 48],
        players: [seat("ali", 0), seat("leila", 1)],
      },
      {
        kind: "match",
        id: "r5",
        game: "hokm",
        tableName: fa ? "حکمِ شب جمعه" : "Friday night Hokm",
        endedAt: now - 7 * DAY,
        outcome: "won",
        net: 2000,
        stake: 2000,
        reason: "finished",
        side: 0,
        score: [7, 5],
        players: [
          seat("ali", 0),
          seat("babak", 1),
          seat("shirin", 0),
          seat("mina", 1),
        ],
      },
      // Older than the five of the design: "See all games" shows them.
      {
        kind: "match",
        id: "r6",
        game: "spades",
        tableName: fa ? "پیکِ سامان" : "Saman’s Spades",
        endedAt: now - 9 * DAY,
        outcome: "won",
        net: 1000,
        stake: 1000,
        reason: "player_left",
        side: 0,
        score: null,
        players: [
          seat("ali", 0),
          { ...seat("saman", 1), playedBy: "nobody" },
          seat("nasrin", 0),
          seat("omid", 1),
        ],
      },
      {
        kind: "match",
        id: "r7",
        game: "hokm",
        tableName: fa ? "حکم با ربات‌ها" : "Hokm with bots",
        endedAt: now - 12 * DAY,
        outcome: "lost",
        net: 0,
        stake: 0,
        reason: "finished",
        side: 0,
        score: [5, 7],
        players: [
          seat("ali", 0),
          { user: null, side: 1, playedBy: "bot" },
          seat("leila", 0),
          { user: null, side: 1, playedBy: "bot" },
        ],
      },
    ],
  };
}
