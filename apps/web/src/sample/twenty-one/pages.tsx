import {
  twentyOne,
  type Seat,
  type TwentyOneState,
  type Viewer,
} from "@charbarg/engine";
import type { PublicUser, TableInfo } from "@charbarg/protocol";
import { useMemo } from "react";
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
  TwentyOneTableScreen,
  TwentyOneTableView,
} from "../../screens/table/twenty-one/TwentyOneTableScreen.tsx";
import { timedOutMove } from "../../screens/table/twenty-one/twentyOneTable.ts";
import { useToast } from "../../ui/Toast.tsx";
import { useSampleTalk } from "../charbarg/tables.ts";
import { sampleMe, samplePeople } from "../people.ts";
import {
  ME,
  NEXT_ROUND_SECONDS,
  sampleBetState,
  sampleEndState,
  sampleFullState,
  sampleInsuranceState,
  sampleMessage,
  samplePlayState,
  sampleRefillState,
  sampleRound,
  sampleSeatUsers,
  sampleSplitState,
  sampleStep,
  useSampleTwentyOne,
  type SampleRound,
} from "./game.ts";
import {
  asFullTable,
  asGone,
  asWatcher,
  sampleNewTwentyOneTable,
  sampleTwentyOneChat,
  sampleTwentyOneTable,
  withPlayedRounds,
} from "./tables.ts";

/*
 * The 21 table with sample data, under /sample/twenty-one. The pages
 * need no server: the real rules of the engine run in the browser, and
 * the other players follow a simple plan.
 *
 * - /sample/twenty-one/table: the table of the design. Rounds follow
 *   each other, as at a real table.
 * - /sample/twenty-one/new: my own table before the first round. I play
 *   alone against the dealer.
 * - /sample/twenty-one/moments/<name>: one moment as a fixed picture.
 */

/** When the next round starts, once this one is over. */
const nextAt = (round: SampleRound | null) =>
  round?.state.phase === "finished"
    ? round.now + NEXT_ROUND_SECONDS * 1000
    : null;

