import type { Suit } from "@charbarg/engine";
import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";
import { isRedSuit, STAR_OUTLINE, SuitIcon } from "./Icon.tsx";
import { Monogram } from "./Monogram.tsx";

/**
 * The mark of a player at the table: the star with the initial.
 *
 * - `hakem`: gold marks the Hakem, wherever they sit. Gold never means "me".
 * - `turn`: a thin ivory outline that pulses slowly. With reduced motion
 *   it is a steady line.
 */
export function SeatMark(props: {
  name: string;
  turn?: boolean;
  hakem?: boolean;
}) {
  return (
    <span
      className={cx(
        "seat-mark",
        props.turn && "is-turn",
        props.hakem && "is-hakem",
      )}
    >
      <svg
        className="seat-mark__ring"
        viewBox="-14 -14 28 28"
        aria-hidden="true"
      >
        <path d={STAR_OUTLINE} vectorEffect="non-scaling-stroke" />
      </svg>
      <Monogram name={props.name} />
    </span>
  );
}

/** The small saffron tag under the name of the Hakem. */
export function HakemTag() {
  const { t } = useI18n();
  return <span className="hakem-tag">{t("hakem")}</span>;
}

/**
 * The trump suit: one large suit mark in an ivory star, with the small
 * label TRUMP under it. It sits in the top-left corner of the cloth, also
 * in Persian.
 */
export function TrumpMark(props: { suit: Suit }) {
  const { t, dir } = useI18n();
  return (
    <div
      className={cx("trump", isRedSuit(props.suit) && "trump--red")}
      dir={dir}
      role="img"
      aria-label={`${t("trump")}: ${t(`s_${props.suit}`)}`}
    >
      <span className="trump__star">
        <SuitIcon suit={props.suit} />
      </span>
      <span className="label">{t("trump")}</span>
    </div>
  );
}
