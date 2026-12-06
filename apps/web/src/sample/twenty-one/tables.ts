import { twentyOne, type TwentyOneState } from "@charbarg/engine";
import type {
  ChatMessage,
  PublicUser,
  SeatInfo,
  SheetHand,
  TableInfo,
  TableSheet,
} from "@charbarg/protocol";
import type { Lang } from "../../i18n/format.ts";
import type { ChatLine } from "../../screens/table/Chat.tsx";
import { samplePeople } from "../people.ts";
import { ME, type SampleRound } from "./game.ts";

/*
 * The sample table of 21, as the approved design shows it: Yasaman, Kian
 * and Leila, one empty seat, and I. Arash watches. The chips are play
 * chips, and the table has no stake.
 */

/** My rounds so far, as the score sheet of the design lists them. */
const MY_ROUNDS: { n: number; hands: number; bet: number; net: number }[] = [
  { n: 4, hands: 1, bet: 30, net: 0 },
  { n: 5, hands: 1, bet: 30, net: 30 },
  { n: 6, hands: 2, bet: 100, net: -100 },
  { n: 7, hands: 1, bet: 50, net: 75 },
  { n: 8, hands: 1, bet: 100, net: 100 },
  { n: 9, hands: 1, bet: 50, net: 50 },
  { n: 10, hands: 1, bet: 50, net: -50 },
  { n: 11, hands: 2, bet: 100, net: 100 },
  { n: 12, hands: 1, bet: 100, net: -100 },
  { n: 13, hands: 1, bet: 50, net: -50 },
];

/** One finished round on the sheet, as the server writes it for my seat. */
function sheetHand(
  number: number,
  me: PublicUser,
  seat: number,
  hands: { bet: number }[],
  net: number,
  id = `sample-round-${number}`,
): SheetHand {
  const seats: ({ bet: number }[] | null)[] = [null, null, null, null, null];
  seats[seat] = hands;
  return {
    number,
    gameId: id,
    endedAt: 1_796_000_000_000 + number * 60_000,
    results: [{ seat, user: me, net }],
    summary: { dealer: { cards: [], total: 0 }, seats },
  };
}

/** The score sheet before round `round`: the players, and my last rounds. */
function sheetBefore(lang: Lang, round: number, chips: number[]): TableSheet {
  const p = samplePeople(lang);
  const line = (user: PublicUser, seat: number) => ({
    user,
    seat,
    buyIns: 1,
    boughtIn: 1000,
    chips: chips[seat] ?? 0,
    leftWith: 0,
    net: (chips[seat] ?? 0) - 1000,
  });
  return {
    players: [
      line(p.yasaman, 0),
      line(p.kian, 1),
      line(p.leila, 2),
      line(p.ali, ME),
    ],
    hands: MY_ROUNDS.filter((one) => one.n < round).map((one) =>
      sheetHand(
        one.n,
        p.ali,
        ME,
        Array.from({ length: one.hands }, () => ({
          bet: one.bet / one.hands,
        })),
        one.net,
      ),
    ),
  };
}

/**
 * The table of the design while round `round` is in play. `state` is
 * that round: the chips at the seats are its chips.
 */
export function sampleTwentyOneTable(
  lang: Lang,
  round: number,
  state: TwentyOneState,
): TableInfo {
  const p = samplePeople(lang);
  const chips = state.seats.map((seat) => seat?.stack ?? 0);
  const person = (user: PublicUser, seat: number): SeatInfo => ({
    kind: "person",
    user,
    guest: false,
    connected: true,
    keptUntil: null,
    chips: chips[seat] ?? 0,
  });
  return {
    id: "t21",
    game: "twenty-one",
    variant: null,
    name: lang === "fa" ? "بیست‌ویکِ آخر شب" : "Late-night 21",
    host: p.yasaman,
    visibility: "open",
    botsAllowed: false,
    voice: true,
    turnSeconds: null,
    stake: 0,
    options: {},
    status: "playing",
    seats: [
      person(p.yasaman, 0),
      person(p.kian, 1),
      person(p.leila, 2),
      { kind: "empty" },
      person(p.ali, ME),
    ],
    sheet: sheetBefore(lang, round, chips),
    chipValue: null,
    stopped: null,
    nextHandAt: null,
    watchers: [p.arash],
    createdAt: 1_796_000_000_000,
    you: {
      seat: ME,
      isHost: false,
      canSit: false,
      canStart: false,
      canInvite: true,
      canArrange: false,
      invited: null,
      left: null,
    },
  };
}

/**
 * The same table with the rounds that were played in this visit on its
 * sheet, as the server would add them.
 */
