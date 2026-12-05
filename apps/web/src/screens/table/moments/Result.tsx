import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import type { Pair } from "../../../ui/Score.tsx";

/**
 * A layer over the cloth with a result: of a hand, of the match, or of a
 * match that ended early. It has a small label, a title, and then what
 * the result needs.
 */
export function ResultLayer(props: {
  label: string;
  title: string;
  children: ReactNode;
}) {
  const { dir } = useI18n();
  return (
    <div className="result" dir={dir} role="status">
      <div className="result__box">
        <span className="label">{props.label}</span>
        <h2>{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}

/** Two large numbers, "We" first: the tricks of a hand, or the points. */
export function ResultNumbers(props: { numbers: Pair }) {
  const { t, num } = useI18n();
  const [we, they] = props.numbers;
  return (
    <div
      className="result__numbers"
      role="img"
      aria-label={`${t("we")} ${num(we)}${t("sep")}${t("they")} ${num(they)}`}
    >
      <span>
        <i>{t("we")}</i>
        <b>{num(we)}</b>
      </span>
      <em>–</em>
      <span>
        <i>{t("they")}</i>
        <b>{num(they)}</b>
      </span>
    </div>
  );
}
