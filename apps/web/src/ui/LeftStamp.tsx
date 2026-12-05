import { createContext, useContext, type ReactNode } from "react";
import { useI18n } from "../i18n/I18n.tsx";

/*
 * The stamp on a player who left the table: a small plate in the look
 * of a rubber stamp, across the star of the seat. The name beside the
 * star stays as it is.
 *
 * It is a new look that waits for a yes. Until then it shows only
 * inside `LeftStampPreview`, which the sample pages use. Everywhere
 * else a seat says "Left the table" in words, as before.
 */
const Preview = createContext(false);

/** Everything inside shows the stamp on a player who left. */
export function LeftStampPreview(props: { children: ReactNode }) {
  return <Preview value={true}>{props.children}</Preview>;
}

/** Does a seat show the stamp here, in place of the words? */
export function useLeftStamp(): boolean {
  return useContext(Preview);
}

/** The stamp itself. It goes inside the mark of a seat. */
export function LeftStamp() {
  const { t } = useI18n();
  return <span className="left-stamp">{t("leftStamp")}</span>;
}
