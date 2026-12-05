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
import type { TableInfo } from "@charbarg/protocol";
import { Navigate, useParams } from "react-router";
import { useI18n } from "../i18n/I18n.tsx";
import type { Lang } from "../i18n/format.ts";
import { HokmTableView } from "../screens/table/HokmTableScreen.tsx";
import type { GameEnd } from "../screens/table/moments/MatchEnd.tsx";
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
import { sampleMe } from "./people.ts";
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
}

/** The pictures a step of the game gives, as the table screen makes them. */
function framesOf(state: HokmState, events: HokmEvent[] = []): TableFrame[] {
  return framesFor(
    null,
    sampleMessage({ id: "moment", state, seq: 0, events, now: 0 }, null),
  );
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

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** Before the game: two seats are empty, the start button is dimmed. */
  wait: (lang) => ({ table: sampleTableWaiting(lang), frame: null }),
  /** Before the game: bots took the empty seats, I can start. */
  "wait-bots": (lang) => ({
    table: withBots(sampleTableWaiting(lang)),
    frame: null,
  }),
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
};

export const SAMPLE_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, frame, end } = props.moment;
  const talk = useSampleTalk(lang, table);
  return (
    <HokmTableView
      me={sampleMe(lang)}
      table={table}
      frame={frame}
      seatMap={null}
      secondsLeft={null}
      {...talk}
      onAction={() => {}}
      onSendInvite={() => {}}
      onStart={() => {}}
      onFillBots={() => {}}
      onSit={null}
      end={end ?? null}
      onPlayAgain={() => {}}
      onSeeAccounts={() => {}}
      accounts
      onLeave={() => {}}
    />
  );
}

export function SampleMomentPage() {
  const { lang } = useI18n();
  const { moment = "" } = useParams();
  const make = MOMENTS[moment];
  if (!make) return <Navigate to="/" replace />;
  return <MomentView key={moment} moment={make(lang)} />;
}
