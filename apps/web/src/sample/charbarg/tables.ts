import type {
  ChatMessage,
  PublicUser,
  ReactionServerMessage,
  SeatInfo,
  TableInfo,
} from "@charbarg/protocol";
import { useState } from "react";
import type { Lang } from "../../i18n/format.ts";
import type { Debt } from "../../screens/lobby/lobby.ts";
import type { ChatLine } from "../../screens/table/Chat.tsx";
import type {
  TableShellProps,
  TableVoice,
} from "../../screens/table/tableScreen.ts";
import { sampleMe, samplePeople, useSamplePreferences } from "../people.ts";

/*
 * The sample tables of Charbarg, as the approved design shows them, and
 * what the people at them say. Money is in the smallest unit: 500 is €5.
 */

const person = (user: PublicUser): SeatInfo => ({
  kind: "person",
  user,
  guest: false,
  connected: true,
  keptUntil: null,
  chips: null,
});

function tableOf(
  id: string,
  name: string,
  host: PublicUser,
  seats: SeatInfo[],
  watchers: PublicUser[],
): TableInfo {
  return {
    id,
    game: "charbarg",
    variant: null,
    name,
    host,
    visibility: "open",
    botsAllowed: true,
    voice: true,
    turnSeconds: 20,
    stake: 500,
    options: {},
    status: "playing",
    seats,
    sheet: null,
    chipValue: null,
    stopped: null,
    nextHandAt: null,
    watchers,
    createdAt: 1_796_000_000_000,
    you: {
      seat: 0,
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

/** Two players: Golnar and I. */
export function sampleTwoTable(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  return tableOf(
    "cb2",
    lang === "fa" ? "چهاربرگِ دونفره" : "Charbarg for two",
    p.golnar,
    [person(p.ali), person(p.golnar)],
    [],
  );
}

/**
 * Two teams: Leila is my partner. Play goes to seat 1, so Kaveh sits on
 * my right and Babak on my left. Saman watches.
 */
export function sampleFourTable(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  return tableOf(
    "cb4",
    lang === "fa" ? "چهاربرگِ چهارنفره" : "Charbarg, two teams",
    p.leila,
    [person(p.ali), person(p.kaveh), person(p.leila), person(p.babak)],
    [p.saman],
  );
}

/** Three players, each alone. The design has no table of three. */
export function sampleThreeTable(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  return tableOf(
    "cb3",
    lang === "fa" ? "چهاربرگِ سه‌نفره" : "Charbarg for three",
    p.mina,
    [person(p.ali), person(p.mina), person(p.omid)],
    [],
  );
}

/**
 * My own table before the match, with `seats` seats: only I am here.
 * Bots are allowed, and there is no timer.
 */
export function sampleWaitingTable(lang: Lang, seats: number): TableInfo {
  const p = samplePeople(lang);
  const empty: SeatInfo = { kind: "empty" };
  return {
    ...tableOf(
      "cb-new",
      lang === "fa" ? "چهاربرگِ علی" : "Ali’s Charbarg",
      p.ali,
      [person(p.ali), ...Array<SeatInfo>(seats - 1).fill(empty)],
      [],
    ),
    turnSeconds: null,
    status: "waiting",
    you: {
      seat: 0,
      isHost: true,
      canSit: false,
      canStart: false,
      canInvite: true,
      canArrange: false,
      invited: null,
      left: null,
    },
  };
}

/** The chat of the table with two teams. */
export function sampleCharbargChat(lang: Lang): ChatLine[] {
  const p = samplePeople(lang);
  const fa = lang === "fa";
  const line = (
    id: string,
    from: ChatMessage["from"],
    text: string,
  ): ChatLine => ({ kind: "message", message: { id, from, text, at: 0 } });
  return [
    line("c1", p.leila, fa ? "گشنیزها رو جمع کن." : "Keep the clubs coming."),
    line(
      "c2",
      p.kaveh,
      fa ? "ده خشت هنوز نیامده." : "The ten of diamonds is still out there.",
    ),
  ];
}

/**
 * What a match adds to who owes whom, by the rules of the server. With
 * one winner every loser owes the stake to the winner. Two teams settle
 * in fixed pairs: seats 0 and 1, and seats 2 and 3.
 */
export function sampleCharbargDebts(
  table: TableInfo,
  winnerSeats: readonly number[],
): Debt[] | null {
  if (table.stake === 0) return null;
  const userAt = (seat: number): PublicUser | null => {
    const there = table.seats[seat];
    return there?.kind === "person" ? there.user : null;
  };
  const pairs: [number, number][] =
    table.seats.length === 4
      ? [
          [0, 1],
          [2, 3],
        ]
      : table.seats
          .map((_, seat): [number, number] => [seat, winnerSeats[0]!])
          .filter(([seat]) => !winnerSeats.includes(seat));
  return pairs.flatMap(([a, b]) => {
    const [loser, winner] = winnerSeats.includes(a) ? [b, a] : [a, b];
    const from = userAt(loser);
    const to = userAt(winner);
    // A bot owes nothing and is owed nothing.
    return from && to ? [{ from, to, amount: table.stake }] : [];
  });
}

/**
 * What I wrote, the last reaction and the voice marks, kept for a visit.
 * `lines` is the chat that was there before. `talking` is the table seat
 * that shows as talking: there is no audio in the sample.
 */
export function useSampleTalk(
  lang: Lang,
  table: TableInfo,
  lines: readonly ChatLine[],
  talking: number,
): Pick<
  TableShellProps,
  | "chat"
  | "reaction"
  | "voice"
  | "onSendChat"
  | "onReact"
  | "onToggleMic"
  | "onToggleSound"
  | "onToggleMute"
  | "onSetPreferences"
> {
  const onSetPreferences = useSamplePreferences();
  const me = sampleMe(lang);
  const mySeat = table.you.seat ?? 0;
  const [sent, setSent] = useState<readonly ChatLine[]>([]);
  const [reaction, setReaction] = useState<ReactionServerMessage | null>(null);
  const [voice, setVoice] = useState<TableVoice>({
    micOn: true,
    talking: [talking],
    muted: [],
  });
  return {
    onSetPreferences,
    chat: [...lines, ...sent],
    reaction,
    voice: table.voice ? voice : null,
    onSendChat: (text) =>
      setSent((old) => [
        ...old,
        {
          kind: "message",
          message: { id: `mine-${old.length}`, from: me, text, at: Date.now() },
        },
      ]),
    onReact: (kind) =>
      setReaction({
        type: "reaction",
        from: me,
        seat: mySeat,
        reaction: kind,
        at: Date.now(),
      }),
    onToggleMic: () => setVoice((old) => ({ ...old, micOn: !old.micOn })),
    // A person who watches has the sound in place of the microphone.
    onToggleSound: () =>
      setVoice((old) => ({ ...old, soundOn: old.soundOn === false })),
    onToggleMute: (seat) =>
      setVoice((old) => ({
        ...old,
        muted: old.muted.includes(seat)
          ? old.muted.filter((one) => one !== seat)
          : [...old.muted, seat],
      })),
  };
}
