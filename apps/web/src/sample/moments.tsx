import {
  hokm,
  type Card,
  type HokmDraw,
  type HokmEvent,
  type HokmHandSummary,
  type HokmState,
  type HokmView,
  type Seat,
} from "@charbarg/engine";
import type { Me, SeatInfo, TableInfo } from "@charbarg/protocol";
import { useState } from "react";
import type { InviteNote } from "../api/invited.ts";
import { InviteNotes } from "../screens/shell/InviteNotes.tsx";
import { Navigate, useParams } from "react-router";
import { useI18n } from "../i18n/I18n.tsx";
import type { Lang } from "../i18n/format.ts";
import { HokmTableView } from "../screens/table/HokmTableScreen.tsx";
import type { Debt } from "../screens/lobby/lobby.ts";
import type { GameEnd } from "../screens/table/tableScreen.ts";
import type { TableNotice } from "../screens/table/moments/Notice.tsx";
import {
  framesFor,
  HAND_RESULT_MS,
  type TableFrame,
} from "../screens/table/hokmTable.ts";
import {
  sampleFirstHand,
  sampleHistory,
  sampleHokmState,
  sampleMessage,
  type PastHand,
} from "./hokm.ts";
import { sampleTables } from "./lobby.ts";
import { sampleInvitedTable, sampleInviteNote } from "./invited.ts";
import { useSampleMembers } from "./members.ts";
import { sampleMe, samplePeople } from "./people.ts";
import {
  sampleMatchDebts,
  sampleTableInPlay,
  sampleTableWaiting,
  useSampleTalk,
  withBots,
} from "./table.tsx";

/*
 * Fixed pictures of the Hokm table, one for each moment of the design,
 * at /sample/moments/<name>. Nothing moves in them: they are for review
 * and for the comparison with the mockup. The same moments play for real
 * at /sample/tables/new.
 */

/** One moment: the table, and the picture of the game if one is in play. */
interface Moment {
  table: TableInfo;
  frame: TableFrame | null;
  /** How the game ended, for the moments after a game. */
  end?: GameEnd;
  /** News on the cloth. */
  notice?: TableNotice;
  /** The time of a player ran out: the seat, and the card the game played. */
  timedOut?: { seat: Seat; card: Card };
  /** The seconds left of my turn, when the countdown shows. */
  seconds?: number;
  /** I am a guest of this table, with this name. */
  guest?: string;
  /** My match ended while I was away: what it added to who owes whom. */
  awayEnd?: readonly Debt[];
  /** The table is open in too many other tabs: this page was closed. */
  elsewhere?: boolean;
  /** I watch, and a seat is free for me. */
  canSit?: boolean;
  /** The table where I sit now, when a bot holds my seat at this one. */
  otherTable?: { id: string; name: string };
  /** Someone invited me to another table just now: the note about it. */
  invite?: InviteNote;
}

/** The pictures a step of the game gives, as the table screen makes them. */
function framesOf(state: HokmState, events: HokmEvent[] = []): TableFrame[] {
  return framesFor(
    null,
    sampleMessage({ id: "moment", state, seq: 0, events, now: 0 }, null),
  );
}

/** Babak, the Hakem, names hearts: the pictures of that step. */
function trumpSceneFrames(): TableFrame[] {
  const before = sampleFirstHand(1, ["KS", "9S", "QH", "5H", "AC"]);
  const step = hokm.apply(before, 1, { type: "chooseTrump", suit: "H" });
  return framesOf(step.state, step.events);
}

/** The cards that find the first Hakem in the design: Babak gets the ace. */
const FIRST_DRAWS: HokmDraw[] = (
  ["9D", "4C", "KS", "7H", "JC", "TD", "3S", "6H", "QD", "AS"] as const
).map((card, index) => ({ seat: index % 4, card }));

/**
 * The picture of the end of a hand: the layer with the result, over the
 * table of that hand. `mine` are the cards I still hold.
 */
function handEndFrame(
  mine: Card[],
  hand: Omit<HokmHandSummary, "points"> & { nextHakem: Seat },
): TableFrame {
  const { nextHakem, ...rest } = hand;
  const summary: HokmHandSummary = {
    ...rest,
    points: hand.kot === "hakemKot" ? 3 : hand.kot === "kot" ? 2 : 1,
  };
  const view: HokmView = {
    ...hokm.view(sampleHokmState(), 0),
    handNumber: hand.handNumber,
    hakem: hand.hakem,
    trump: hand.trump,
    turn: null,
    hand: mine,
    cardCounts: [0, 1, 2, 3].map(() => mine.length),
    trick: [],
    tricksWon: hand.tricksWon,
    score: hand.score,
    history: sampleHistory(hand.handNumber - 1),
    legalActions: [],
  };
  return {
    view,
    deal: null,
    wonBy: null,
    fresh: false,
    handEnded: summary,
    nextHakem,
    holdMs: HAND_RESULT_MS,
    live: false,
  };
}

