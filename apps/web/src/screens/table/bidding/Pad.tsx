import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";

/**
 * An ivory pad in the middle of the cloth: a small table that the players
 * must read, such as the calls of the bidding.
 */
export function ClothPad(props: { label: string; children: ReactNode }) {
  const { dir } = useI18n();
  return (
    <div className="cloth-pad" dir={dir}>
      <span className="label">{props.label}</span>
      {props.children}
    </div>
  );
}
