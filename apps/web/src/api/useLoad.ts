import { useCallback, useEffect, useRef, useState } from "react";
import { failureCode, type FailureCode } from "./client.ts";

/** What a page knows about data it asked the server for. */
export type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "failed"; code: FailureCode };

/**
 * Asks the server for data when the page opens, and again when `key`
 * changes. With `everyMs` it asks again in that rhythm, and when the
 * person comes back to the page. A failure of such a later ask keeps the
 * data that is there, unless `dropOn` says the code means the data is gone.
 *
 * `reload` asks again now.
 */
export function useLoad<T>(
  load: () => Promise<T>,
  key: string,
  options: { everyMs?: number; dropOn?: readonly FailureCode[] } = {},
): { state: Loaded<T>; reload: () => Promise<void> } {
  // The data is kept with the key it was asked for.
  const [held, setHeld] = useState<{ key: string; state: Loaded<T> }>({
    key,
    state: { status: "loading" },
  });
  const { everyMs, dropOn } = options;

  // The newest `load` and options, without making the effect run again.
  const latest = useRef({ load, dropOn });
  useEffect(() => {
    latest.current = { load, dropOn };
  });

  const ask = useCallback(async (forKey: string, isStale: () => boolean) => {
    try {
      const data = await latest.current.load();
      if (!isStale()) setHeld({ key: forKey, state: { status: "ok", data } });
    } catch (error) {
      if (isStale()) return;
      const code = failureCode(error);
      setHeld((old) =>
        old.key === forKey &&
        old.state.status === "ok" &&
        !latest.current.dropOn?.includes(code)
          ? old
          : { key: forKey, state: { status: "failed", code } },
      );
    }
  }, []);

  useEffect(() => {
    let stale = false;
    const again = () => {
      if (document.visibilityState === "visible") void ask(key, () => stale);
    };
    void ask(key, () => stale);
    const timer =
      everyMs === undefined ? undefined : setInterval(again, everyMs);
    if (everyMs !== undefined) {
      document.addEventListener("visibilitychange", again);
      window.addEventListener("focus", again);
    }
    return () => {
      stale = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [ask, key, everyMs]);

  return {
    // Data of another key is not shown: it belongs to another page.
    state: held.key === key ? held.state : { status: "loading" },
    reload: useCallback(() => ask(key, () => false), [ask, key]),
  };
}