/** The same table with another person, a bot or nobody in one seat. */
function withSeat(table: TableInfo, index: number, seat: SeatInfo): TableInfo {
  return {
    ...table,
    seats: table.seats.map((old, at) => (at === index ? seat : old)),
  };
}

/** The picture of a match that is over, after the hands in `more`. */
function matchEndFrame(more: readonly PastHand[]): TableFrame {
  const history = sampleHistory(undefined, more);
  const last = history.at(-1)!;
  const view: HokmView = {
    ...hokm.view(sampleHokmState(), 0),
    phase: "finished",
    handNumber: last.handNumber,
    hakem: last.hakem,
    trump: last.trump,
    turn: null,
    hand: [],
    cardCounts: [0, 0, 0, 0],
    trick: [],
    tricksWon: last.tricksWon,
    score: last.score,
    history,
    legalActions: [],
    result: { winner: last.winner, score: last.score },
  };
  return {
    view,
    deal: null,
    wonBy: null,
    fresh: false,
    handEnded: null,
    nextHakem: null,
    holdMs: 0,
    live: true,
  };
}

/**
 * "Quick Hokm", the open table of Omid, with these people in its seats.
 * Seat 0 is at the bottom of the cloth, seat 1 on the right, seat 2 at
 * the top, seat 3 on the left. `mine` is my seat, or `null` when I watch.
 */
function quickHokm(
  lang: Lang,
  people: readonly (keyof ReturnType<typeof samplePeople> | null)[],
  mine: number | null,
): TableInfo {
  const p = samplePeople(lang);
  const table = sampleTables(lang).find((one) => one.id === "t2")!;
  return {
    ...table,
    seats: people.map((name) =>
      name === null
        ? { kind: "empty" }
        : {
            kind: "person",
            user: p[name],
            guest: false,
            connected: true,
            keptUntil: null,
            chips: null,
          },
    ),
    // A person who watches is in the list of the people who watch.
    watchers: mine === null ? [p.ali] : [],
    you: {
      seat: mine,
      isHost: false,
      canSit: mine === null && people.includes(null),
      canStart: false,
      canInvite: mine !== null,
      canArrange: false,
      invited: null,
      left: null,
    },
  };
}

/** The sample hand one card later: I played the 7 of clubs, Babak is next. */
function afterMyCard(): HokmState {
  const state = sampleHokmState();
  const [mine, ...others] = state.hands;
  return {
    ...state,
    turn: 1,
    hands: [mine!.filter((card) => card !== "7C"), ...others].map(
      (hand, seat) => (seat === 1 ? [...hand, "TC" as const] : hand),
    ),
    trick: [
      { seat: 2, card: "KC" },
      { seat: 3, card: "4C" },
      { seat: 0, card: "7C" },
    ],
  };
}

/** "Quick Hokm" in play, where a bot plays in my seat and I watch. */
function seatBotMoment(
  lang: Lang,
  canSit: boolean,
  why: "away" | "left" = "away",
): Moment {
  const p = samplePeople(lang);
  const seated = quickHokm(lang, ["kaveh", "leila", "omid", "nasrin"], null);
  // The server says why I gave up the seat, and in which game.
  const table = {
    ...seated,
    you: { ...seated.you, left: { at: 0, why, gameId: "moment" } },
  };
  const message = sampleMessage(
    { id: "moment", state: sampleHokmState(), seq: 0, events: [], now: 0 },
    null,
  );
  return {
    table: {
      ...withSeat(table, 0, { kind: "bot", standsInFor: p.ali, chips: null }),
      status: "playing",
      watchers: [p.ali, p.saman, p.roya],
    },
    frame: framesFor(null, {
      ...message,
      view: hokm.view(sampleHokmState(), "spectator"),
    })[0]!,
    canSit,
  };
}

/** I play the ace of clubs on three clubs: the pictures of that step. */
function trickWonFrames(): TableFrame[] {
  const before = sampleHokmState();
  const step = hokm.apply(before, 0, { type: "playCard", card: "AC" });
  const at = (state: HokmState, seq: number, events: HokmEvent[]) =>
    sampleMessage({ id: "moment", state, seq, events, now: 0 }, null);
  return framesFor(at(before, 0, []).view, at(step.state, 1, step.events));
}

