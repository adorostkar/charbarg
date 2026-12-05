import { useCallback, useRef, useState } from "react";
import type { MessageKey } from "../i18n/messages.ts";
import { errorKeyOf } from "./errorText.ts";

/**
 * For a form that waits for the server.
 *
 * `run` does the work. While it runs, `busy` is true: show the button
 * dimmed. A second `run` in that time does nothing. If the work throws,
 * `error` is the key of the text to show.
 */
export function useSubmit(): {
  busy: boolean;
  error: MessageKey | null;
  setError: (error: MessageKey | null) => void;
  /** Resolves to `true` if the work was done with no failure. */
  run: (work: () => void | Promise<void>) => Promise<boolean>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const running = useRef(false);

  const run = useCallback(async (work: () => void | Promise<void>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (failure) {
      setError(errorKeyOf(failure));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}
