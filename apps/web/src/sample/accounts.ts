import type {
  AccountLine,
  AccountResponse,
  AccountsResponse,
  GameId,
  Person,
} from "@charbarg/protocol";
import type { Lang } from "../i18n/format.ts";
import { samplePeople } from "./people.ts";

/*
 * Sample accounts of who owes whom: the same people and amounts as in
 * the approved design, in the shapes of the server. Amounts are in
 * cents.
 */

const DAY = 24 * 60 * 60 * 1000;

/** A game line: the game, the name of its table, days ago, euros. */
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
      ["poker", ["Slow Hold’em", "هولدمِ آرام"], 3, -35],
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
    return {
      kind: "game",
      id,
      at: now - days * DAY,
      amount: euros * 100,
      gameId: `game-${id}`,
      game,
      tableName: table[lang === "fa" ? 1 : 0],
    };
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
      games: lines.filter((line) => line.kind === "game").length,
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

/** The accounts of a person with no finished match for a stake. */
export const NO_ACCOUNTS: AccountsResponse = {
  owedToMe: 0,
  iOwe: 0,
  net: 0,
  accounts: [],
  others: [],
};