/** The sample hand a moment later: I won the trick and led the queen. */
function afterMyLead(): HokmState {
  const won = hokm.apply(sampleHokmState(), 0, {
    type: "playCard",
    card: "AC",
  });
  return hokm.apply(won.state, 0, { type: "playCard", card: "QH" }).state;
}

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** A trick of one card: I led, and Babak is next. */
  "trick-one": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(afterMyLead())[0]!,
  }),
  /** A trick of two cards: I led, Babak played, and Shirin is next. */
  "trick-two": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(
      hokm.apply(afterMyLead(), 1, { type: "playCard", card: "AH" }).state,
    )[0]!,
  }),
  /** A trick of three cards: it is my turn. */
  "trick-three": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(sampleHokmState())[0]!,
  }),
  /** A trick of four cards: my ace wins it, and has the outline. */
  "trick-four": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: trickWonFrames().find((frame) => frame.wonBy !== null)!,
  }),
  /** Before the game: two seats are empty, the start button is dimmed. */
  wait: (lang) => ({ table: sampleTableWaiting(lang), frame: null }),
  /** Before the game: bots took the empty seats, I can start. */
  "wait-bots": (lang) => ({
    table: withBots(sampleTableWaiting(lang)),
    frame: null,
  }),
  /** Before the game at the table of Omid: I sat down, and I am not the host. */
  "wait-seated": (lang) => ({
    table: quickHokm(lang, ["ali", "leila", "omid", null], 0),
    frame: null,
  }),
  /** Before the game at the table of Omid: I watch, and two seats are free. */
  "wait-watch": (lang) => ({
    table: quickHokm(lang, [null, "leila", "omid", null], null),
    frame: null,
    canSit: true,
  }),
  /**
   * Before the game at the table of Omid: he invited me, I came to
   * look, and I can sit down.
   */
  "wait-invited": (lang) => {
    const table = quickHokm(lang, [null, "leila", "omid", null], null);
    return {
      table: {
        ...table,
        you: {
          ...table.you,
          invited: { by: samplePeople(lang).omid, at: Date.now() - 60_000 },
        },
      },
      frame: null,
      canSit: true,
    };
  },
  /**
   * In the middle of a hand, Omid invites me to his table. I sit here:
   * the note says so, and it has no way to the other table.
   */
  invited: (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(sampleHokmState())[0]!,
    invite: sampleInviteNote(
      sampleInvitedTable(lang, Date.now(), "t2", "omid", false),
    ),
  }),
  /** The same table in play: I watch, and all seats are taken. */
  watch: (lang) => {
    const p = samplePeople(lang);
    const table = quickHokm(lang, ["kaveh", "leila", "omid", "nasrin"], null);
    const message = sampleMessage(
      { id: "moment", state: sampleHokmState(), seq: 0, events: [], now: 0 },
      null,
    );
    return {
      table: {
        ...table,
        status: "playing",
        watchers: [p.ali, p.saman, p.roya],
      },
      frame: framesFor(null, {
        ...message,
        view: hokm.view(sampleHokmState(), "spectator"),
      })[0]!,
    };
  },
  /** A bot plays in my seat: I was away too long. I can take it back. */
  "seat-bot": (lang) => seatBotMoment(lang, true),
  /** A bot plays in my seat: I left the match myself. */
  "seat-left": (lang) => seatBotMoment(lang, true, "left"),
  /** A bot plays in my seat, and I sit at another table now. */
  "seat-busy": (lang) => ({
    ...seatBotMoment(lang, false),
    otherTable: sampleTableInPlay(lang),
  }),
  /** I am a guest at the table: no lobby, and a line about my result. */
  guest: (lang) => {
    const name = lang === "fa" ? "سینا" : "Sina";
    const table = sampleTableInPlay(lang);
    return {
      table: withSeat(table, 0, {
        kind: "person",
        user: { ...samplePeople(lang).ali, name },
        guest: true,
        connected: true,
        keptUntil: null,
        chips: null,
      }),
      frame: framesOf(sampleHokmState())[0]!,
      seconds: 6,
      guest: name,
    };
  },
  /** The first Hakem is found: the ace lies in front of Babak. */
  deal: (lang) => ({
    table: sampleTableInPlay(lang),
    // The last picture of the search: all cards, with the ace.
    frame: framesOf(sampleFirstHand(1, ["KS", "9S", "QH", "5H", "AC"]), [
      { type: "hakemChosen", hakem: 1, draws: FIRST_DRAWS },
    ])[FIRST_DRAWS.length]!,
  }),
  /** I am the Hakem and choose the trump from my first five cards. */
  trump: (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(sampleFirstHand(0, ["AS", "KS", "9S", "QH", "7D"]))[0]!,
  }),
  /** Babak chose the trump: the suit stands large in the middle. */
  "trump-scene": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: trumpSceneFrames()[0]!,
  }),
  /** The same, a moment later: the suit goes to its corner. */
  "trump-scene-move": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: trumpSceneFrames()[1]!,
  }),
  /** Babak is the Hakem. I wait with my first five cards. */
  "trump-wait": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(sampleFirstHand(1, ["KS", "9S", "QH", "5H", "AC"]))[0]!,
  }),
  /** The end of a hand: we win 7 to 4, and the Hakem moves on. */
  "hand-end": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: handEndFrame(["JD", "6D"], {
      handNumber: 10,
      hakem: 1,
      trump: "H",
      tricksWon: [7, 4],
      winner: 0,
      kot: "none",
      score: [5, 5],
      nextHakem: 2,
    }),
  }),
  /** Kot: I am the Hakem and we take all seven tricks. I stay the Hakem. */
  "hand-end-kot": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: handEndFrame(["QH", "5H", "7C", "JD", "6D", "3D"], {
      handNumber: 8,
      hakem: 0,
      trump: "S",
      tricksWon: [7, 0],
      winner: 0,
      kot: "kot",
      score: [6, 3],
      nextHakem: 0,
    }),
  }),
  /** Hakem Koti: I am the Hakem and we take no trick. */
  "hand-end-hakem-koti": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: handEndFrame(["QH", "5H", "7C", "JD", "6D", "3D"], {
      handNumber: 8,
      hakem: 0,
      trump: "S",
      tricksWon: [0, 7],
      winner: 1,
      kot: "hakemKot",
      score: [4, 6],
      nextHakem: 1,
    }),
  }),
  /** The end of the match: we won 7 to 5 in 12 hands, for a stake. */
  "match-end": (lang) => {
    const table = sampleTableInPlay(lang);
    return {
      table,
      frame: matchEndFrame([
        [1, "H", [7, 4]],
        [2, "C", [7, 5]],
        [2, "D", [7, 6]],
      ]),
      end: {
        reason: "finished",
        debts: sampleMatchDebts(lang, table.stake, true),
        leftBy: null,
      },
    };
  },
  /** The end of a match with no stake: they won 7 to 5 in 11 hands. */
  "match-end-no-stake": (lang) => ({
    table: { ...sampleTableInPlay(lang), stake: 0 },
    frame: matchEndFrame([
      [1, "H", [7, 3]],
      // Babak is the Hakem and they take all seven tricks: Kot, 2 points.
      [1, "S", [0, 7]],
    ]),
    end: { reason: "finished", debts: null, leftBy: null },
  }),
  /** My time ran out: the game played a card for me, and Babak is next. */
  "timeout-you": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(afterMyCard())[0]!,
    timedOut: { seat: 0, card: "7C" },
  }),
  /** The time of Mina ran out: the game played her card, and it is my turn. */
  "timeout-other": (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(sampleHokmState())[0]!,
    timedOut: { seat: 3, card: "4C" },
    seconds: 6,
  }),
  /** Mina left a table with bots: a bot plays in her seat. */
  "left-bot": (lang) => {
    const p = samplePeople(lang);
    return {
      // A bot can only sit in at a table that allows bots.
      table: withSeat({ ...sampleTableInPlay(lang), botsAllowed: true }, 3, {
        kind: "bot",
        standsInFor: p.mina,
        chips: null,
      }),
      frame: framesOf(sampleHokmState())[0]!,
      notice: { kind: "left", name: p.mina.name },
    };
  },
  /** Mina left a table without bots: the match ended there. */
  "left-end": (lang) => {
    const p = samplePeople(lang);
    const table = withSeat(sampleTableInPlay(lang), 3, { kind: "empty" });
    return {
      table,
      frame: framesOf(sampleHokmState())[0]!,
      end: {
        reason: "player_left",
        leftBy: p.mina.name,
        debts: [
          { from: p.mina, to: p.ali, amount: table.stake },
          { from: p.mina, to: p.shirin, amount: table.stake },
        ],
      },
    };
  },
  /** Mina lost the connection. The game goes on. */
  "lost-connection": (lang) => {
    const p = samplePeople(lang);
    return {
      table: withSeat(sampleTableInPlay(lang), 3, {
        kind: "person",
        user: p.mina,
        guest: false,
        connected: false,
        keptUntil: null,
        chips: null,
      }),
      frame: framesOf(sampleHokmState())[0]!,
      notice: { kind: "away", name: p.mina.name, seconds: 96 },
      seconds: 6,
    };
  },
  /** The same at a table with bots: a bot will take her seat. */
  "lost-connection-bots": (lang) => {
    const p = samplePeople(lang);
    const table = quickHokm(lang, ["ali", "leila", "omid", "nasrin"], 0);
    return {
      table: {
        ...withSeat(table, 3, {
          kind: "person",
          user: p.nasrin,
          guest: false,
          connected: false,
          keptUntil: null,
          chips: null,
        }),
        status: "playing",
        turnSeconds: 20,
        watchers: [p.saman, p.roya],
      },
      frame: framesOf(sampleHokmState())[0]!,
      notice: { kind: "away", name: p.nasrin.name, seconds: 96 },
      seconds: 6,
    };
  },
  /** I was away too long at a table with no bots: the match ended. */
  "away-end": (lang) => {
    const p = samplePeople(lang);
    const table = withSeat(sampleTableInPlay(lang), 0, { kind: "empty" });
    return {
      table: {
        ...table,
        status: "waiting",
        you: { ...table.you, seat: null, canSit: true },
      },
      frame: null,
      canSit: true,
      awayEnd: [
        { from: p.ali, to: p.babak, amount: table.stake },
        { from: p.ali, to: p.mina, amount: table.stake },
      ],
    };
  },
  /** My connection is back: I have my seat and my cards. */
  back: (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(sampleHokmState())[0]!,
    notice: { kind: "back" },
    seconds: 6,
  }),
  /** My own connection is lost. The page tries again. */
  offline: (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(afterMyCard())[0]!,
    notice: { kind: "offline", seconds: 96 },
  }),
  /**
   * A table with no turn timer: my turn has taken more than four
   * minutes, and its last minute counts down.
   */
  "last-minute": (lang) => ({
    table: { ...sampleTableInPlay(lang), turnSeconds: null },
    frame: framesOf(sampleHokmState())[0]!,
    seconds: 47,
  }),
  /** The table is open in too many other tabs, and this page stopped. */
  elsewhere: (lang) => ({
    table: sampleTableInPlay(lang),
    frame: framesOf(afterMyCard())[0]!,
    elsewhere: true,
  }),
};

