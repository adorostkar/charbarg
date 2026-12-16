import {
  shelem,
  shelemBot,
  type Card,
  type HokmState,
  type ShelemState,
} from "@charbarg/engine";
import type { HandLayout, TableInfo } from "@charbarg/protocol";
import { useEffect } from "react";
import { Navigate, Route, Routes, useNavigate, useParams } from "react-router";
import { useI18n } from "../../i18n/I18n.tsx";
import { HokmTableScreen } from "../../screens/table/HokmTableScreen.tsx";
import { ShelemTableScreen } from "../../screens/table/shelem/ShelemTableScreen.tsx";
import { HandLiftContext } from "../../ui/handLayout.ts";
import { useToast } from "../../ui/Toast.tsx";
import { useSampleHokm, type SampleGame } from "../hokm.ts";
import { useSampleMembers } from "../members.ts";
import { sampleMe, setSamplePreferences } from "../people.ts";
import { useSampleGame } from "../sampleGame.ts";
import {
  sampleShelemLead,
  sampleShelemStep,
  sampleShelemTable,
} from "../shelem/game.ts";
import { sampleShelemDebts, useShelemTalk } from "../shelem/pages.tsx";
import {
  sampleMatchDebts,
  sampleTableInPlay,
  useSampleTalk,
} from "../table.tsx";
import {
  sampleHand12Follow,
  sampleHand12Only,
  sampleHand13Follow,
  sampleHand13Lead,
  sampleHand13Only,
  sampleHand8Follow,
  sampleHand8Lead,
  sampleHand8Only,
} from "./game.ts";

/*
 * Sample tables for the three layouts of my hand, under /sample/hand.
 * They need no server. They are for review, for pictures and for the
 * checks in a browser.
 *
 * The address is /sample/hand/<layout>/<cards>/<state>:
 * - layout: `a` (bigger cards in one row), `b` (a fan), `c` (two rows
 *   above 9 cards). The page sets it as the choice of the sample
 *   person, as if they had chosen it in the settings.
 * - cards: `13` (Hokm), `12` (Shelem), `8` (Hokm, later in a hand).
 * - state: `rest` (I lead, nothing is lifted), `lifted` (one card is
 *   lifted), `follow` (I must follow a suit: the other cards are dimmed),
 *   `only` (I must follow a suit and hold one card of it: the page lifts
 *   that card by itself). With no state it is `rest`.
 *
 * The table is real: the rules run in the browser and bots play the
 * other seats, so the two taps play a card and the hand gets shorter.
 * The table has no turn timer, so a page stays as it is until I play.
 */

/** The layouts by the name in the address. */
const LAYOUTS: Record<string, HandLayout> = {
  a: "big",
  b: "fan",
  c: "rows",
};

/** Where a sample starts: the game, and its state. */
type Start =
  | { game: "hokm"; state: () => HokmState }
  | { game: "shelem"; state: () => ShelemState };

/** The hands by the number of cards in the address. */
const HANDS: Record<
  string,
  { lead: Start; follow: Start; only: Start; lift: Card }
> = {
  "13": {
    lead: { game: "hokm", state: sampleHand13Lead },
    follow: { game: "hokm", state: sampleHand13Follow },
    only: { game: "hokm", state: sampleHand13Only },
    lift: "TH",
  },
  "12": {
    lead: { game: "shelem", state: sampleShelemLead },
    follow: { game: "shelem", state: sampleHand12Follow },
    only: { game: "shelem", state: sampleHand12Only },
    lift: "TH",
  },
  "8": {
    lead: { game: "hokm", state: sampleHand8Lead },
    follow: { game: "hokm", state: sampleHand8Follow },
    only: { game: "hokm", state: sampleHand8Only },
    lift: "QH",
  },
};

const STATES = ["rest", "lifted", "follow", "only"];

/** The first step of a sample game of Hokm that starts from `state`. */
function hokmStep(state: HokmState): SampleGame {
  return { id: "sample-hand", state, seq: 0, events: [], now: Date.now() };
}

/** The Hokm table of the design, with the hand of the sample. */
function HokmHandTable(props: { state: () => HokmState }) {
  const { t, lang } = useI18n();
  const table: TableInfo = { ...sampleTableInPlay(lang), turnSeconds: null };
  const game = useSampleHokm(null, () => hokmStep(props.state()));
  const talk = useSampleTalk(lang, table);
  const members = useSampleMembers();
  const toast = useToast();
  const navigate = useNavigate();
  const result = game.message?.view.result;
  const again = () => game.begin(`sample ${Date.now()}`);
  return (
    <HokmTableScreen
      me={sampleMe(lang)}
      table={table}
      game={game.message}
      {...talk}
      connected
      end={
        result
          ? {
              reason: "finished",
              debts: sampleMatchDebts(lang, table.stake, result.winner === 0),
              leftBy: null,
            }
          : null
      }
      onAction={game.act}
      onStart={again}
      onFillBots={null}
      onSit={null}
      // Only the server can send an email. The form then says "sent".
      onSendInvite={() => {}}
      members={members}
      onPlayAgain={again}
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

/** The Shelem table of the design, with the hand of the sample. */
function ShelemHandTable(props: { state: () => ShelemState }) {
  const { t, lang } = useI18n();
  const table: TableInfo = { ...sampleShelemTable(lang), turnSeconds: null };
  const game = useSampleGame(shelem, shelemBot, table.options, null, () =>
    sampleShelemStep(props.state(), "sample-hand"),
  );
  const talk = useShelemTalk(lang, table);
  const toast = useToast();
  const navigate = useNavigate();
  const result = game.message?.view.result;
  const again = () => game.begin(`sample ${Date.now()}`);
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
      onStart={again}
      onFillBots={null}
      onSit={null}
      // Only the server can send an email. The form then says "sent".
      onSendInvite={() => {}}
      onPlayAgain={again}
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

/** One sample: a table, with my hand in the layout of the address. */
function SampleHandPage(props: {
  layout: string;
  cards: string;
  state: string;
}) {
  const layout = LAYOUTS[props.layout];
  const hand = HANDS[props.cards];
  // The sample person chooses the layout of the address.
  useEffect(() => {
    if (layout) setSamplePreferences({ handLayout: layout });
  }, [layout]);
  if (!layout || !hand || !STATES.includes(props.state)) {
    return <Navigate to="/" replace />;
  }
  const start =
    props.state === "follow"
      ? hand.follow
      : props.state === "only"
        ? hand.only
        : hand.lead;
  return (
    <HandLiftContext.Provider
      value={props.state === "lifted" ? hand.lift : null}
    >
      {start.game === "hokm" ? (
        <HokmHandTable state={start.state} />
      ) : (
        <ShelemHandTable state={start.state} />
      )}
    </HandLiftContext.Provider>
  );
}

/** The key gives each address its own game. */
function KeyedHandPage() {
  const { layout = "", cards = "", state = "rest" } = useParams();
  return (
    <SampleHandPage
      key={`${layout}/${cards}/${state}`}
      layout={layout}
      cards={cards}
      state={state}
    />
  );
}

/** The sample pages of a larger hand. */
export function SampleHandRoutes() {
  return (
    <Routes>
      <Route path="/:layout/:cards" element={<KeyedHandPage />} />
      <Route path="/:layout/:cards/:state" element={<KeyedHandPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
