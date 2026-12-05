import type { Suit } from "@charbarg/engine";
import { useState } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { isRedSuit, STAR_OUTLINE, SuitIcon } from "../../../ui/Icon.tsx";

/** The suits in the order of the four stars: two rows of two. */
const SUITS: readonly Suit[] = ["S", "H", "D", "C"];

/**
 * The Hakem chooses the trump: four suit stars, then one button that
 * says the choice. A tap on a star only picks. The button sends it.
 */
export function TrumpPicker(props: {
  /** The suits the rules allow. */
  suits: readonly Suit[];
  onChoose: (suit: Suit) => void;
}) {
  const { t, dir } = useI18n();
  const [picked, setPicked] = useState<Suit | null>(null);
  return (
    <div className="trump-pick" dir={dir}>
      <span className="label">{t("p_title")}</span>
      <div className="trump-pick__suits" role="group" aria-label={t("p_title")}>
        {SUITS.filter((suit) => props.suits.includes(suit)).map((suit) => (
          <button
            key={suit}
            type="button"
            className={cx(
              "trump-pick__suit",
              isRedSuit(suit) && "trump-pick__suit--red",
            )}
            aria-pressed={picked === suit}
            aria-label={t(`s_${suit}`)}
            onClick={() => setPicked(suit)}
          >
            <SuitIcon suit={suit} />
          </button>
        ))}
      </div>
      <Button
        kind="main"
        busy={picked === null}
        onClick={() => picked && props.onChoose(picked)}
      >
        {picked ? t("p_go", t(`s_${picked}`)) : t("p_none")}
      </Button>
      <small>{t("p_five")}</small>
    </div>
  );
}

/** Everyone else waits while the Hakem chooses the trump. */
export function TrumpWait(props: {
  /** The name of the Hakem. */
  hakem: string;
  /** I hold cards: the line about my first five cards shows. */
  seated: boolean;
}) {
  const { t, dir } = useI18n();
  return (
    <div className="trump-pick" dir={dir} role="status">
      <span className="trump-pick__unknown">
        <svg viewBox="-13 -13 26 26" aria-hidden="true">
          <path d={STAR_OUTLINE} vectorEffect="non-scaling-stroke" />
        </svg>
        <span>?</span>
      </span>
      <b>{t("p_wait", props.hakem)}</b>
      {props.seated && <small>{t("p_waitFive")}</small>}
    </div>
  );
}
