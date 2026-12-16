import type {
  ReactionServerMessage,
  SeatInfo,
  TableInfo,
} from "@charbarg/protocol";
import { useState } from "react";
import type { Lang } from "../i18n/format.ts";
import type { Debt } from "../screens/lobby/lobby.ts";
import type { ChatLine } from "../screens/table/Chat.tsx";
import type { HokmTableProps } from "../screens/table/HokmTableScreen.tsx";
import type { TableVoice } from "../screens/table/tableScreen.ts";
import {
  sampleChat,
  sampleGameInPlay,
  sampleReaction,
  useSampleHokm,
} from "./hokm.ts";
import { MY_TABLE_ID, sampleTables } from "./lobby.ts";
import { useSampleMembers } from "./members.ts";
import { sampleMe, samplePeople, useSamplePreferences } from "./people.ts";

/*
 * The sample tables of the table screen, with a pretend server behind
 * them. What the person does changes only the sample data.
 */

/** The id of the sample table where no game is in play yet. */
export const NEW_TABLE_ID = "new";

/** The table of the design, in the middle of a match. */
export function sampleTableInPlay(lang: Lang): TableInfo {
  return sampleTables(lang).find((one) => one.id === MY_TABLE_ID)!;
}

/**
 * My own table before the game: my partner is here, two seats are empty.
 * Bots are allowed, and there is no timer.
 */
