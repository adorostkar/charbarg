import type { TableInfo } from "@charbarg/protocol";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Slip } from "./Slip.tsx";

/**
 * News about the people at the table, shown as a slip on the cloth:
 * - `offline`: my own connection is lost. The page tries again.
 * - `away`: another player lost the connection.
 * - `left`: a player left for good, and a bot plays in the seat.
 */
export type TableNotice =
  | { kind: "offline" }
  | { kind: "away"; name: string }
  | { kind: "left"; name: string };

/** How long news about another player stays on the cloth, in milliseconds. */
export const NOTICE_MS = 8000;

/**
 * The news that the table itself tells: a player with no connection, or a
 * bot that plays for a player who left. `mySeat` is left out. Both show
 * only while a game is in play. The key changes when the news changes.
 */
export function tableNews(
  table: TableInfo,
  playing: boolean,
): { key: string; notice: TableNotice } | null {
  if (!playing) return null;
  for (const [index, seat] of table.seats.entries()) {
    if (index === table.you.seat) continue;
    if (seat.kind === "person" && !seat.connected) {
      return {
        key: `away-${seat.user.id}`,
        notice: { kind: "away", name: seat.user.name },
      };
    }
  }
  for (const seat of table.seats) {
    if (seat.kind === "bot" && seat.standsInFor) {
      return {
        key: `left-${seat.standsInFor.id}`,
        notice: { kind: "left", name: seat.standsInFor.name },
      };
    }
  }
  return null;
}

/**
 * The slip for a piece of news. The game does not wait for a player who
 * is away: the slip says what happens if the player does not come back.
 */
export function NoticeSlip(props: {
  notice: TableNotice;
  /** The table allows bots: a bot takes the seat of a player who is gone. */
  bots: boolean;
}) {
  const { t } = useI18n();
  const { notice } = props;
  return (
    <Slip status>
      {notice.kind === "offline" && (
        <>
          <b>{t("o_T")}</b>
          {t("o_S")}
        </>
      )}
      {notice.kind === "away" && (
        <>
          <b>{t("r_T", notice.name)}</b>
          {t(props.bots ? "r_onBot" : "r_onEnd", notice.name)}
        </>
      )}
      {notice.kind === "left" && (
        <>
          <b>{t("l_botT", notice.name)}</b>
          {t("l_botS", notice.name)}
        </>
      )}
    </Slip>
  );
}
