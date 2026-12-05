import type { TableInfo } from "@charbarg/protocol";
import { Navigate, useParams } from "react-router";
import { useI18n } from "../i18n/I18n.tsx";
import type { Lang } from "../i18n/format.ts";
import { HokmTableView } from "../screens/table/HokmTableScreen.tsx";
import type { TableFrame } from "../screens/table/hokmTable.ts";
import { sampleMe } from "./people.ts";
import { sampleTableWaiting, useSampleTalk, withBots } from "./table.tsx";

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

/** Every moment by name. The name is the last part of the address. */
const MOMENTS: Record<string, (lang: Lang) => Moment> = {
  /** Before the game: two seats are empty, the start button is dimmed. */
  wait: (lang) => ({ table: sampleTableWaiting(lang), frame: null }),
  /** Before the game: bots took the empty seats, I can start. */
  "wait-bots": (lang) => ({
    table: withBots(sampleTableWaiting(lang)),
    frame: null,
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
