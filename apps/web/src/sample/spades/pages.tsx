import {
  spades,
  spadesBot,
  type SpadesState,
  type SpadesView,
  type SpadesEvent,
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
import type { SpadesFrame } from "../../screens/table/spades/spadesTable.ts";
import {
  SpadesTableScreen,
  SpadesTableView,
} from "../../screens/table/spades/SpadesTableScreen.tsx";
import type { GameEnd } from "../../screens/table/tableScreen.ts";
import { useToast } from "../../ui/Toast.tsx";
import { sampleChat } from "../hokm.ts";
import { sampleMe, samplePeople } from "../people.ts";
import { sampleMessageOf, useSampleGame } from "../sampleGame.ts";
import { useSampleTalk, withBots } from "../table.tsx";
import {
  sampleSpadesBidding,
  sampleSpadesBlind,
  sampleSpadesChat,
  sampleSpadesHistory,
  sampleSpadesLead,
  sampleSpadesPlay,
  sampleSpadesStep,
  sampleSpadesTable,
  SPADES_TABLE_ID,
  type PastSpadesHand,
} from "./game.ts";

/*
 * The sample pages of the Spades table, under /sample/spades. They need
 * no server.
 * - /play: the table of the design in the middle of a hand. The real
 *   rules run in the browser, and bots play the other seats.
 * - /new: my own table before the game. The game starts here.
 * - /moments/<name>: one moment of the table as a fixed picture, for
 *   review and for the comparison with the mockup.
 */

/** The id of the sample Spades table where no game is in play yet. */
const NEW_TABLE_ID = "new";

/** My own Spades table before the game: my partner is here, two seats are empty. */
function sampleSpadesWaiting(lang: Lang): TableInfo {
  const p = samplePeople(lang);
  const table = sampleSpadesTable(lang);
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
      person(p.nasrin),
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
function sampleSpadesDebts(
  lang: Lang,
  stake: number,
  won: boolean,
): Debt[] | null {
  if (stake === 0) return null;
  const p = samplePeople(lang);
  // Nasrin plays against the bot of the same pair of seats: a bot that
  // held its seat from the start owes nothing and is owed nothing.
  return [
    won
      ? { from: p.saman, to: p.ali, amount: stake }
      : { from: p.ali, to: p.saman, amount: stake },
  ];
}

/** The chat of the Spades table, and what I wrote in this visit. */
function useSpadesTalk(lang: Lang, table: TableInfo) {
  const talk = useSampleTalk(lang, table);
  return {
    ...talk,
    chat: [
      ...sampleSpadesChat(lang),
      ...talk.chat.slice(sampleChat(lang).length),
    ],
  };
}

function SampleSpadesTablePage() {
  const { t, lang } = useI18n();
  const { tableId = SPADES_TABLE_ID } = useParams();
  const [search] = useSearchParams();
  const seed = search.get("seed");
  const waiting = tableId === NEW_TABLE_ID;
  const [bots, setBots] = useState(false);
  const base = waiting ? sampleSpadesWaiting(lang) : sampleSpadesTable(lang);
  const game = useSampleGame(
    spades,
    spadesBot,
    // Spades has no table settings.
    {},
    base.turnSeconds,
    () => (waiting ? null : sampleSpadesStep(sampleSpadesPlay())),
  );
  const seated = bots ? withBots(base) : base;
  const table: TableInfo = game.message
    ? { ...seated, status: "playing", you: { ...seated.you, canStart: false } }
    : seated;
  const talk = useSpadesTalk(lang, table);
  const toast = useToast();
  const navigate = useNavigate();
  const result = game.message?.view.result;
  const begin = () => game.begin(seed ?? `sample ${Date.now()}`);
  return (
    <SpadesTableScreen
      me={sampleMe(lang)}
      table={table}
      game={game.message}
      {...talk}
      connected
      end={
        result
          ? {
              reason: "finished",
              debts: sampleSpadesDebts(lang, table.stake, result.winner === 0),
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
  return <SampleSpadesTablePage key={tableId} />;
}

/** One moment: the table, and the picture of the game if one is in play. */
interface Moment {
  table: TableInfo;
  frame: SpadesFrame | null;
  /** How the game ended, for the moments after a game. */
  end?: GameEnd;
  /** The time of a player ran out, and the game acted for them. */
  timedOut?: TimedOut<SpadesEvent>;
}

/** The view a seat, or a person who watches, has of a state. */
function viewOf(
  state: SpadesState,
  viewer: number | "spectator" = 0,
): SpadesView {
  return sampleMessageOf(spades, sampleSpadesStep(state), null, viewer).view;
}

/** The picture of a state as it is now. */
function liveFrame(view: SpadesView): SpadesFrame {
  return {
    view,
    wonBy: null,
    fresh: false,
    handEnded: null,
    holdMs: 0,
    live: true,
  };
}

/** A view of the sample hand with no cards left and nothing to do. */
function emptyView(over: Partial<SpadesView>): SpadesView {
  return {
    ...viewOf(sampleSpadesPlay()),
    turn: null,
    hand: [],
    cardCounts: [0, 0, 0, 0],
    trick: [],
    legalActions: [],
    ...over,
  };
}

/** The picture of the end of the fifth hand: the layer with its result. */
function handEndFrame(hand: PastSpadesHand): SpadesFrame {
  const summary = sampleSpadesHistory(undefined, [hand]).at(-1)!;
  return {
    ...liveFrame(
      emptyView({
        bids: summary.bids,
        tricksWon: summary.tricksWon,
        bags: summary.bags,
        score: summary.score,
      }),
    ),
    handEnded: summary,
    holdMs: HAND_RESULT_MS,
    live: false,
  };
}

/** The picture of a match that is over, after the hands in `more`. */
function matchEndFrame(more: readonly PastSpadesHand[]): SpadesFrame {
  const history = sampleSpadesHistory(undefined, more);
  const last = history.at(-1)!;
  return liveFrame(
    emptyView({
      phase: "finished",
      handNumber: last.handNumber,
      bids: last.bids,
      tricksWon: last.tricksWon,
      bags: last.bags,
      score: last.score,
      history,
      result: {
        winner: last.score[0] > last.score[1] ? 0 : 1,
        score: last.score,
      },
    }),
  );
}

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** Before the game: two seats are empty. */
  wait: (lang) => ({ table: sampleSpadesWaiting(lang), frame: null }),
  /** The bidding: Nasrin bid 3, the bot bid 2, and I bid now. */
  bid: (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesBidding())),
  }),
  /** The same moment for Nasrin: she bid 3 and waits for me. */
  "bid-wait": (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesBidding(), 2)),
  }),
  /** My team is far behind: I look at my cards, or I bid Blind Nil. */
  blind: (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesBlind())),
  }),
  /** The same moment for Nasrin: her cards are face down while I bid. */
  "blind-wait": (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesBlind(), 2)),
  }),
  /** I lead, and spades are not broken. */
  lead: (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesLead())),
  }),
  /** The middle of a hand: I must follow hearts. */
  play: (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesPlay())),
  }),
  /** The middle of a hand for a person who watches. */
  watch: (lang) => ({
    table: {
      ...sampleSpadesTable(lang),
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
    frame: liveFrame(viewOf(sampleSpadesPlay(), "spectator")),
  }),
  /** The end of a hand: we bid 7 and won 8, they bid 6 and won 5. */
  end: (lang) => ({
    table: sampleSpadesTable(lang),
    frame: handEndFrame([
      [4, 4, 3, 2],
      [5, 3, 3, 2],
    ]),
  }),
  /** The end of a hand: Saman made a Nil, and we took our tenth bag. */
  "end-nil": (lang) => ({
    table: sampleSpadesTable(lang),
    frame: handEndFrame([
      [2, "nil", 2, 3],
      [6, 0, 4, 3],
    ]),
  }),
  /** The end of the match: we won 509 to 95 in 8 hands, for a stake. */
  "match-end": (lang) => {
    const table = sampleSpadesTable(lang);
    return {
      table,
      frame: matchEndFrame([
        [
          [4, 4, 3, 2],
          [5, 3, 3, 2],
        ],
        [
          [5, 2, 4, 2],
          [6, 2, 5, 0],
        ],
        [
          [4, 3, 4, 2],
          [5, 3, 4, 1],
        ],
        [
          [3, 3, 3, 3],
          [4, 3, 3, 3],
        ],
      ]),
      end: {
        reason: "finished",
        debts: sampleSpadesDebts(lang, table.stake, true),
        leftBy: null,
      },
    };
  },
  /** My time ran out in the bidding: the game bid 4 for me, and I lead. */
  "timed-out": (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesLead())),
    timedOut: { seat: 0, events: [{ type: "bid", seat: 0, bid: 4 }] },
  }),
  /** The time of Nasrin ran out in the bidding: the game bid 3 for her. */
  "timed-out-other": (lang) => ({
    table: sampleSpadesTable(lang),
    frame: liveFrame(viewOf(sampleSpadesBidding())),
    timedOut: { seat: 2, events: [{ type: "bid", seat: 2, bid: 3 }] },
  }),
};

/** The names of the sample moments of the Spades table. */
export const SAMPLE_SPADES_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, frame, end, timedOut } = props.moment;
  const talk = useSpadesTalk(lang, table);
  return (
    <SpadesTableView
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

function SampleSpadesMomentPage() {
  const { lang } = useI18n();
  const { moment = "" } = useParams();
  const make = MOMENTS[moment];
  if (!make) return <Navigate to="/" replace />;
  return <MomentView key={moment} moment={make(lang)} />;
}

/** The sample pages of the Spades table. */
export function SampleSpadesRoutes() {
  return (
    <Routes>
      <Route path="/moments/:moment" element={<SampleSpadesMomentPage />} />
      {/* The key gives each table its own game. */}
      <Route path="/:tableId" element={<KeyedTablePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
