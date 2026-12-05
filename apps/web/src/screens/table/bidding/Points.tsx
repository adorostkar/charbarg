import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";

/** How a number of points is written: with a true minus sign, never a hyphen. */
function useSigned(): (value: number, plus: boolean) => string {
  const { num } = useI18n();
  return (value, plus) =>
    `${value < 0 ? "−" : plus ? "+" : ""}${num(Math.abs(value))}`;
}

/**
 * A number of points. The sign stays in front of the number in both
 * languages. A loss is red where there is room for colour.
 */
export function Points(props: { value: number }) {
  const signed = useSigned();
  return (
    <bdi dir="ltr" className={cx("points", props.value < 0 && "is-neg")}>
      {signed(props.value, false)}
    </bdi>
  );
}

/** Points won or lost: always with a sign, such as "+90" or "−250". */
export function Gain(props: { value: number }) {
  const signed = useSigned();
  return <bdi dir="ltr">{signed(props.value, true)}</bdi>;
}

/**
 * Points beside a team name in the score line: what the team has in this
 * hand. With `of` it is a part of a whole, such as "60/120": the points
 * made so far and the bid.
 */
export function HandPoints(props: { value: number; of?: number }) {
  const { t, num, lang } = useI18n();
  return (
    // English reads "60/120" left to right. Persian reads "۶۰ از ۱۲۰".
    <span className="hand-points" dir={lang === "fa" ? undefined : "ltr"}>
      <b>{num(props.value)}</b>
      {props.of !== undefined && <i>{t("outOf", props.of)}</i>}
    </span>
  );
}

/**
 * The score of the match: only the two numbers, "We" first, such as
 * "480 – 130". A score below zero is red. The word "Points" is not shown.
 * Screen readers get it from the label.
 */
export function MatchScore(props: { score: readonly [number, number] }) {
  const { t } = useI18n();
  const signed = useSigned();
  const [we, they] = props.score;
  const label = `${t("points")}: ${t("we")} ${signed(we, false)}${t("sep")}${t("they")} ${signed(they, false)}`;
  return (
    <span className="match-points" role="img" aria-label={label}>
      <b>
        <Points value={we} />
      </b>
      <i>–</i>
      <b>
        <Points value={they} />
      </b>
    </span>
  );
}
