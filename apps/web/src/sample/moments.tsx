import type { HokmDraw, HokmEvent, HokmState } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { Navigate, useParams } from "react-router";
import { useI18n } from "../i18n/I18n.tsx";
import type { Lang } from "../i18n/format.ts";
import { HokmTableView } from "../screens/table/HokmTableScreen.tsx";
import { framesFor, type TableFrame } from "../screens/table/hokmTable.ts";
import { sampleFirstHand, sampleMessage } from "./hokm.ts";
import { sampleMe } from "./people.ts";
import {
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
};

export const SAMPLE_MOMENTS = Object.keys(MOMENTS);

function MomentView(props: { moment: Moment }) {
  const { lang } = useI18n();
  const { table, frame } = props.moment;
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