export function withPlayedRounds(
  table: TableInfo,
  played: readonly SampleRound[],
  me: PublicUser,
  seat: number,
): TableInfo {
  const hands = played.flatMap((round) => {
    const mine = twentyOne.view(round.state, "spectator").seats[seat];
    if (!mine) return [];
    return [
      sheetHand(
        round.number,
        me,
        seat,
        mine.hands.map((hand) => ({ bet: hand.bet })),
        mine.net,
        round.id,
      ),
    ];
  });
  return {
    ...table,
    sheet: table.sheet && {
      ...table.sheet,
      hands: [...table.sheet.hands, ...hands].slice(-10),
    },
  };
}

/**
 * The same table with a fifth person in the seat that is empty, with
 * these chips. The sheet lists them too.
 */
export function asFullTable(
  table: TableInfo,
  fifth: PublicUser,
  chips: number,
): TableInfo {
  const seat = table.seats.findIndex((one) => one.kind === "empty");
  return {
    ...table,
    seats: table.seats.map((one, index) =>
      index === seat
        ? {
            kind: "person",
            user: fifth,
            guest: false,
            connected: true,
            keptUntil: null,
            chips,
          }
        : one,
    ),
    sheet: table.sheet && {
      ...table.sheet,
      players: [
        ...table.sheet.players,
        {
          user: fifth,
          seat,
          buyIns: 1,
          boughtIn: 1000,
          chips,
          leftWith: 0,
          net: chips - 1000,
        },
      ],
    },
  };
}

/** The same table for a person who watches: nobody of the page sits. */
export function asWatcher(table: TableInfo, me: PublicUser): TableInfo {
  return {
    ...table,
    seats: table.seats.map((seat, index) =>
      index === ME ? { kind: "empty" } : seat,
    ),
    // I am among the people who watch now, as on the server.
    watchers: [me, ...table.watchers],
    sheet: table.sheet && {
      ...table.sheet,
      players: table.sheet.players.filter((line) => line.user?.id !== me.id),
    },
    you: {
      seat: null,
      isHost: false,
      canSit: true,
      canStart: false,
      canInvite: false,
      canArrange: false,
      invited: null,
      left: null,
    },
  };
}

/**
 * The same table after I gave up my seat: it is free, and the sheet
 * keeps what I left with. `why`: I was away too long, or I left myself.
 * `gameId` is the round of mine that was in play then, if there was one.
 */
export function asGone(
  table: TableInfo,
  me: PublicUser,
  leftWith: number,
  why: "away" | "left" = "away",
  gameId: string | null = "sample-round-before",
): TableInfo {
  const watched = asWatcher(table, me);
  return {
    ...watched,
    you: {
      ...watched.you,
      left: { at: table.createdAt + 60_000, why, gameId },
    },
    sheet: table.sheet && {
      ...table.sheet,
      players: [
        ...watched.sheet!.players,
        {
          user: me,
          seat: null,
          buyIns: 1,
          boughtIn: 1000,
          chips: null,
          leftWith,
          net: leftWith - 1000,
        },
      ],
    },
  };
}

/**
 * My own table before the first round: only I am here, in seat 0, with
 * the chips of a new player.
 */
export function sampleNewTwentyOneTable(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  const empty: SeatInfo = { kind: "empty" };
  return {
    ...sampleTwentyOneTable(lang, 1, {
      seats: [],
    } as unknown as TwentyOneState),
    id: "t21-new",
    name: lang === "fa" ? "بیست‌ویکِ علی" : "Ali’s 21",
    host: p.ali,
    status: "waiting",
    seats: [
      {
        kind: "person",
        user: p.ali,
        guest: false,
        connected: true,
        keptUntil: null,
        chips: 1000,
      },
      empty,
      empty,
      empty,
      empty,
    ],
    sheet: {
      players: [
        {
          user: p.ali,
          seat: 0,
          buyIns: 1,
          boughtIn: 1000,
          chips: 1000,
          leftWith: 0,
          net: 0,
        },
      ],
      hands: [],
    },
    watchers: [],
    you: {
      seat: 0,
      isHost: true,
      canSit: false,
      canStart: true,
      canInvite: true,
      canArrange: false,
      invited: null,
      left: null,
    },
  };
}

/** The chat of the sample table. */
export function sampleTwentyOneChat(lang: Lang): ChatLine[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  const line = (
    id: string,
    from: ChatMessage["from"],
    text: string,
  ): ChatLine => ({ kind: "message", message: { id, from, text, at: 0 } });
  return [
    line(
      "c1",
      p.yasaman,
      fa ? "حس می‌کنم این دور مال منه." : "I can feel it. This round is mine.",
    ),
    line(
      "c2",
      p.kian,
      fa ? "دفعهٔ قبل هم همین رو گفتی." : "You said that last time too.",
    ),
  ];
}
