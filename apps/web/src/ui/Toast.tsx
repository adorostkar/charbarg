import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cx } from "./cx.ts";

/** How long a toast stays, in milliseconds. */
export const TOAST_MS = 2600;

const ToastContext = createContext<((message: string) => void) | null>(null);

/**
 * Shows short messages at the bottom of the screen, one at a time.
 * A new message takes the place of the old one.
 * Put it inside the layout wrapper, so the phone preview keeps it in its box.
 */
export function ToastProvider(props: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback((text: string) => {
    setMessage(text);
    setShown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(false), TOAST_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={show}>
      {props.children}
      <div className={cx("toast", shown && "is-on")} role="status">
        {message}
      </div>
    </ToastContext.Provider>
  );
}

/** Returns a function that shows a message for a short time. */
export function useToast(): (message: string) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast needs a ToastProvider above it");
  return show;
}