/** The table of the design, with rounds that go on. */
function PlayPage() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const me = sampleMe(lang);
  const users = useMemo(() => sampleSeatUsers(lang), [lang]);
  // `?from=insurance` or `?from=play` starts at that moment of the design.
  const [search] = useSearchParams();
  const from = search.get("from");
  const first =
    from === "insurance"
      ? sampleRound(sampleInsuranceState(), 9)
      : from === "play"
        ? sampleRound(samplePlayState(), 14)
        : sampleRound(sampleBetState(), 8);
  const game = useSampleTwentyOne(ME, users, null, () => first);
  const table: TableInfo = {
    ...withPlayedRounds(
      sampleTwentyOneTable(lang, first.number, game.round!.state),
      game.played,
      me,
      ME,
    ),
    nextHandAt: nextAt(game.round),
  };
  const talk = useSampleTalk(lang, table, sampleTwentyOneChat(lang), 0);
  return (
    <TwentyOneTableScreen
      me={me}
      table={table}
      game={game.message}
      connected
      end={null}
      {...talk}
      onAction={game.act}
      // Only the server can send an email. The form then says "sent".
      onSendInvite={() => {}}
      onStart={() => {}}
      onFillBots={null}
      onSit={null}
      onPlayAgain={() => {}}
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

/** My own table before the first round. I start, and play alone. */
function NewTablePage() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const me = sampleMe(lang);
  const users = useMemo(() => [samplePeople(lang).ali], [lang]);
  const game = useSampleTwentyOne(0, users, null, () => null);
  const base = sampleNewTwentyOneTable(lang);
  const chips = game.round?.state.seats[0]?.stack ?? 1000;
  const seated: TableInfo = {
    ...base,
    seats: base.seats.map((seat) =>
      seat.kind === "person" ? { ...seat, chips } : seat,
    ),
    sheet: base.sheet && {
      ...base.sheet,
      players: base.sheet.players.map((line) => ({ ...line, chips })),
    },
  };
  const table: TableInfo = game.round
    ? {
        ...withPlayedRounds(seated, game.played, me, 0),
        status: "playing",
        nextHandAt: nextAt(game.round),
        you: { ...seated.you, canStart: false },
      }
    : seated;
  const talk = useSampleTalk(lang, table, [], 0);
  return (
    <TwentyOneTableScreen
      me={me}
      table={table}
      game={game.message}
      connected
      end={null}
      {...talk}
      onAction={game.act}
      onSendInvite={() => {}}
      onStart={() => game.begin([1000, null, null, null, null])}
      onFillBots={null}
      onSit={null}
      onPlayAgain={() => {}}
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

/** One moment: the table, and the step of the round if one is in play. */
interface Moment {
  table: TableInfo;
  round: SampleRound | null;
  /** Who looks at the round. Without it, I do, from my seat. */
  viewer?: Viewer;
  /** Seconds left for what I must do, as the countdown shows them. */
  secondsLeft?: number;
  /** Seconds to the next round. */
  nextIn?: number;
  /** The people who began the round, by seat. Without it: the design's. */
  users?: (PublicUser | null)[];
}

/** A round that began without me: my seat was empty then. */
function withoutMe(state: TwentyOneState): TwentyOneState {
  return {
    ...state,
    seats: state.seats.map((seat, index) => (index === ME ? null : seat)),
  };
}

/** A moment of round `number` at the table of the design. */
function at(
  lang: Lang,
  number: number,
  state: TwentyOneState,
  more: Partial<Moment> = {},
): Moment {
  return {
    table: sampleTwentyOneTable(lang, number, state),
    round: sampleRound(state, number),
    ...more,
  };
}

/**
 * Round 14 a moment after the time of a player ran out: the game stood
 * for them.
 */
function stoodFor(lang: Lang, seat: Seat): Moment {
  const state = samplePlayState();
  if (seat !== ME) {
    state.seats[seat]!.hands[0]!.done = false;
    state.turn = { seat, hand: 0 };
  }
  const round = sampleStep(
    sampleRound(state, 14),
    seat,
    twentyOne.defaultAction(state, seat),
    true,
  );
  return {
    table: sampleTwentyOneTable(lang, 14, round.state),
    round,
    secondsLeft: seat === ME ? undefined : 6,
  };
}

/** A moment of round `number` at a full table: Omid has the fifth seat. */
function full(
  lang: Lang,
  number: number,
  moment: "insurance" | "play" | "end",
  more: Partial<Moment> = {},
): Moment {
  const state = sampleFullState(moment);
  const omid = samplePeople(lang).omid;
  const users = sampleSeatUsers(lang);
  const seat = users.indexOf(null);
  users[seat] = omid;
  return {
    table: asFullTable(
      sampleTwentyOneTable(lang, number, state),
      omid,
      state.seats[seat]?.stack ?? 0,
    ),
    round: sampleRound(state, number),
    users,
    ...more,
  };
}

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** Round 8: everyone bets at the same time. */
  bet: (lang) => at(lang, 8, sampleBetState(), { secondsLeft: 6 }),
  /** Round 9: the dealer shows an ace, and I am asked about insurance. */
  insurance: (lang) => at(lang, 9, sampleInsuranceState(), { secondsLeft: 6 }),
  /** Round 14: my turn with two eights: hit, stand, double or split. */
  play: (lang) => at(lang, 14, samplePlayState(), { secondsLeft: 6 }),
  /** The same round: four hands after three splits, the third in turn. */
  split: (lang) => at(lang, 14, sampleSplitState(), { secondsLeft: 6 }),
  /** Round 8 is over: each hand with its outcome, and the next round. */
  end: (lang) => at(lang, 8, sampleEndState(), { nextIn: 5 }),
  /** Round 14 is over: I ran out of chips and got free ones. */
  refill: (lang) => at(lang, 14, sampleRefillState(), { nextIn: 5 }),
  /** I sat down while round 9 was in play: I play from the next one. */
  next: (lang) => {
    const state = withoutMe(sampleInsuranceState());
    const table = sampleTwentyOneTable(lang, 9, sampleInsuranceState());
    return {
      table: {
        ...table,
        seats: table.seats.map((seat, index) =>
          index === ME && seat.kind === "person"
            ? { ...seat, chips: 1000 }
            : seat,
        ),
      },
      round: sampleRound(state, 9),
      viewer: "spectator",
    };
  },
  /** I watch round 14. One seat is free. */
  watch: (lang) => {
    const state = withoutMe(samplePlayState());
    state.seats[1]!.hands[0]!.done = false;
    state.turn = { seat: 1, hand: 0 };
    return {
      table: asWatcher(
        sampleTwentyOneTable(lang, 14, state),
        samplePeople(lang).ali,
      ),
      round: sampleRound(state, 14),
      viewer: "spectator",
    };
  },
  /** Round 9 goes on without me: I was away too long in round 8. */
  away: (lang) => {
    const state = withoutMe(sampleBetState());
    // The chips of the others, as the design has them in this picture.
    [1310, 420, 1075].forEach((chips, index) => {
      state.seats[index]!.stack = chips;
    });
    return {
      table: asGone(
        sampleTwentyOneTable(lang, 9, state),
        samplePeople(lang).ali,
        1040,
      ),
      round: sampleRound(state, 9),
      viewer: "spectator",
    };
  },
  /** My time ran out in round 14: the game stood for me. */
  "timeout-you": (lang) => stoodFor(lang, ME),
  /** Kian's time ran out: the game stood for him, and it is my turn. */
  "timeout-other": (lang) => stoodFor(lang, 1),
  /** A full table: five people hold cards, and three must answer. */
  "full-insurance": (lang) => full(lang, 9, "insurance", { secondsLeft: 6 }),
  /** A full table: my turn, after the four others played. */
  "full-play": (lang) => full(lang, 14, "play", { secondsLeft: 6 }),
  /**
   * A full table, where Leila left during the round: the game plays her
   * hand to the end, and her seat is free again.
   */
  left: (lang) => {
    const moment = full(lang, 14, "play", { secondsLeft: 6 });
    const leila = samplePeople(lang).leila.id;
    return {
      ...moment,
      table: {
        ...moment.table,
        seats: moment.table.seats.map((seat) =>
          seat.kind === "person" && seat.user.id === leila
            ? { kind: "empty" }
            : seat,
        ),
      },
    };
  },
  /** A full table: the round is over, every hand with its outcome. */
  "full-end": (lang) => full(lang, 8, "end", { nextIn: 5 }),
  /** My own table before the first round. */
  wait: (lang) => ({ table: sampleNewTwentyOneTable(lang), round: null }),
};

export const SAMPLE_TWENTY_ONE_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, round } = props.moment;
  const talk = useSampleTalk(
    lang,
    table,
    round ? sampleTwentyOneChat(lang) : [],
    0,
  );
  const message =
    round &&
    sampleMessage(
      round,
      null,
      props.moment.viewer ?? ME,
      props.moment.users ?? sampleSeatUsers(lang),
    );
  return (
    <TwentyOneTableView
      me={sampleMe(lang)}
      table={table}
      message={message}
      fresh={null}
      timedOut={message && timedOutMove(message)}
      secondsLeft={props.moment.secondsLeft ?? null}
      nextIn={props.moment.nextIn ?? null}
      notice={null}
      {...talk}
      onAction={() => {}}
      onSendInvite={() => {}}
      onStart={() => {}}
      onFillBots={null}
      onSit={table.you.canSit ? () => {} : null}
      end={null}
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

/** The pages under /sample/twenty-one. */
export function SampleTwentyOneRoutes() {
  return (
    <Routes>
      <Route path="/table" element={<PlayPage />} />
      <Route path="/new" element={<NewTablePage />} />
      <Route path="/moments/:moment" element={<MomentPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
