import type { TableInfo } from "@charbarg/protocol";
import { useEffect, useState } from "react";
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

/** `true` for `ms` after `key` changed to a new value that is not `null`. */
function useFresh(key: string | null, ms: number): boolean {
  const [stale, setStale] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    const timer = setTimeout(() => setStale(key), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return key !== null && key !== stale;
}

/**
 * The news to show at a table now, for every game. That my own
 * connection is lost shows as long as it is lost. News about another
 * player shows for a while, and only while a game is in play.
 */
export function useTableNotice(
  table: TableInfo,
  connected: boolean,
  playing: boolean,
): TableNotice | null {
  const news = tableNews(table, playing);
  const fresh = useFresh(news?.key ?? null, NOTICE_MS);
  if (!connected) return { kind: "offline" };
  return news && fresh ? news.notice : null;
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
