import {
  shelem,
  shelemBot,
  type ShelemHandSummary,
  type ShelemState,
  type ShelemView,
  type ShelemEvent,
} from "@charbarg/engine";
import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import { useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { useI18n } from "../../i18n/I18n.tsx";
import type { Lang } from "../../i18n/format.ts";
import type { Debt } from "../../screens/lobby/lobby.ts";
import type { TimedOut } from "../../screens/table/bidding/TimedOut.tsx";
import { HAND_RESULT_MS } from "../../screens/table/hokmTable.ts";
import {
  framesFor,
  type ShelemFrame,
} from "../../screens/table/shelem/shelemTable.ts";
import {
  ShelemTableScreen,
  ShelemTableView,
} from "../../screens/table/shelem/ShelemTableScreen.tsx";
import type { GameEnd } from "../../screens/table/tableScreen.ts";
import { useToast } from "../../ui/Toast.tsx";
import { sampleChat } from "../hokm.ts";
import { sampleMe, samplePeople } from "../people.ts";
import { sampleMessageOf, useSampleGame } from "../sampleGame.ts";
import { useSampleTalk, withBots } from "../table.tsx";
import {
  sampleShelemBidding,
  sampleShelemChat,
  sampleShelemHistory,
  sampleShelemLastCall,
  sampleShelemLead,
  sampleShelemPlay,
  sampleShelemStep,
  sampleShelemTable,
  sampleShelemWidow,
  SHELEM_TABLE_ID,
  type PastShelemHand,
} from "./game.ts";

/*
 * The sample pages of the Shelem table, under /sample/shelem. They need
 * no server.
 * - /play: the table of the design in the middle of a hand. The real
 *   rules run in the browser, and bots play the other seats.
 * - /new: my own table before the game. The game starts here.
 * - /moments/<name>: one moment of the table as a fixed picture, for
 *   review and for the comparison with the mockup.
 */

/** The id of the sample Shelem table where no game is in play yet. */
const NEW_TABLE_ID = "new";

/** My own Shelem table before the game: my partner is here, two seats are empty. */
function sampleShelemWaiting(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  const table = sampleShelemTable(lang);
  const person = (user: (typeof p)["ali"]): SeatInfo => ({
    kind: "person",
    user,
    guest: false,
    connected: true,
    keptUntil: null,
    chips: null,
  });
  return {
    ...table,
    id: NEW_TABLE_ID,
    host: p.ali,
    botsAllowed: true,
    turnSeconds: null,
    status: "waiting",
    seats: [
      person(p.ali),
      { kind: "empty" },
      person(p.kaveh),
      { kind: "empty" },
    ],
    watchers: [],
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
 * What a match adds to who owes whom: each player of the team that lost
 * owes the stake to one player of the team that won, in the fixed pairs
 * of seats 0 and 1, and seats 2 and 3. `won`: my team won.
 */
export function sampleShelemDebts(
  lang: Lang,
  stake: number,
  won: boolean,
): Debt[] | null {
  if (stake === 0) return null;
  const p = samplePeople(lang);
  const pairs = [
    [p.roya, p.ali],
    [p.farhad, p.kaveh],
  ] as const;
  return pairs.map(([they, we]) =>
    won
      ? { from: they, to: we, amount: stake }
      : { from: we, to: they, amount: stake },
  );
}

/** The chat of the Shelem table, and what I wrote in this visit. */
export function useShelemTalk(lang: Lang, table: TableInfo) {
  const talk = useSampleTalk(lang, table);
  return {
    ...talk,
    chat: [
      ...sampleShelemChat(lang),
      ...talk.chat.slice(sampleChat(lang).length),
    ],
  };
}

function SampleShelemTablePage() {
  const { t, lang } = useI18n();
  const { tableId = SHELEM_TABLE_ID } = useParams();
  const [search] = useSearchParams();
  const seed = search.get("seed");
  const waiting = tableId === NEW_TABLE_ID;
  const [bots, setBots] = useState(false);
  const base = waiting ? sampleShelemWaiting(lang) : sampleShelemTable(lang);
  const game = useSampleGame(
    shelem,
    shelemBot,
    base.options,
    base.turnSeconds,
    () => (waiting ? null : sampleShelemStep(sampleShelemPlay())),
  );
  const seated = bots ? withBots(base) : base;
  const table: TableInfo = game.message
    ? { ...seated, status: "playing", you: { ...seated.you, canStart: false } }
    : seated;
  const talk = useShelemTalk(lang, table);
  const toast = useToast();
  const navigate = useNavigate();
  const result = game.message?.view.result;
  const begin = () => game.begin(seed ?? `sample ${Date.now()}`);
  return (
    <ShelemTableScreen
      me={sampleMe(lang)}
      table={table}
      game={game.message}
      {...talk}
      connected
      end={
        result
          ? {
              reason: "finished",
              debts: sampleShelemDebts(lang, table.stake, result.winner === 0),
              leftBy: null,
            }
          : null
      }
      onAction={game.act}
      onStart={begin}
      onFillBots={() => setBots(true)}
      onSit={null}
      // Only the server can send an email. The form then says "sent".
      onSendInvite={() => {}}
      // At my own table the next match waits for my start. At the table
      // of the design the host starts it at once.
      onPlayAgain={waiting ? game.clear : begin}
      // The page of who owes whom is not built yet.
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

function KeyedTablePage() {
  const { tableId } = useParams();
  return <SampleShelemTablePage key={tableId} />;
}

/** One moment: the table, and the picture of the game if one is in play. */
interface Moment {
  table: TableInfo;
  frame: ShelemFrame | null;
  /** How the game ended, for the moments after a game. */
  end?: GameEnd;
  /** The time of a player ran out, and the game acted for them. */
  timedOut?: TimedOut<ShelemEvent>;
}

/** The view a seat, or a person who watches, has of a state. */
function viewOf(
  state: ShelemState,
  viewer: number | "spectator" = 0,
): ShelemView {
  return sampleMessageOf(shelem, sampleShelemStep(state), null, viewer).view;
}

/** The picture of a state as it is now, for my seat. */
function liveFrame(view: ShelemView): ShelemFrame {
  return {
    view,
    wonBy: null,
    fresh: false,
    handEnded: null,
    allPassed: null,
    holdMs: 0,
    live: true,
  };
}

/**
 * The pictures of the moment when Farhad passes as the third of three,
 * as I see it: the pad with the three passes and nothing for me, the
 * dealer, then the words on the cloth, and the new deal.
 */
function allPassedFrames(): ShelemFrame[] {
  const last = sampleShelemLastCall();
  const step = shelem.apply(last, 3, { type: "pass" });
  return framesFor(
    sampleMessageOf(shelem, sampleShelemStep(last), null),
    sampleMessageOf(
      shelem,
      { ...sampleShelemStep(step.state), seq: 1, events: step.events },
      null,
    ),
  );
}

/** A view of the sample hand with no cards left and nothing to do. */
function emptyView(over: Partial<ShelemView>): ShelemView {
  return {
    ...viewOf(sampleShelemPlay()),
    turn: null,
    hand: [],
    cardCounts: [0, 0, 0, 0],
    trick: [],
    legalActions: [],
    ...over,
  };
}

/** The picture of the end of the sixth hand: the layer with its result. */
function handEndFrame(hand: PastShelemHand): ShelemFrame {
  const summary: ShelemHandSummary = sampleShelemHistory([hand]).at(-1)!;
  return {
    ...liveFrame(
      emptyView({
        declarer: summary.declarer,
        bid: summary.bid,
        trump: summary.trump,
        trickPoints: summary.made,
        score: summary.score,
      }),
    ),
    handEnded: summary,
    holdMs: HAND_RESULT_MS,
    live: false,
  };
}

/** The picture of a match that is over, after the hands in `more`. */
function matchEndFrame(more: readonly PastShelemHand[]): ShelemFrame {
  const history = sampleShelemHistory(more);
  const last = history.at(-1)!;
  return liveFrame(
    emptyView({
      phase: "finished",
      handNumber: last.handNumber,
      declarer: last.declarer,
      bid: last.bid,
      trump: last.trump,
      trickPoints: last.made,
      score: last.score,
      history,
      result: {
        winner: last.score[0] > last.score[1] ? 0 : 1,
        score: last.score,
      },
    }),
  );
}

/** I lead the ace of hearts, the first card of the hand: its pictures. */
function trumpSceneFrames(): ShelemFrame[] {
  const before = sampleShelemLead();
  const step = shelem.apply(before, 0, { type: "playCard", card: "AH" });
  return framesFor(
    sampleMessageOf(shelem, sampleShelemStep(before), null),
    sampleMessageOf(
      shelem,
      { ...sampleShelemStep(step.state), events: step.events },
      null,
    ),
  );
}

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** Before the game: two seats are empty. */
  wait: (lang) => ({ table: sampleShelemWaiting(lang), frame: null }),
  /** The bidding: the highest call is 115 by Roya, and I call now. */
  bid: (lang) => ({
    table: sampleShelemTable(lang),
    frame: framesFor(
      null,
      sampleMessageOf(shelem, sampleShelemStep(sampleShelemBidding()), null),
    )[0]!,
  }),
  /** The bidding as Kaveh sees it, who passed: I call, he waits. */
  "bid-wait": (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemBidding(), 2)),
  }),
  /** Nobody has bid. Farhad calls before the dealer, as he sees it. */
  "last-call": (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemLastCall(), 3)),
  }),
  /** All three passed: the pad shows the three passes for a moment. */
  "all-passed": (lang) => ({
    table: sampleShelemTable(lang),
    frame: allPassedFrames()[0]!,
  }),
  /** Then the cloth says that the same dealer deals again. */
  "all-passed-note": (lang) => ({
    table: sampleShelemTable(lang),
    frame: allPassedFrames()[1]!,
  }),
  /** I won the bidding with 120 and must put 4 of my 16 cards down. */
  widow: (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemWidow())),
  }),
  /** The same moment for Roya: she waits while I put 4 cards down. */
  "widow-wait": (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemWidow(), 1)),
  }),
  /** My first card makes the trump. */
  lead: (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemLead())),
  }),
  /** I led the ace of hearts: hearts stands large in the middle. */
  "trump-scene": (lang) => ({
    table: sampleShelemTable(lang),
    frame: trumpSceneFrames()[1]!,
  }),
  /** The same, a moment later: the suit goes to its corner. */
  "trump-scene-move": (lang) => ({
    table: sampleShelemTable(lang),
    frame: trumpSceneFrames()[2]!,
  }),
  /** The middle of a hand: I must follow clubs. */
  play: (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemPlay())),
  }),
  /** The middle of a hand for a person who watches. */
  watch: (lang) => ({
    table: {
      ...sampleShelemTable(lang),
      you: {
        seat: null,
        isHost: false,
        canSit: false,
        canStart: false,
        canInvite: false,
        canArrange: false,
        invited: null,
        left: null,
      },
    },
    frame: liveFrame(viewOf(sampleShelemPlay(), "spectator")),
  }),
  /** The end of a hand: I bid 120 and we made 130. */
  made: (lang) => ({
    table: sampleShelemTable(lang),
    frame: handEndFrame([0, 120, "H", [130, 35], [130, 35]]),
  }),
  /** The end of a hand: Roya bid 125, they made 75, and it costs double. */
  fail: (lang) => ({
    table: sampleShelemTable(lang),
    frame: handEndFrame([1, 125, "C", [90, 75], [90, -250]]),
  }),
  /** The end of the match: we won 1235 to 40 in 10 hands, for a stake. */
  "match-end": (lang) => {
    const table = sampleShelemTable(lang);
    return {
      table,
      frame: matchEndFrame([
        [0, 120, "H", [130, 35], [130, 35]],
        [1, 125, "C", [90, 75], [90, -250]],
        [2, 130, "S", [145, 20], [145, 20]],
        [3, 100, "D", [60, 105], [60, 105]],
        [0, "shelem", "H", [165, 0], [330, 0]],
      ]),
      end: {
        reason: "finished",
        debts: sampleShelemDebts(lang, table.stake, true),
        leftBy: null,
      },
    };
  },
  /** The end of a match we lost, with our score below zero. */
  "match-end-lost": (lang) => {
    const table = sampleShelemTable(lang);
    return {
      table,
      frame: matchEndFrame([
        [0, 120, "H", [75, 90], [-240, 90]],
        [0, "shelem", "H", [150, 15], [-330, 15]],
        [1, "blindShelem", "C", [0, 165], [0, 660]],
        [3, 130, "D", [20, 145], [20, 145]],
        [1, 120, "S", [30, 135], [30, 135]],
      ]),
      end: {
        reason: "finished",
        debts: sampleShelemDebts(lang, table.stake, false),
        leftBy: null,
      },
    };
  },
  /** My time ran out with 16 cards: the game put 4 down, and I lead. */
  "timed-out": (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemLead())),
    timedOut: { seat: 0, events: [{ type: "discarded", seat: 0, count: 4 }] },
  }),
  /** The time of Kaveh ran out in the bidding: the game passed for him. */
  "timed-out-other": (lang) => ({
    table: sampleShelemTable(lang),
    frame: liveFrame(viewOf(sampleShelemBidding())),
    timedOut: { seat: 2, events: [{ type: "passed", seat: 2 }] },
  }),
};

/** The names of the sample moments of the Shelem table. */
export const SAMPLE_SHELEM_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, frame, end, timedOut } = props.moment;
  const talk = useShelemTalk(lang, table);
  return (
    <ShelemTableView
      me={sampleMe(lang)}
      table={table}
      frame={frame}
      seatMap={null}
      players={null}
      timedOut={timedOut ?? null}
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
      notice={null}
      onLeave={() => {}}
    />
  );
}

function SampleShelemMomentPage() {
  const { lang } = useI18n();
  const { moment = "" } = useParams();
  const make = MOMENTS[moment];
  if (!make) return <Navigate to="/" replace />;
  return <MomentView key={moment} moment={make(lang)} />;
}

/** The sample pages of the Shelem table. */
export function SampleShelemRoutes() {
  return (
    <Routes>
      <Route path="/moments/:moment" element={<SampleShelemMomentPage />} />
      {/* The key gives each table its own game. */}
      <Route path="/:tableId" element={<KeyedTablePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
