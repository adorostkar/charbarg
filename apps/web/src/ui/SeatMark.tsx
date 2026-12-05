import type { Suit } from "@charbarg/engine";
import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";
import { Icon, isRedSuit, STAR_OUTLINE, SuitIcon } from "./Icon.tsx";
import { LeftStamp, useLeftStamp } from "./LeftStamp.tsx";
import { Monogram } from "./Monogram.tsx";

/**
 * The mark of a player at the table: the star with the initial.
 *
 * - `hakem`: gold marks the Hakem, wherever they sit. Gold never means "me".
 * - `turn`: a thin ivory outline that pulses slowly. With reduced motion
 *   it is a steady line.
 * - `bot`: a bot sits here. The star is turquoise with a diamond, the same
 *   diamond as a bot in the lobby.
 * - `left`: the player left the table. Where the stamp is on (see
 *   `LeftStamp.tsx`), it lies across the star.
 */
export function SeatMark(props: {
  name: string;
  turn?: boolean;
  hakem?: boolean;
  bot?: boolean;
  left?: boolean;
}) {
  const stamped = useLeftStamp() && props.left === true;
  return (
    <span
      className={cx(
        "seat-mark",
        props.turn && "is-turn",
        props.hakem && "is-hakem",
        stamped && "is-left",
      )}
    >
      <svg
        className="seat-mark__ring"
        viewBox="-14 -14 28 28"
        aria-hidden="true"
      >
        <path d={STAR_OUTLINE} vectorEffect="non-scaling-stroke" />
      </svg>
      {props.bot ? (
        <span className="monogram monogram--bot" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 2 22 12 12 22 2 12Z" />
          </svg>
        </span>
      ) : (
        <Monogram name={props.name} />
      )}
      {stamped && <LeftStamp />}
    </span>
  );
}

/**
 * The mark of an empty seat: a dashed star.
 * With `onInvite` it has a plus and is a button that invites someone to
 * the seat.
 */
export function EmptySeatMark(props: {
  /** What a screen reader says for the button. */
  label: string;
  onInvite?: () => void;
}) {
  const star = (
    <svg
      className="empty-seat__star"
      viewBox="-13 -13 26 26"
      aria-hidden="true"
    >
      <path d={STAR_OUTLINE} vectorEffect="non-scaling-stroke" />
    </svg>
  );
  return props.onInvite ? (
    <button
      type="button"
      className="empty-seat"
      aria-label={props.label}
      onClick={props.onInvite}
    >
      {star}
      <Icon name="plus" />
    </button>
  ) : (
    <span className="empty-seat" aria-hidden="true">
      {star}
    </span>
  );
}

/**
 * The small saffron tag under the name of the Hakem. Another game gives
 * its own words with `text`, such as the bid of the player who won it.
 */
export function HakemTag(props: { text?: string }) {
  const { t } = useI18n();
  return <span className="hakem-tag">{props.text ?? t("hakem")}</span>;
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
