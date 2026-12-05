import {
  charbarg,
  type Card,
  type CharbargHandScore,
  type CharbargState,
  type CharbargView,
} from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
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
import {
  CharbargTableScreen,
  CharbargTableView,
} from "../../screens/table/charbarg/CharbargTableScreen.tsx";
import {
  COUNT_MS,
  framesFor,
  type TableFrame,
  type TimedOutPlay,
} from "../../screens/table/charbarg/charbargTable.ts";
import type { ChatLine } from "../../screens/table/Chat.tsx";
import type { GameEnd } from "../../screens/table/tableScreen.ts";
import { useToast } from "../../ui/Toast.tsx";
import { sampleMe } from "../people.ts";
import { withBots } from "../table.tsx";
import {
  FOUR_PAST,
  FOUR_THIRD,
  ME,
  sampleFourState,
  sampleGame,
  sampleLevelState,
  sampleMessage,
  samplePerShodamState,
  sampleStep,
  sampleSurState,
  sampleThreeState,
  sampleTwoState,
  useSampleCharbarg,
  type SampleGame,
} from "./game.ts";
import {
  sampleCharbargChat,
  sampleCharbargDebts,
  sampleFourTable,
  sampleThreeTable,
  sampleTwoTable,
  sampleWaitingTable,
  useSampleTalk,
} from "./tables.ts";

/*
 * The Charbarg table with sample data, under /sample/charbarg. The pages
 * need no server: the real rules of the engine run in the browser, and
 * bots play the other seats.
 *
 * - /sample/charbarg/two, /four and /three: a match in the middle of a
 *   hand, for two players, for two teams and for three players.
 * - /sample/charbarg/new: my own table before the match. `?seats=2`,
 *   `3` or `4` sets the number of seats, `?seed=abc` deals the same
 *   cards each time.
 * - /sample/charbarg/moments/<name>: one moment as a fixed picture.
 */

/** The sample tables in play, by the last part of their address. */
const IN_PLAY: Record<
  string,
  {
    table: (lang: Lang) => TableInfo;
    state: () => CharbargState;
    chat: (lang: Lang) => ChatLine[];
    /** The table seat that shows as talking. */
    talking: number;
  }
> = {
  two: {
    table: sampleTwoTable,
    state: sampleTwoState,
    chat: () => [],
    talking: 1,
  },
  four: {
    table: sampleFourTable,
    state: sampleFourState,
    chat: sampleCharbargChat,
    talking: 2,
  },
  three: {
    table: sampleThreeTable,
    state: sampleThreeState,
    chat: () => [],
    talking: 1,
  },
  // Two teams, close to the end: I may say "per shodam".
  close: {
    table: sampleFourTable,
    state: samplePerShodamState,
    chat: () => [],
    talking: 2,
  },
};

/** How the sample match ended, with what it added to who owes whom. */
function endOf(
  table: TableInfo,
  view: CharbargView | undefined,
): GameEnd | null {
  if (!view?.result) return null;
  return {
    reason: "finished",
    debts: sampleCharbargDebts(table, view.result.winnerSeats),
    leftBy: null,
  };
}

