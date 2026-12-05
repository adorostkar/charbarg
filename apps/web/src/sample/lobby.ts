import type {
  CreateTableRequest,
  GameId,
  Me,
  PublicUser,
  SeatInfo,
  TableInfo,
} from "@charbarg/protocol";
import type { Lang } from "../i18n/format.ts";
import type { Debt } from "../screens/lobby/lobby.ts";
import { samplePeople } from "./people.ts";

/*
 * Sample tables and debts: the same as in the approved design, in the
 * shapes the server sends (`TableInfo`) or will send.
 * Money is in the smallest unit: 2000 is €20.
 */

const person = (user: PublicUser): SeatInfo => ({
  kind: "person",
  user,
  guest: false,
  connected: true,
  keptUntil: null,
  chips: null,
});
const bot: SeatInfo = { kind: "bot", standsInFor: null, chips: null };
const empty: SeatInfo = { kind: "empty" };
const free = (count: number): SeatInfo[] => Array<SeatInfo>(count).fill(empty);

/** How many seats a table of each game has. The server decides this. */
const SEATS: Record<GameId, number> = {
  hokm: 4,
  shelem: 4,
  spades: 4,
  poker: 8,
  charbarg: 2,
  "twenty-one": 5,
};

const notMine = {
  seat: null,
  isHost: false,
  canStart: false,
  canInvite: false,
  left: null,
};

/** The id of the sample table where I sit. */
export const MY_TABLE_ID = "t1";

export function sampleTables(lang: Lang): TableInfo[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  const base = {
    variant: null,
    options: {},
    createdAt: 1_796_000_000_000,
    sheet: null,
    chipValue: null,
    nextHandAt: null,
  };
  return [
    {
      ...base,
      id: MY_TABLE_ID,
      game: "hokm",
      name: fa ? "حکمِ شب جمعه" : "Friday night Hokm",
      host: p.shirin,
      visibility: "private",
      botsAllowed: false,
      voice: true,
      turnSeconds: 20,
      stake: 2000,
      status: "playing",
      // Seat 0 is me. Play goes to seat 1, so Babak sits on my right.
      seats: [person(p.ali), person(p.babak), person(p.shirin), person(p.mina)],
      watchers: [p.behrouz, p.pari, p.arash],
      you: {
        seat: 0,
        isHost: false,
        canSit: false,
        canStart: false,
        canInvite: true,
        left: null,
      },
    },
    {
      ...base,
      id: "t2",
      game: "hokm",
      name: fa ? "حکمِ سرپایی" : "Quick Hokm",
      host: p.omid,
      visibility: "open",
      botsAllowed: true,
      voice: true,
      turnSeconds: null,
      stake: 1000,
      status: "waiting",
      seats: [person(p.omid), person(p.leila), ...free(2)],
      watchers: [],
      you: { ...notMine, canSit: true },
    },
    {
      ...base,
      id: "t3",
      game: "shelem",
      name: fa ? "شلمِ کاوه" : "Kaveh’s Shelem",
      host: p.kaveh,
      visibility: "open",
      botsAllowed: false,
      voice: true,
      turnSeconds: null,
      stake: 3000,
      status: "waiting",
      seats: [person(p.kaveh), person(p.roya), person(p.farhad), ...free(1)],
      watchers: [p.arash],
      you: { ...notMine, canSit: true },
    },
    {
      ...base,
      id: "t4",
      game: "spades",
      name: fa ? "اسپیدزِ بعد از شام" : "Spades after dinner",
      host: p.saman,
      visibility: "open",
      botsAllowed: true,
      voice: false,
      turnSeconds: null,
      stake: 1000,
      status: "playing",
      seats: [person(p.saman), person(p.nasrin), bot, bot],
      watchers: [],
      you: { ...notMine, canSit: false },
    },
    {
      ...base,
      id: "t5",
      game: "poker",
      variant: "holdem",
      name: fa ? "هولدمِ آرام" : "Slow Hold’em",
      host: p.dariush,
      // A private table shows only to people who were invited. I was.
      visibility: "private",
      botsAllowed: false,
      voice: true,
      turnSeconds: null,
      stake: 10000,
      status: "playing",
      seats: [
        person(p.dariush),
        person(p.neda),
        person(p.hamid),
        person(p.sara),
        ...free(4),
      ],
      watchers: [p.pari],
      you: { ...notMine, canSit: false },
    },
    {
      ...base,
      id: "t6",
      game: "charbarg",
      name: fa ? "چاربرگِ دونفره" : "Charbarg for two",
      host: p.golnar,
      visibility: "open",
      botsAllowed: true,
      voice: false,
      turnSeconds: null,
      stake: 500,
      status: "waiting",
      seats: [person(p.golnar), ...free(1)],
      watchers: [],
      you: { ...notMine, canSit: true },
    },
    {
      ...base,
      id: "t7",
      // 21: each player against the computer dealer. No stake, no bots.
      // A free seat can be taken while play goes on.
      game: "twenty-one",
      name: fa ? "بیست‌ویکِ آخر شب" : "Late-night 21",
      host: p.yasaman,
      visibility: "open",
      botsAllowed: false,
      voice: true,
      turnSeconds: null,
      stake: 0,
      status: "playing",
      seats: [person(p.yasaman), person(p.kian), ...free(3)],
      watchers: [],
      you: { ...notMine, canSit: true },
    },
  ];
}

/**
 * The table that the new-table form opens, as the server might send it
 * back: I am the host, and nobody sits at it yet.
 */
export function sampleNewTable(
  request: CreateTableRequest,
  me: Me,
  id: string,
): TableInfo {
  return {
    ...request,
    id,
    host: { id: me.id, name: me.name },
    status: "waiting",
    seats: free(request.seats ?? SEATS[request.game]),
    sheet: null,
    chipValue: null,
    nextHandAt: null,
    watchers: [],
    createdAt: Date.now(),
    you: {
      seat: null,
      isHost: true,
      canSit: false,
      canStart: false,
      canInvite: true,
      left: null,
    },
  };
}

export function sampleDebts(lang: Lang): Debt[] {
  const p = samplePeople(lang);
  return [
    { from: p.kaveh, to: p.ali, amount: 4000 },
    { from: p.babak, to: p.ali, amount: 4500 },
    { from: p.ali, to: p.mina, amount: 2000 },
    { from: p.omid, to: p.leila, amount: 3000 },
    { from: p.saman, to: p.dariush, amount: 1500 },
    { from: p.roya, to: p.kaveh, amount: 2500 },
  ];
}