export const SAMPLE_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, frame, end, timedOut } = props.moment;
  const talk = useSampleTalk(lang, table);
  const members = useSampleMembers();
  const { guest } = props.moment;
  const me: Me = guest
    ? { ...sampleMe(lang), name: guest, role: "guest", email: null }
    : sampleMe(lang);
  const [noteOpen, setNoteOpen] = useState(true);
  const { invite } = props.moment;
  return (
    <>
      {invite && (
        <InviteNotes
          notes={noteOpen ? [invite] : []}
          seatedAt={table.you.seat === null ? null : table.id}
          hereId={table.id}
          onSit={() => setNoteOpen(false)}
          onSee={() => setNoteOpen(false)}
          onClose={() => setNoteOpen(false)}
        />
      )}
      <HokmTableView
        me={me}
        guestEmail={guest ? "sina@example.com" : null}
        // Only the server can change a name. The sheet then closes.
        onRename={guest ? async () => {} : undefined}
        table={table}
        frame={frame}
        seatMap={null}
        secondsLeft={props.moment.seconds ?? null}
        {...talk}
        onAction={() => {}}
        onSendInvite={() => {}}
        members={guest ? null : members}
        onStart={() => {}}
        onFillBots={() => {}}
        onSit={props.moment.canSit ? () => {} : null}
        otherTable={props.moment.otherTable}
        end={end ?? null}
        onPlayAgain={() => {}}
        onSeeAccounts={() => {}}
        notice={props.moment.notice ?? null}
        timedOut={
          timedOut && {
            seat: timedOut.seat,
            events: [{ type: "cardPlayed", ...timedOut }],
          }
        }
        onLeave={() => {}}
        onRetry={() => {}}
        elsewhere={props.moment.elsewhere ? () => {} : null}
        awayEnd={
          props.moment.awayEnd && {
            stake: table.stake,
            debts: props.moment.awayEnd,
            onClose: () => {},
            onSeeAccounts: () => {},
          }
        }
      />
    </>
  );
}

export function SampleMomentPage() {
  const { lang } = useI18n();
  const { moment = "" } = useParams();
  const make = MOMENTS[moment];
  if (!make) return <Navigate to="/" replace />;
  return <MomentView key={moment} moment={make(lang)} />;
}
