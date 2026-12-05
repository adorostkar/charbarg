import { useCallback, useEffect, useRef, useState } from "react";
import { failureCode, type FailureCode } from "./client.ts";

/** What a page knows about data it asked the server for. */
export type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "failed"; code: FailureCode };

/**
 * Asks the server for data when the page opens, and again when `key`
 * changes. A later ask that fails keeps the data that is there.
 * Data that changes by itself comes over a socket: see `useLive.ts`.
 *
 * `reload` asks again now.
 */
export function useLoad<T>(
  load: () => Promise<T>,
  key: string,
): { state: Loaded<T>; reload: () => Promise<void> } {
  // The data is kept with the key it was asked for.
  const [held, setHeld] = useState<{ key: string; state: Loaded<T> }>({
    key,
    state: { status: "loading" },
  });

  // The newest `load`, without making the effect run again.
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });

  const ask = useCallback(async (forKey: string, isStale: () => boolean) => {
    try {
      const data = await latest.current();
      if (!isStale()) setHeld({ key: forKey, state: { status: "ok", data } });
    } catch (error) {
      if (isStale()) return;
      const code = failureCode(error);
      setHeld((old) =>
        old.key === forKey && old.state.status === "ok"
          ? old
          : { key: forKey, state: { status: "failed", code } },
      );
    }
  }, []);

  useEffect(() => {
    let stale = false;
    void ask(key, () => stale);
    return () => {
      stale = true;
    };
  }, [ask, key]);

  return {
    // Data of another key is not shown: it belongs to another page.
    state: held.key === key ? held.state : { status: "loading" },
    reload: useCallback(() => ask(key, () => false), [ask, key]),
  };
}
