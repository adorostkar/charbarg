import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { Num } from "../../../ui/Num.tsx";

/**
 * A number of points. A loss is red where there is room for colour.
 * `Num` keeps the minus sign in front of the digits in both languages.
 */
export function Points(props: { value: number }) {
  return (
    <span className={cx("points", props.value < 0 && "is-neg")}>
      <Num value={props.value} />
    </span>
  );
}

/** Points won or lost: always with a sign, such as "+90", "+0" or "−250". */
export function Gain(props: { value: number }) {
  const { num } = useI18n();
  const { value } = props;
  return <bdi dir="ltr">{`${value < 0 ? "" : "+"}${num(value)}`}</bdi>;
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
