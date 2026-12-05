import {
  API,
  type HistoryGame,
  type LeaderboardFilter,
  type LeaderboardResponse,
} from "@charbarg/protocol";
import { useCallback, useEffect, useState } from "react";
import { call, type FailureCode, failureCode } from "../api/client.ts";
import { useLoad } from "../api/useLoad.ts";

/*
 * What the stats page asks the server for. The server counts the games
 * that ended before each read, so the page asks when it opens.
 */

/**
 * My games that are over, newest first. The server gives 20 at a time:
 * `older` asks for the next part and puts it at the end.
 */
export function useHistory() {
  const first = useLoad(() => call(API.getHistory, null), "history");
  // The parts after the first one, and where the next one starts.
  const [more, setMore] = useState<{
    games: HistoryGame[];
    next: string | null;
  } | null>(null);

  const start = first.state.status === "ok" ? first.state.data : null;
  const next = more ? more.next : (start?.next ?? null);
  const older = useCallback(async () => {
    if (next === null) return;
    const part = await call(API.getHistoryBefore, null, { before: next });
    setMore((old) => ({
      games: [...(old?.games ?? []), ...part.games],
      next: part.next,
    }));
  }, [next]);

  return {
    state: first.state,
    reload: first.reload,
    games: start ? [...start.games, ...(more?.games ?? [])] : [],
    hasOlder: next !== null,
    older,
  };
}

/**
 * The leaderboard for a filter. While the board of a new filter is on
 * its way, the one before stays. With `wanted` false nothing is asked:
 * the leaderboard is for members, and the server refuses a guest.
 */
export function useLeaderboard(filter: LeaderboardFilter, wanted: boolean) {
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [failed, setFailed] = useState<FailureCode | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    call(API.getLeaderboard, null, { game: filter }).then(
      (data) => {
        if (stale) return;
        setBoard(data);
        setFailed(null);
      },
      (error: unknown) => {
        if (!stale) setFailed(failureCode(error));
      },
    );
    return () => {
      stale = true;
    };
  }, [filter, wanted, attempt]);
  return {
    board: wanted ? board : null,
    /** Why the last ask got no answer, or `null`. */
    failed,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