export function sampleTableWaiting(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  const person = (user: (typeof p)["ali"]): SeatInfo => ({
    kind: "person",
    user,
    guest: false,
    connected: true,
    keptUntil: null,
    chips: null,
  });
  return {
    ...sampleTableInPlay(lang),
    id: NEW_TABLE_ID,
    host: p.ali,
    botsAllowed: true,
    turnSeconds: null,
    status: "waiting",
    seats: [
      person(p.ali),
      { kind: "empty" },
      person(p.shirin),
      { kind: "empty" },
    ],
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

/**
 * My own table before the game with four people at it: Babak and Mina
 * sit in the two seats that were empty. For the sheet that arranges
 * the seats.
 */
export function sampleTableFull(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  const table = sampleTableWaiting(lang);
  const more = [p.babak, p.mina];
  return {
    ...table,
    seats: table.seats.map((seat) =>
      seat.kind === "empty"
        ? {
            kind: "person",
            user: more.shift()!,
            guest: false,
            connected: true,
            keptUntil: null,
            chips: null,
          }
        : seat,
    ),
    you: { ...table.you, canStart: true },
  };
}

/**
 * The seats of a sample table after the host arranged them. The sample
 * game deals to me in seat 0, so the seats are turned until I sit
 * there again: the people across from each other stay across.
 */
function arrangedSeats(seats: readonly SeatInfo[], meId: string): SeatInfo[] {
  const mine = seats.findIndex(
    (seat) => seat.kind === "person" && seat.user.id === meId,
  );
  return mine <= 0
    ? [...seats]
    : [...seats.slice(mine), ...seats.slice(0, mine)];
}

/** The same table with a bot in every empty seat. Now I can start. */
export function withBots(table: TableInfo): TableInfo {
  return {
    ...table,
    seats: table.seats.map((seat) =>
      seat.kind === "empty"
        ? { kind: "bot", standsInFor: null, chips: null }
        : seat,
    ),
    you: { ...table.you, canStart: table.you.isHost },
  };
}

/**
 * What a match adds to who owes whom: each player of the team that lost
 * owes the stake to one player of the team that won. `won`: my team won.
 * The server does not send this yet.
 */
export function sampleMatchDebts(
  lang: Lang,
  stake: number,
  won: boolean,
): Debt[] | null {
  if (stake === 0) return null;
  const p = samplePeople(lang);
  const pairs = [
    [p.babak, p.ali],
    [p.mina, p.shirin],
  ] as const;
  return pairs.map(([they, we]) =>
    won
      ? { from: they, to: we, amount: stake }
      : { from: we, to: they, amount: stake },
  );
}

/** What I wrote, the last reaction and the voice marks, kept for a visit. */
export function useSampleTalk(
  lang: Lang,
  table: TableInfo,
): Pick<
  HokmTableProps,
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
  // What I wrote in this visit, after the sample lines.
  const [sent, setSent] = useState<readonly ChatLine[]>([]);
  const [reaction, setReaction] = useState<ReactionServerMessage | null>(null);
  // There is no audio in the sample. Shirin (seat 2) shows as talking.
  const [voice, setVoice] = useState<TableVoice>({
    micOn: true,
    talking: [2],
    muted: [],
  });
  return {
    chat: [...sampleChat(lang), ...sent],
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
    onReact: (kind) => setReaction(sampleReaction(me, mySeat, kind)),
    onSetPreferences,
    onToggleMic: () => setVoice((old) => ({ ...old, micOn: !old.micOn })),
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

/**
 * A sample table with its game. `tableId` picks the table of the design
 * in the middle of a hand, or my own table before the game.
 * `seed` makes the cards of a new game the same each time.
 */
export function useSampleTable(
  lang: Lang,
  tableId: string,
  seed: string | null,
  /** Four people sit at my own table, not two. */
  full = false,
): Pick<
  HokmTableProps,
  | "table"
  | "onAction"
  | "onStart"
  | "onFillBots"
  | "onSit"
  | "onSendInvite"
  | "members"
  | "arrange"
  | "end"
  | "onPlayAgain"
> & { game: ReturnType<typeof useSampleHokm>["message"] } {
  const waiting = tableId === NEW_TABLE_ID;
  const members = useSampleMembers();
  const [bots, setBots] = useState(false);
  const first = !waiting
    ? sampleTableInPlay(lang)
    : full
      ? sampleTableFull(lang)
      : sampleTableWaiting(lang);
  // The seats as the host arranged them in this visit.
  const [seats, setSeats] = useState<SeatInfo[] | null>(null);
  const base: TableInfo = seats ? { ...first, seats } : first;
  const meId = sampleMe(lang).id;
  const arrangeTo = (next: SeatInfo[]): TableInfo => {
    const turned = arrangedSeats(next, meId);
    setSeats(turned);
    return { ...base, seats: turned };
  };
  const game = useSampleHokm(base.turnSeconds, () =>
    waiting ? null : sampleGameInPlay(),
  );
  const seated = bots ? withBots(base) : base;
  const table: TableInfo = game.message
    ? { ...seated, status: "playing", you: { ...seated.you, canStart: false } }
    : // At my own table I am the host: I can arrange the seats.
      { ...seated, you: { ...seated.you, canArrange: waiting } };
  const result = game.message?.view.result;
  const begin = () => game.begin(seed ?? `sample ${Date.now()}`);
  return {
    table,
    game: game.message,
    end: result
      ? {
          reason: "finished",
          debts: sampleMatchDebts(lang, table.stake, result.winner === 0),
          leftBy: null,
        }
      : null,
    // At my own table the next match waits for my start. At the table
    // of the design the host starts it at once.
    onPlayAgain: waiting ? game.clear : begin,
    onAction: game.act,
    onStart: begin,
    onFillBots: () => setBots(true),
    onSit: null,
    // Only the server can send an email. The form then says "sent".
    onSendInvite: () => {},
    members,
    // There is no server: the sample moves the seats itself.
    arrange: {
      swap: async (a, b) =>
        arrangeTo(
          base.seats.map((seat, at) =>
            at === a ? base.seats[b]! : at === b ? base.seats[a]! : seat,
          ),
        ),
      mix: async () => {
        // Another order than the one that is there, like the server.
        const text = (seats: readonly SeatInfo[]) =>
          seats.map((seat) => JSON.stringify(seat)).join();
        for (;;) {
          const mixed = arrangedSeats(
            [...base.seats].sort(() => Math.random() - 0.5),
            meId,
          );
          if (text(mixed) !== text(base.seats)) return arrangeTo(mixed);
        }
      },
    },
  };
}
