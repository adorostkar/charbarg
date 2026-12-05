import { POKER_VARIANTS, type PokerVariant } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { useEffect, useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { useI18n } from "../../i18n/I18n.tsx";
import {
  PokerTableScreen,
  PokerTableView,
} from "../../screens/table/poker/PokerTableScreen.tsx";
import { playersAt } from "../../screens/table/poker/pokerTable.ts";
import { useToast } from "../../ui/Toast.tsx";
import { sampleChat } from "../hokm.ts";
import { sampleMe } from "../people.ts";
import { useSampleTalk } from "../table.tsx";
import { useSamplePoker } from "./game.ts";
import {
  MOMENT_HAND,
  POKER_MOMENTS,
  samplePokerChat,
  type PokerMoment,
} from "./moments.ts";

/*
 * The poker table with sample data, under /sample/poker. It needs no
 * server.
 * - /sample/poker/<variant> (holdem, omaha, five-card-draw) plays poker
 *   by the real rules, with the engine's bot in the other seats.
 *   `?seed=abc` deals the same cards each time.
 * - /sample/poker/moments/<name> shows one moment as a fixed picture.
 *   `?panel=open` opens the panel with the score sheet on the phone.
 */

/** The chat, the reaction and the voice marks of a sample poker table. */
function usePokerTalk(table: TableInfo) {
  const { lang } = useI18n();
  const talk = useSampleTalk(lang, table);
  return {
    ...talk,
    // The lines of the poker table, then what I wrote in this visit.
    chat: [
      ...samplePokerChat(lang),
      ...talk.chat.slice(sampleChat(lang).length),
    ],
    // There is no audio in the sample. The player at seat 3 shows as talking.
    voice: talk.voice && { ...talk.voice, talking: [3] },
  };
}

/** What a fixed picture and a sample table do not do. */
const NOTHING = {
  onSendInvite: () => {},
  onFillBots: null,
  onSit: null,
  end: null,
  onPlayAgain: () => {},
  onSeeAccounts: () => {},
};

function MomentView(props: { moment: PokerMoment }) {
  const { lang } = useI18n();
  const { moment } = props;
  const talk = usePokerTalk(moment.table);
  return (
    <PokerTableView
      me={sampleMe(lang)}
      table={moment.table}
      frame={moment.frame}
      handKey={moment.frame ? MOMENT_HAND : null}
      seatMap={null}
      players={
        moment.frame ? (moment.players ?? playersAt(moment.table)) : null
      }
      secondsLeft={moment.secondsLeft}
      nextHandIn={moment.nextHandIn}
      notice={moment.notice ?? null}
      timedOut={moment.timedOut}
      {...talk}
      {...NOTHING}
      onAction={() => {}}
      onStart={() => {}}
      onSitAt={() => {}}
      onBuyIn={() => {}}
      onSeatBot={() => {}}
      onRemoveBot={() => {}}
      onLeave={() => {}}
    />
  );
}

function SamplePokerMomentPage() {
  const { lang } = useI18n();
  const { moment = "" } = useParams();
  const [search] = useSearchParams();
  // `?panel=open` shows the panel with the score sheet at once, for a
  // picture on a device where nothing can be tapped.
  const open = search.get("panel") === "open";
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>(".handle--open")?.click();
  }, [open]);
  const make = POKER_MOMENTS[moment];
  if (!make) return <Navigate to="/" replace />;
  return <MomentView key={moment} moment={make(lang)} />;
}

function PokerTablePage(props: { variant: PokerVariant }) {
  const { t, lang } = useI18n();
  const [search] = useSearchParams();
  const toast = useToast();
  const navigate = useNavigate();
  // Without a seed in the address, each visit gets its own cards.
  const [ownSeed] = useState(() => `sample ${Date.now()}`);
  const poker = useSamplePoker(
    lang,
    props.variant,
    search.get("seed") ?? ownSeed,
    null,
  );
  const talk = usePokerTalk(poker.table);
  return (
    <PokerTableScreen
      me={sampleMe(lang)}
      table={poker.table}
      game={poker.message}
      connected
      {...talk}
      {...NOTHING}
      onAction={poker.act}
      onStart={poker.start}
      // I sit already: there is no seat to take.
      onSitAt={() => {}}
      onBuyIn={poker.buyIn}
      onSeatBot={poker.seatBot}
      onRemoveBot={poker.removeBot}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

function SamplePokerTablePage() {
  const { variant } = useParams();
  const known = POKER_VARIANTS.find((one) => one === variant);
  if (!known) return <Navigate to="/" replace />;
  // The key gives each variant its own table.
  return <PokerTablePage key={known} variant={known} />;
}

export function SamplePokerRoutes() {
  return (
    <Routes>
      <Route path="/moments/:moment" element={<SamplePokerMomentPage />} />
      <Route path="/:variant" element={<SamplePokerTablePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
