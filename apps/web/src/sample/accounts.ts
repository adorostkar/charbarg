import type {
  AccountLine,
  AccountResponse,
  AccountsResponse,
  GameId,
  Person,
  TableAccountsResponse,
} from "@charbarg/protocol";
import type { Lang } from "../i18n/format.ts";
import { samplePeople } from "./people.ts";

/*
 * Sample accounts of who owes whom: the same people and amounts as in
 * the approved design, in the shapes of the server. Amounts are in
 * cents.
 */

const DAY = 24 * 60 * 60 * 1000;

/**
 * A game line: the game, the name of its table, days ago, euros. A line
 * of poker is a whole table that closed, not one match.
 */
type GameRow = [
  game: GameId,
  table: [en: string, fa: string],
  days: number,
  euros: number,
];
/** A payment line: who marked it, days ago, euros as seen by me. */
type PayRow = ["pay", by: "me" | "them", days: number, euros: number];

const QUICK: [string, string] = ["Quick Hokm", "حکمِ سرپایی"];
const FRIDAY: [string, string] = ["Friday night Hokm", "حکمِ شب جمعه"];
const SHELEM: [string, string] = ["Kaveh’s Shelem", "شلمِ کاوه"];
const HOLDEM: [string, string] = ["Slow Hold’em", "هولدمِ آرام"];
/** The poker table that closed, and when. */
const HOLDEM_TABLE = "table-slow-holdem";
const HOLDEM_DAYS = 3;

const ACCOUNTS: [
  who: "babak" | "kaveh" | "mina" | "dariush",
  rows: (GameRow | PayRow)[],
][] = [
  [
    "babak",
    [
      ["hokm", QUICK, 1, 10],
      ["hokm", FRIDAY, 7, 20],
      ["spades", ["Spades after dinner", "اسپیدزِ بعد از شام"], 14, 15],
    ],
  ],
  [
    "kaveh",
    [
      ["shelem", SHELEM, 5, -30],
      // Kaveh paid me 10, and I marked it.
      ["pay", "me", 8, -10],
      ["shelem", SHELEM, 12, 30],
      ["hokm", QUICK, 14, 20],
      ["shelem", SHELEM, 21, 30],
    ],
  ],
  ["mina", [["hokm", FRIDAY, 14, -20]]],
  [
    "dariush",
    [
      // I paid Dariush 35, and he marked it.
      ["pay", "them", 2, 35],
      ["poker", HOLDEM, HOLDEM_DAYS, -35],
    ],
  ],
];

const member = (user: { id: string; name: string }): Person => ({
  ...user,
  guest: false,
});

/** The lines of my sample account with one person, newest first. */
function linesOf(
  lang: Lang,
  who: (typeof ACCOUNTS)[number][0],
  now: number,
): AccountLine[] {
  const p = samplePeople(lang);
  const rows = ACCOUNTS.find(([name]) => name === who)![1];
  return rows.map((row, index): AccountLine => {
    const id = `${who}-${index}`;
    if (row[0] === "pay") {
      const [, by, days, euros] = row;
      return {
        kind: "payment",
        id,
        at: now - days * DAY,
        amount: euros * 100,
        markedBy: member(by === "me" ? p.ali : p[who]),
      };
    }
    const [game, table, days, euros] = row;
    const line = {
      id,
      at: now - days * DAY,
      amount: euros * 100,
      game,
      tableName: table[lang === "fa" ? 1 : 0],
    };
    return game === "poker"
      ? { ...line, kind: "table", tableId: HOLDEM_TABLE }
      : { ...line, kind: "game", gameId: `game-${id}` };
  });
}

/** My sample account with one person, with everything behind the amount. */
export function sampleAccount(
  lang: Lang,
  userId: string,
  now: number,
): AccountResponse {
  const p = samplePeople(lang);
  const who = ACCOUNTS.map(([name]) => name).find(
    (name) => p[name].id === userId,
  )!;
  const lines = linesOf(lang, who, now);
  return {
    user: member(p[who]),
    balance: lines.reduce((sum, line) => sum + line.amount, 0),
    lines,
  };
}

/** My sample accounts, and who owes whom among the others. */
export function sampleAccounts(lang: Lang, now: number): AccountsResponse {
  const p = samplePeople(lang);
  const accounts = ACCOUNTS.map(([who]) => {
    const lines = linesOf(lang, who, now);
    return {
      user: member(p[who]),
      balance: lines.reduce((sum, line) => sum + line.amount, 0),
      games: lines.filter((line) => line.kind !== "payment").length,
      lastAt: Math.max(...lines.map((line) => line.at)),
    };
  });
  const owedToMe = accounts.reduce((sum, a) => sum + Math.max(0, a.balance), 0);
  const iOwe = accounts.reduce((sum, a) => sum + Math.max(0, -a.balance), 0);
  return {
    owedToMe,
    iOwe,
    net: owedToMe - iOwe,
    accounts,
    others: [
      { from: member(p.omid), to: member(p.leila), amount: 3000 },
      { from: member(p.saman), to: member(p.dariush), amount: 1500 },
      { from: member(p.roya), to: member(p.kaveh), amount: 2500 },
      {
        from: {
          id: "guest-sina",
          name: lang === "fa" ? "سینا" : "Sina",
          guest: true,
        },
        to: member(p.golnar),
        amount: 500,
      },
    ],
  };
}

/**
 * The slip of the sample poker table that closed: I lost 35 there and
 * Saman 15, both to Dariush. Saman bought in twice.
 */
export function sampleTableAccounts(
  lang: Lang,
  now: number,
): TableAccountsResponse {
  const p = samplePeople(lang);
  const player = (
    user: { id: string; name: string },
    buyIns: number,
    leftWith: number,
  ) => {
    const boughtIn = buyIns * 10000;
    const net = leftWith - boughtIn;
    return {
      user: member(user),
      buyIns,
      boughtIn,
      leftWith,
      net,
      settled: net,
    };
  };
  return {
    tableId: HOLDEM_TABLE,
    game: "poker",
    tableName: HOLDEM[lang === "fa" ? 1 : 0],
    closedAt: now - HOLDEM_DAYS * DAY,
    chipValue: 100,
    players: [
      player(p.dariush, 1, 15000),
      player(p.saman, 2, 18500),
      player(p.ali, 1, 6500),
    ],
    lines: [
      { from: member(p.ali), to: member(p.dariush), amount: 3500 },
      { from: member(p.saman), to: member(p.dariush), amount: 1500 },
    ],
  };
}

/** The accounts of a person with no finished match for a stake. */
export const NO_ACCOUNTS: AccountsResponse = {
  owedToMe: 0,
  iOwe: 0,
  net: 0,
  accounts: [],
  others: [],
};
