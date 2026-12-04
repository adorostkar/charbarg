import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/**
 * The design has one breakpoint: 900 px. Below it is the phone layout.
 */
export type LayoutMode = "phone" | "desktop";

const DESKTOP_QUERY = "(min-width: 900px)";

const LayoutContext = createContext<LayoutMode>("phone");

function watchWindow(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function readWindow(): LayoutMode {
  if (typeof window.matchMedia !== "function") return "phone";
  return window.matchMedia(DESKTOP_QUERY).matches ? "desktop" : "phone";
}

/**
 * Wraps the app in a box that carries the layout as a class: `is-desktop`
 * or `is-phone`. The styles look at this class and not at the window width.
 * That is why the phone preview can show the phone layout in a wide window:
 * it passes `force="phone"`.
 */
export function LayoutProvider(props: {
  force?: LayoutMode;
  children: ReactNode;
}) {
  const fromWindow = useSyncExternalStore(watchWindow, readWindow);
  const mode = props.force ?? fromWindow;
  return (
    <LayoutContext.Provider value={mode}>
      <div className={`layout is-${mode}`}>{props.children}</div>
    </LayoutContext.Provider>
  );
}

/** The layout of the nearest `LayoutProvider`. */
export function useLayoutMode(): LayoutMode {
  return useContext(LayoutContext);
}
