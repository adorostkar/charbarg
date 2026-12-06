import type { Seat, SpadesBid, SpadesView } from "@charbarg/engine";
import { useState } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { STAR_OUTLINE, SuitIcon } from "../../../ui/Icon.tsx";
import { CardBack } from "../../../ui/PlayingCard.tsx";
import { ClothControls, ControlRow, Stepper } from "../bidding/Controls.tsx";
import { ClothPad } from "../bidding/Pad.tsx";
import { biddingOrder, type BidChoices } from "./spadesTable.ts";

/** A bid as text: the number of tricks, or the name of a Nil bid. */
export function useBidText(): (bid: SpadesBid) => string {
  const { t, num } = useI18n();
  return (bid) =>
    bid === "nil" ? t("nil") : bid === "blindNil" ? t("blindNil") : num(bid);
}

/**
 * The bids, on an ivory pad in the middle of the cloth: one row for each
 * seat, in the order they bid. The row of the seat that bids now is
 * marked.
 */
export function BidsPad(props: {
  view: SpadesView;
  /** The name to show for a game seat. */
  nameOf: (seat: Seat) => string;
}) {
  const { t } = useI18n();
  const bidText = useBidText();
  const { view } = props;
  return (
    <ClothPad label={t("sp_bids")}>
      <table className="calls">
        <tbody>
          {biddingOrder(view).map((seat) => {
            const bid = view.bids[seat] ?? null;
            return (
              <tr key={seat} className={cx(view.turn === seat && "is-current")}>
                <th scope="row">{props.nameOf(seat)}</th>
                <td>{bid === null ? "" : bidText(bid)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ClothPad>
  );
}

/**
 * My bid: a number of tricks with its two step buttons, and Nil beside
 * it. A bid the rules do not allow now is not offered.
 *
 * The number starts at the lowest bid the rules allow, whatever my
 * cards are: the page gives no advice.
 */
export function BidControls(props: {
  choices: BidChoices;
  onBid: (bid: SpadesBid) => void;
}) {
  const { t } = useI18n();
  const { numbers, nil } = props.choices;
  const [picked, setPicked] = useState<number | null>(null);
  const at = Math.max(0, picked === null ? 0 : numbers.indexOf(picked));
  const value = numbers[at];
  return (
    <ClothControls>
      <ControlRow>
        {value !== undefined && (
          <>
            <Stepper
              label={t("sp_rBid")}
              value={value}
              lower={numbers[at - 1] ?? null}
              higher={numbers[at + 1] ?? null}
              lowerLabel={t("sp_less")}
              higherLabel={t("sp_more")}
              onChange={setPicked}
            />
            <Button kind="main" onClick={() => props.onBid(value)}>
              {t("sp_bid", value)}
            </Button>
          </>
        )}
        {nil && (
          <Button className="btn--narrow" onClick={() => props.onBid("nil")}>
            {t("nil")}
          </Button>
        )}
      </ControlRow>
      {nil && <p>{t("sp_nilHint")}</p>}
    </ClothControls>
  );
}

/**
 * My cards are face down: I look at them, or I bid Blind Nil without
 * looking.
 */
export function BlindControls(props: {
  onLook: () => void;
  onBlindNil: () => void;
}) {
  const { t } = useI18n();
  return (
    <ClothControls>
      <ControlRow>
        <Button kind="main" onClick={props.onLook}>
          {t("sp_look")}
        </Button>
        <Button onClick={props.onBlindNil}>{t("blindNil")}</Button>
      </ControlRow>
      <p>{t("sp_blindHint")}</p>
    </ClothControls>
  );
}

/** My cards while they lie face down: as many card backs as I hold cards. */
export function FaceDownHand(props: { count: number }) {
  return (
    <div className="hand" aria-hidden="true">
      {Array.from({ length: props.count }, (_, index) => (
        <span className="hand__slot" key={index}>
          <CardBack />
        </span>
      ))}
    </div>
  );
}

/**
 * The spade mark in the corner of the cloth. Spades are always trump.
 * The mark says if a spade may be led: an empty dashed star while spades
 * are not broken, the full star once they are.
 */
export function SpadeMark(props: { broken: boolean }) {
  const { t, dir } = useI18n();
  const { broken } = props;
  return (
    <div
      className={cx("trump trump--spades", !broken && "trump--shut")}
      dir={dir}
      role="img"
      aria-label={t(broken ? "sp_openA" : "sp_shutA")}
    >
      <span className="trump__star">
        <svg
          className="trump__outline"
          viewBox="-13 -13 26 26"
          aria-hidden="true"
        >
          <path d={STAR_OUTLINE} vectorEffect="non-scaling-stroke" />
        </svg>
        <SuitIcon suit="S" />
      </span>
      <span className="label">{t(broken ? "sp_open" : "sp_shut")}</span>
    </div>
  );
}
