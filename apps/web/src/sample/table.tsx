import type {
  ReactionServerMessage,
  SeatInfo,
  TableInfo,
} from "@charbarg/protocol";
import { useState } from "react";
import type { Lang } from "../i18n/format.ts";
import type { ChatLine } from "../screens/table/Chat.tsx";
import type {
  HokmTableProps,
  TableVoice,
} from "../screens/table/HokmTableScreen.tsx";
import {
  sampleChat,
  sampleGameInPlay,
  sampleReaction,
  useSampleHokm,
} from "./hokm.ts";
import { MY_TABLE_ID, sampleTables } from "./lobby.ts";
import { sampleMe, samplePeople } from "./people.ts";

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
    },
  };
}

/** The same table with a bot in every empty seat. Now I can start. */
export function withBots(table: TableInfo): TableInfo {
  return {
    ...table,
    seats: table.seats.map((seat) =>
      seat.kind === "empty" ? { kind: "bot", standsInFor: null } : seat,
    ),
    you: { ...table.you, canStart: table.you.isHost },
  };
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
  | "onToggleMute"
> {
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
    onToggleMic: () => setVoice((old) => ({ ...old, micOn: !old.micOn })),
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
): Pick<
  HokmTableProps,
  "table" | "onAction" | "onStart" | "onFillBots" | "onSit" | "onSendInvite"
> & { game: ReturnType<typeof useSampleHokm>["message"] } {
  const waiting = tableId === NEW_TABLE_ID;
  const [bots, setBots] = useState(false);
  const base = waiting ? sampleTableWaiting(lang) : sampleTableInPlay(lang);
  const game = useSampleHokm(base.turnSeconds, () =>
    waiting ? null : sampleGameInPlay(),
  );
  const seated = bots ? withBots(base) : base;
  const table: TableInfo = game.message
    ? { ...seated, status: "playing", you: { ...seated.you, canStart: false } }
    : seated;
  return {
    table,
    game: game.message,
    onAction: game.act,
    onStart: () => game.begin(seed ?? `sample ${Date.now()}`),
    onFillBots: () => setBots(true),
    onSit: null,
    // Only the server can send an email. The form then says "sent".
    onSendInvite: () => {},
  };
}