/** A table of the sample with a match that goes on from the design. */
function PlayPage(props: { name: string }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const sample = IN_PLAY[props.name]!;
  const table = sample.table(lang);
  const game = useSampleCharbarg(table.turnSeconds, () =>
    sampleGame(sample.state()),
  );
  const talk = useSampleTalk(lang, table, sample.chat(lang), sample.talking);
  return (
    <CharbargTableScreen
      me={sampleMe(lang)}
      table={table}
      game={game.message}
      connected
      end={endOf(table, game.message?.view)}
      {...talk}
      onAction={game.act}
      // Only the server can send an email. The form then says "sent".
      onSendInvite={() => {}}
      onStart={() => {}}
      onFillBots={null}
      onSit={null}
      // The host starts the next match at once.
      onPlayAgain={() => game.begin(table.seats.length, `sample ${Date.now()}`)}
      // The page of who owes whom is not built yet.
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

/** My own table before the match. The match starts here, with bots. */
function NewTablePage() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const asked = Number(search.get("seats"));
  const seats = asked === 2 || asked === 3 ? asked : 4;
  const [bots, setBots] = useState(false);
  const game = useSampleCharbarg(null, () => null);
  const base = sampleWaitingTable(lang, seats);
  const seated = bots ? withBots(base) : base;
  const table: TableInfo = game.message
    ? { ...seated, status: "playing", you: { ...seated.you, canStart: false } }
    : seated;
  const talk = useSampleTalk(lang, table, [], 1);
  return (
    <CharbargTableScreen
      me={sampleMe(lang)}
      table={table}
      game={game.message}
      connected
      end={endOf(table, game.message?.view)}
      {...talk}
      onAction={game.act}
      onSendInvite={() => {}}
      onStart={() =>
        game.begin(seats, search.get("seed") ?? `sample ${Date.now()}`)
      }
      onFillBots={() => setBots(true)}
      onSit={null}
      // The next match waits for my start.
      onPlayAgain={game.clear}
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

/** One moment: the table, and the picture of the game if one is in play. */
interface Moment {
  table: TableInfo;
  frame: TableFrame | null;
  /** The card of my hand that is chosen. */
  pick?: Card;
  /** "Per shodam" is switched on for the chosen card. */
  say?: boolean;
  /** Seconds left of my turn, as the countdown shows them. */
  secondsLeft?: number;
  end?: GameEnd;
  /** The time of a player ran out: the game played a card for them. */
  timedOut?: TimedOutPlay;
  /** I may sit down: the page has the button for it. */
  canSit?: boolean;
}

/** The pictures of a sample game at its newest step. */
function framesOf(game: SampleGame, before: SampleGame | null = null) {
  return framesFor(
    before ? sampleMessage(before, null).view : null,
    sampleMessage(game, null),
  );
}
const liveOf = (state: CharbargState): TableFrame =>
  framesOf(sampleGame(state)).at(-1)!;

/** The view of a hand that is played out, before its count. */
function playedOut(
  hand: CharbargHandScore[],
  won: number[],
  score: number[],
): CharbargView {
  const view = charbarg.view(sampleFourState(), ME);
  return {
    ...view,
    turn: null,
    hand: [],
    cardCounts: view.cardCounts.map(() => 0),
    table: [],
    stockCount: 0,
    capturedCounts: won,
    surs: hand.map((side) => side.surs),
    score,
    history: [
      ...view.history,
      {
        handNumber: view.handNumber,
        dealer: view.dealer,
        points: hand,
        score,
      },
    ],
    legalActions: [],
  };
}

/**
 * The time of some players ran out, one after the other from me: the
 * game played a card for each. The picture is the table after the last
 * of them.
 */
function timedOutMoment(lang: Lang, players: number): Moment {
  let game = sampleGame(sampleFourState());
  let before = game;
  let timedOut: TimedOutPlay | undefined;
  for (let count = 0; count < players; count++) {
    const seat = game.state.turn!;
    const action = charbarg.defaultAction(game.state, seat);
    before = game;
    game = sampleStep(game, seat, action);
    timedOut = { seat, card: action.card };
  }
  return {
    table: sampleFourTable(lang),
    frame: framesOf(game, before).at(-1)!,
    timedOut,
  };
}

/** I say "per shodam" with my four of clubs, which takes two cards. */
function saidByMe() {
  const before = sampleGame(samplePerShodamState());
  const after = sampleStep(before, ME, {
    type: "play",
    card: "4C",
    capture: ["5D", "2C"],
    perShodam: true,
  });
  return { before, after };
}
/** Kaveh says "per shodam" with his nine, and the sides are level. */
function saidByKaveh() {
  const before = sampleGame(sampleLevelState());
  const after = sampleStep(before, 1, {
    type: "play",
    card: "9H",
    capture: [],
    perShodam: true,
  });
  return { before, after };
}
/** The picture with the count after "per shodam". */
const stopFrame = (step: { before: SampleGame; after: SampleGame }) =>
  framesOf(step.after, step.before).find((frame) => frame.stop !== null)!;

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** Two players: my turn, and the timer counts down. */
  two: (lang) => ({
    table: sampleTwoTable(lang),
    frame: liveOf(sampleTwoState()),
    secondsLeft: 6,
  }),
  /** Two teams: my turn. */
  four: (lang) => ({
    table: sampleFourTable(lang),
    frame: liveOf(sampleFourState()),
    secondsLeft: 6,
  }),
  /** Three players, each alone: my turn. The design has no such table. */
  three: (lang) => ({
    table: sampleThreeTable(lang),
    frame: liveOf(sampleThreeState()),
    secondsLeft: 6,
  }),
  /** My four of clubs can capture in two ways. */
  choose: (lang) => ({
    table: sampleFourTable(lang),
    frame: liveOf(sampleFourState()),
    pick: "4C",
    secondsLeft: 6,
  }),
  /** My queen captures nothing: it stays on the table. */
  stay: (lang) => ({
    table: sampleFourTable(lang),
    frame: liveOf(sampleFourState()),
    pick: "QD",
    secondsLeft: 6,
  }),
  /** My ace takes the six and the four: the capture is held. */
  capture: (lang) => {
    const before = sampleGame(sampleSurState());
    const after = sampleStep(before, ME, {
      type: "play",
      card: "AC",
      capture: ["6D", "4S"],
    });
    return {
      table: sampleFourTable(lang),
      frame: framesOf(after, before)[0]!,
    };
  },
  /** That capture cleared the table: a sur. */
  sur: (lang) => {
    const before = sampleGame(sampleSurState());
    const after = sampleStep(before, ME, {
      type: "play",
      card: "AC",
      capture: ["6D", "4S"],
    });
    return {
      table: sampleFourTable(lang),
      frame: framesOf(after, before).at(-1)!,
    };
  },
  /** The end of a hand: the count. Kaveh took the last three cards. */
  count: (lang) => {
    const view = playedOut(FOUR_THIRD, [29, 23], [41, 29]);
    return {
      table: sampleFourTable(lang),
      frame: {
        view,
        taking: null,
        last: null,
        fresh: null,
        stop: null,
        count: {
          hand: view.history.at(-1)!,
          taken: { seat: 1, cards: 3, lastCapture: true },
          next: true,
        },
        holdMs: COUNT_MS,
        live: false,
      },
    };
  },
  /** The end of the match: we won 64 to 51 in five hands, for a stake. */
  "match-end": (lang) => {
    const table = sampleFourTable(lang);
    const score = [64, 51];
    const view: CharbargView = {
      ...playedOut(FOUR_THIRD, [29, 23], score),
      phase: "finished",
      handNumber: 5,
      result: { winner: 0, winnerSeats: [0, 2], score },
    };
    view.history = [3, 4, 5].reduce(
      (history, handNumber, index) => [
        ...history,
        {
          handNumber,
          dealer: (handNumber + 2) % 4,
          points: FOUR_THIRD,
          score: [[41, 29], [52, 40], score][index]!,
        },
      ],
      view.history.slice(0, FOUR_PAST.length),
    );
    return {
      table,
      frame: {
        view,
        taking: null,
        last: null,
        fresh: null,
        count: null,
        stop: null,
        holdMs: 0,
        live: true,
      },
      end: {
        reason: "finished",
        debts: sampleCharbargDebts(table, [0, 2]),
        leftBy: null,
      },
    };
  },
  /** I may say "per shodam": the switch is on for my four of clubs. */
  "per-shodam": (lang) => ({
    table: sampleFourTable(lang),
    frame: liveOf(samplePerShodamState()),
    pick: "4C",
    say: true,
    secondsLeft: 6,
  }),
  /** I said it: the hand stops, the points are counted, my team wins. */
  "per-shodam-win": (lang) => ({
    table: sampleFourTable(lang),
    frame: stopFrame(saidByMe()),
  }),
  /** The end of that match: the last hand was stopped. */
  "per-shodam-end": (lang) => {
    const table = sampleFourTable(lang);
    return {
      table,
      frame: framesOf(saidByMe().after, saidByMe().before).at(-1)!,
      end: {
        reason: "finished",
        debts: sampleCharbargDebts(table, [0, 2]),
        leftBy: null,
      },
    };
  },
  /** Kaveh said it, and the best sides are level: the hand goes on. */
  "per-shodam-level": (lang) => ({
    table: sampleFourTable(lang),
    frame: stopFrame(saidByKaveh()),
  }),
  /** After that, the hand must be played to its last card: my turn. */
  "play-out": (lang) => {
    let game = saidByKaveh().after;
    while (game.state.turn !== ME) {
      const seat = game.state.turn!;
      game = sampleStep(game, seat, charbarg.defaultAction(game.state, seat));
    }
    return {
      table: sampleFourTable(lang),
      frame: framesOf(game).at(-1)!,
      secondsLeft: 6,
    };
  },
  /** My time ran out: the game played a card for me. */
  "timeout-you": (lang) => timedOutMoment(lang, 1),
  /** The time of the next player ran out too. */
  "timeout-other": (lang) => timedOutMoment(lang, 2),
  /** A bot plays in my seat: I was away too long. I can take it back. */
  "seat-bot": (lang) => {
    const table = sampleFourTable(lang);
    const me = sampleMe(lang);
    return {
      table: {
        ...table,
        seats: table.seats.map((seat, index) =>
          index === ME ? { kind: "bot", standsInFor: me, chips: null } : seat,
        ),
        watchers: [me, ...table.watchers],
        you: { ...table.you, seat: null, canSit: true, canInvite: false },
      },
      frame: framesFor(
        null,
        sampleMessage(sampleGame(sampleFourState()), null, "spectator"),
      ).at(-1)!,
      canSit: true,
    };
  },
  /** Before the match: only I am here, three seats are empty. */
  wait: (lang) => ({ table: sampleWaitingTable(lang, 4), frame: null }),
  /** Before a match for two: a bot took the other seat, I can start. */
  "wait-two": (lang) => ({
    table: withBots(sampleWaitingTable(lang, 2)),
    frame: null,
  }),
};

export const SAMPLE_CHARBARG_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, frame, end, timedOut } = props.moment;
  const talk = useSampleTalk(
    lang,
    table,
    table.seats.length === 4 ? sampleCharbargChat(lang) : [],
    table.seats.length === 4 ? 2 : 1,
  );
  return (
    <CharbargTableView
      me={sampleMe(lang)}
      table={table}
      frame={frame}
      seatMap={null}
      timedOut={timedOut}
      secondsLeft={props.moment.secondsLeft ?? null}
      notice={null}
      pick={props.moment.pick}
      say={props.moment.say}
      {...talk}
      onAction={() => {}}
      onSendInvite={() => {}}
      onStart={() => {}}
      onFillBots={() => {}}
      onSit={props.moment.canSit ? () => {} : null}
      end={end ?? null}
      onPlayAgain={() => {}}
      onSeeAccounts={() => {}}
      onLeave={() => {}}
    />
  );
}

function MomentPage() {
  const { lang } = useI18n();
  const { moment = "" } = useParams();
  const make = MOMENTS[moment];
  if (!make) return <Navigate to="/" replace />;
  return <MomentView key={moment} moment={make(lang)} />;
}

function KeyedPlayPage() {
  const { name = "" } = useParams();
  if (!IN_PLAY[name]) return <Navigate to="/" replace />;
  // The key gives each table its own game.
  return <PlayPage key={name} name={name} />;
}

/** The pages under /sample/charbarg. */
export function SampleCharbargRoutes() {
  return (
    <Routes>
      <Route path="/new" element={<NewTablePage />} />
      <Route path="/moments/:moment" element={<MomentPage />} />
      <Route path="/:name" element={<KeyedPlayPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
