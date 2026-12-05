import type { TableInfo } from "@charbarg/protocol";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useI18n, type I18n } from "../../i18n/I18n.tsx";
import { COUNTDOWN_SECONDS, turnsAreTimed } from "./common.ts";

/*
 * The clocks of a table, for everything on its cloth.
 *
 * Every turn of a person ends at some time. With a turn timer it is the
 * time of the timer. With no turn timer the server still ends a turn
 * that takes very long (`SiteInfo.idleTurnSeconds`, 5 minutes), so that
 * nobody can hold a game for ever. "No timer" must still feel like no
 * timer: nothing counts down until the turn is nearly over.
 */

/** With no turn timer, the countdown shows in these last seconds of a turn. */
export const IDLE_COUNTDOWN_SECONDS = 60;

/** How long a turn may take at a table with no turn timer, if the site does not say. */
export const IDLE_TURN_SECONDS = 300;

interface TableTimes {
  /** The table has a turn timer (21 always has a time limit). */
  timed: boolean;
  /** `SiteInfo.idleTurnSeconds`. */
  idleTurnSeconds: number;
}

// With no frame around it (a test, the gallery): a table with a timer.
const Times = createContext<TableTimes>({
  timed: true,
  idleTurnSeconds: IDLE_TURN_SECONDS,
});

/** The frame of a table gives its clocks to the cloth inside it. */
export function TableTimesProvider(props: {
  table: Pick<TableInfo, "game" | "turnSeconds">;
  /** `SiteInfo.idleTurnSeconds`. Left out means 300. */
  idleTurnSeconds?: number;
  children: ReactNode;
}) {
  const timed = turnsAreTimed(props.table);
  const idleTurnSeconds = props.idleTurnSeconds ?? IDLE_TURN_SECONDS;
  const value = useMemo(
    () => ({ timed, idleTurnSeconds }),
    [timed, idleTurnSeconds],
  );
  return <Times.Provider value={value}>{props.children}</Times.Provider>;
}

/**
 * From how many seconds before the end of my turn the countdown shows:
 * the last 8 with a turn timer, the last 60 with none.
 *
 *     const countFrom = useCountdownFrom();
 *     const counting = myTurn && secondsLeft !== null && secondsLeft <= countFrom;
 */
export function useCountdownFrom(): number {
  return useContext(Times).timed ? COUNTDOWN_SECONDS : IDLE_COUNTDOWN_SECONDS;
}

/** How long a turn may take with no turn timer, in seconds. */
export function useIdleTurnSeconds(): number {
  return useContext(Times).idleTurnSeconds;
}

/**
 * A time in words, for a sentence: whole minutes when the time divides
 * ("1 minute", "5 minutes"), else seconds ("90 seconds").
 */
export function durationWords(t: I18n["t"], seconds: number): string {
  if (seconds === 60) return t("time_min1");
  if (seconds % 60 === 0) return t("time_min", seconds / 60);
  return t("time_sec", seconds);
}

/**
 * The turn timer of a table in a few words, for the line with its
 * terms: "20 seconds a turn", or "No timer · 5 minutes a turn at most".
 */
export function useTimerTerms(): (
  table: Pick<TableInfo, "turnSeconds">,
) => string {
  const { t } = useI18n();
  const idle = useIdleTurnSeconds();
  return (table) =>
    table.turnSeconds === null
      ? t("nt_timerOffMax", durationWords(t, idle))
      : t("nt_timerOn", table.turnSeconds);
}
