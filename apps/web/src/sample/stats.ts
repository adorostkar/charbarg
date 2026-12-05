import type { GameId, PublicUser } from "@charbarg/protocol";
import type { Lang } from "../i18n/format.ts";
import type {
  GameTotals,
  PlayerStats,
  StatsData,
} from "../screens/stats/stats.ts";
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

function totalsOf(id: SampleId): GameTotals {
  const totals: GameTotals = {};
  for (const [game, rows] of Object.entries(BOARD)) {
    const [played, won, euros] = rows[id]!;
    totals[game as GameId] = { played, won, net: euros * 100 };
  }
  return totals;
}

const DAY = 24 * 60 * 60 * 1000;

/** The sample stats. `now` sets when the recent games ended. */
export function sampleStats(
  lang: Lang,
  now: number,
  me?: PublicUser,
): StatsData {
  const p = samplePeople(lang, me);
  const fa = lang === "fa";
  const players: PlayerStats[] = ACTIVE.map((id) => ({
    user: p[id],
    games: totalsOf(id),
  }));
  return {
    // 21: hands against the computer. It has no stake.
    mine: {
      ...totalsOf("ali"),
      "twenty-one": { played: 120, won: 52, net: 0 },
    },
    players,
    memberCount: 21,
    recent: [
      {
        id: "r1",
        game: "hokm",
        tableName: fa ? "حکمِ سرپایی" : "Quick Hokm",
        endedAt: now - DAY,
        won: true,
        score: [7, 4],
        partner: p.shirin,
        opponents: [p.babak, p.mina],
        chips: null,
        net: 1000,
      },
      {
        id: "r2",
        game: "poker",
        tableName: fa ? "هولدمِ آرام" : "Slow Hold’em",
        endedAt: now - 3 * DAY,
        won: false,
        score: null,
        partner: null,
        opponents: [],
        chips: { in: 10000, out: 6500 },
        net: -3500,
      },
      {
        id: "r3",
        game: "shelem",
        tableName: fa ? "شلمِ کاوه" : "Kaveh’s Shelem",
        endedAt: now - 5 * DAY,
        won: false,
        score: [870, 1180],
        partner: p.omid,
        opponents: [p.kaveh, p.nasrin],
        chips: null,
        net: -3000,
      },
      {
        id: "r4",
        game: "charbarg",
        tableName: fa ? "چاربرگِ دونفره" : "Charbarg for two",
        endedAt: now - 6 * DAY,
        won: true,
        score: [62, 48],
        partner: null,
        opponents: [p.leila],
        chips: null,
        net: 500,
      },
      {
        id: "r5",
        game: "hokm",
        tableName: fa ? "حکمِ شب جمعه" : "Friday night Hokm",
        endedAt: now - 7 * DAY,
        won: true,
        score: [7, 5],
        partner: p.shirin,
        opponents: [p.babak, p.mina],
        chips: null,
        net: 2000,
      },
    ],
    bestPartner: { user: p.shirin, won: 19, played: 28 },
  };
}
