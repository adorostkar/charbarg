import { SOCKETS_PER_PERSON, type TableInfo } from "@charbarg/protocol";
import { useEffect, useRef, useState } from "react";
import { useI18n, type I18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { durationWords, useIdleTurnSeconds } from "../tableTimes.tsx";
import { ResultLayer } from "./Result.tsx";
import { Slip } from "./Slip.tsx";

/**
 * News about the people at the table:
 * - `offline`: my own connection is lost. The page tries again. A layer
 *   over the cloth says so. `lostFor`: for how many seconds it has been
 *   lost; the frame counts my seat down from it. `seconds` is for a
 *   fixed picture: how long my seat is still kept.
 * - `away`: another player lost the connection. `seconds`: how long the
 *   seat is still kept, when the server said until when.
 * - `left`: a player left for good, and a bot plays in the seat.
 * - `back`: my connection is back, and I have my seat and my cards.
 *
 * All but `offline` show as a slip on the cloth.
 */
export type TableNotice =
  | { kind: "offline"; seconds?: number | null; lostFor?: number }
  | { kind: "away"; name: string; seconds?: number | null }
  | { kind: "left"; name: string }
  | { kind: "back" };

/** How long news about another player stays on the cloth, in milliseconds. */
export const NOTICE_MS = 8000;

/**
 * How long the server keeps the seat of a person with no connection, in
 * seconds, when the site does not say (`SiteInfo.seatGraceSeconds`).
 */
export const SEAT_KEPT_SECONDS = 120;

/**
 * How long a seat is kept, in words, for a sentence such as "You were
 * away for more than 2 minutes". `seconds` is `SiteInfo.seatGraceSeconds`.
 */
export function seatKeptWords(
  t: I18n["t"],
  seconds: number = SEAT_KEPT_SECONDS,
): string {
  return durationWords(t, seconds);
}

/**
 * The news that the table itself tells: a player with no connection, or a
 * bot that plays for a player who left. `mySeat` is left out. Both show
 * only while a game is in play. The key changes when the news changes.
 * `keptUntil` is the time on the clock of the server when the seat of a
 * player who is away is given up.
 */
export function tableNews(
  table: TableInfo,
  playing: boolean,
): {
  key: string;
  notice: TableNotice;
  keptUntil: number | null;
} | null {
  if (!playing) return null;
  for (const [index, seat] of table.seats.entries()) {
    if (index === table.you.seat) continue;
    if (seat.kind === "person" && !seat.connected) {
      return {
        key: `away-${seat.user.id}`,
        notice: { kind: "away", name: seat.user.name },
        keptUntil: seat.keptUntil,
      };
    }
  }
  for (const seat of table.seats) {
    if (seat.kind === "bot" && seat.standsInFor) {
      return {
        key: `left-${seat.standsInFor.id}`,
        notice: { kind: "left", name: seat.standsInFor.name },
        keptUntil: null,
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

/** The time of this computer, read again every half second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** Whole seconds from `now` to `until`, never below 0. */
const secondsTo = (until: number, now: number) =>
  Math.max(0, Math.ceil((until - now) / 1000));

/**
 * The news to show at a table now, for every game.
 * - That my own connection is lost shows as long as it is lost.
 * - That another player is away shows as long as they are away, with
 *   the seconds their seat is still kept.
 * - That a bot took a seat, and that I am back, show for a while.
 * News about another player shows only while a game is in play.
 *
 * `clockOffset` is what to add to the clock of this computer to get the
 * clock of the server (`useTableFrame` gives it).
 */
export function useTableNotice(
  table: TableInfo,
  connected: boolean,
  playing: boolean,
  clockOffset = 0,
): TableNotice | null {
  const news = tableNews(table, playing);
  const fresh = useFresh(news?.key ?? null, NOTICE_MS);
  const seated = table.you.seat !== null;

  // When my connection was lost, and when it came back.
  const [link, setLink] = useState<{
    lostAt: number | null;
    backAt: number | null;
  }>({ lostAt: null, backAt: null });
  const wasLost = useRef(false);
  useEffect(() => {
    if (connected && !wasLost.current) return;
    wasLost.current = !connected;
    const at = Date.now();
    const timer = setTimeout(
      () =>
        setLink(
          connected
            ? { lostAt: null, backAt: at }
            : { lostAt: at, backAt: null },
        ),
      0,
    );
    return () => clearTimeout(timer);
  }, [connected]);
  const backKey = link.backAt === null ? null : `back-${link.backAt}`;
  const back = useFresh(backKey, NOTICE_MS);

  const away = news?.notice.kind === "away";
  const now = useNow(!connected || away);

  if (!connected) {
    const lostAt = link.lostAt ?? now;
    return {
      kind: "offline",
      lostFor: Math.max(0, Math.floor((now - lostAt) / 1000)),
    };
  }
  if (news && away) {
    return {
      ...news.notice,
      seconds:
        news.keptUntil === null
          ? null
          : secondsTo(news.keptUntil, now + clockOffset),
    } as TableNotice;
  }
  if (back && seated && playing) return { kind: "back" };
  return news && fresh ? news.notice : null;
}

/**
 * The slip for a piece of news. The game does not wait for a player who
 * is away: the slip says how long the seat is kept and what happens
 * then. My own lost connection is not a slip: see `OfflineLayer`.
 */
export function NoticeSlip(props: {
  notice: TableNotice;
  /** The table allows bots: a bot takes the seat of a player who is gone. */
  bots: boolean;
  /** The game plays for a seat whose time ran out. */
  timer?: boolean;
  /** A table of hands: a seat that is given up becomes free. */
  hands?: boolean;
}) {
  const { t } = useI18n();
  // With no turn timer a turn still ends after this long.
  const idle = durationWords(t, useIdleTurnSeconds());
  const { notice } = props;
  if (notice.kind === "offline") return null;
  // What happens to the seat of a player who stays away.
  const then = props.hands ? "free" : props.bots ? "bot" : "end";
  return (
    <Slip status>
      {notice.kind === "away" && (
        <>
          <b>{t("r_T", notice.name)}</b>
          {notice.seconds == null
            ? t(
                then === "free"
                  ? "r_onFree"
                  : then === "bot"
                    ? "r_onBot"
                    : "r_onEnd",
                notice.name,
              )
            : [
                t("rc_goes", notice.seconds),
                props.timer && t("rc_timer", notice.name),
                then === "free"
                  ? t("rc_thenFree")
                  : then === "bot"
                    ? t("rc_thenBot", notice.name)
                    : t("of_thenEnd"),
              ]
                .filter(Boolean)
                .join(" ")}
        </>
      )}
      {notice.kind === "left" && (
        <>
          <b>{t("l_botT", notice.name)}</b>
          {t("l_botS", notice.name)}
        </>
      )}
      {notice.kind === "back" && (
        <>
          <b>{t("bk_T")}</b>
          {props.timer ? t("bk_timer") : t("bk_noTimer", idle)}
        </>
      )}
    </Slip>
  );
}

/**
 * My own connection is lost: what I saw last stays under a layer that
 * says what goes on, how long my seat is kept, and what happens then.
 * The page tries again by itself; the button tries now.
 */
export function OfflineLayer(props: {
  /** How long my seat is still kept. `null`: I have no seat, or it is over. */
  seconds: number | null;
  /** A game is in play. */
  playing: boolean;
  /** The table allows bots. */
  bots: boolean;
  /** The game plays for a seat whose time ran out. */
  timer: boolean;
  /** A table of hands: a seat that is given up becomes free. */
  hands?: boolean;
  /** Try to connect now. Without it there is no button. */
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  // With no turn timer a turn still ends after this long.
  const idle = durationWords(t, useIdleTurnSeconds());
  const kept = props.seconds !== null && props.seconds > 0;
  return (
    <ResultLayer title={t("of_T")}>
      <p>{t("of_try")}</p>
      {kept && (
        <p>
          <b>{t("of_keep", props.seconds!)}</b>
        </p>
      )}
      {kept && props.playing && (
        <>
          <p className="result__small">
            {props.timer ? t("of_timer") : t("of_noTimer", idle)}
          </p>
          <p className="result__small">
            {t(
              props.hands
                ? "of_thenFree"
                : props.bots
                  ? "of_thenBot"
                  : "of_thenEnd",
            )}
          </p>
        </>
      )}
      {props.onRetry && (
        <div className="result__acts">
          <Button kind="main" onClick={props.onRetry}>
            {t("of_now")}
          </Button>
        </div>
      )}
    </ResultLayer>
  );
}

/**
 * This table is open in too many other tabs or on too many other
 * devices, and the server closed this page: the oldest one. A layer over
 * the cloth says so. The page stays quiet: it connects again only with
 * the button, and then the server closes the oldest of the other pages.
 */
export function ElsewhereLayer(props: { onTakeBack: () => void }) {
  const { t } = useI18n();
  return (
    <ResultLayer title={t("el_tableT")}>
      <p>{t("el_tableText", SOCKETS_PER_PERSON.table)}</p>
      <div className="result__acts">
        <Button kind="main" onClick={props.onTakeBack}>
          {t("el_here")}
        </Button>
      </div>
      <p className="result__small">{t("el_hereNote")}</p>
    </ResultLayer>
  );
}
