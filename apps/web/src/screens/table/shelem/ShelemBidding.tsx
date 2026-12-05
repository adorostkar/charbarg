import type { Seat, ShelemBid, ShelemView } from "@charbarg/engine";
import { useState } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { ClothControls, ControlRow, Stepper } from "../bidding/Controls.tsx";
import { ClothPad } from "../bidding/Pad.tsx";
import { callRows, type BidChoices } from "./shelemTable.ts";

/** A bid as text: the number of points, or the name of a special bid. */
export function useBidText(): (bid: ShelemBid) => string {
  const { t, num } = useI18n();
  return (bid) =>
    bid === "shelem"
      ? t("sh_shelem")
      : bid === "blindShelem"
        ? t("sh_blind")
        : num(bid);
}

/**
 * The bidding, on an ivory pad in the middle of the cloth: one row for
 * each seat with all its calls, in the order they call. The highest bid
 * is marked, and so is the row of the seat that must call now.
 */
export function BiddingPad(props: {
  view: ShelemView;
  /** The name to show for a game seat. */
  nameOf: (seat: Seat) => string;
}) {
  const { t } = useI18n();
  const bidText = useBidText();
  return (
    <ClothPad label={t("sh_bidding")}>
      <table className="calls">
        <tbody>
          {callRows(props.view).map((row) => (
            <tr
              key={row.seat}
              className={cx(row.turn ? "is-current" : row.out && "is-out")}
            >
              <th scope="row">{props.nameOf(row.seat)}</th>
              {row.calls.map(({ call, highest }, index) =>
                call === "pass" ? (
                  <td key={index} className="calls__pass">
                    {t("pass")}
                  </td>
                ) : (
                  <td key={index} className={cx(highest && "is-highest")}>
                    {bidText(call)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </ClothPad>
  );
}

/**
 * My call: a bid in points with its two step buttons, and under it Pass,
 * Shelem and Blind Shelem. A call the rules do not allow now is dimmed.
 */
export function BidControls(props: {
  choices: BidChoices;
  onBid: (bid: ShelemBid) => void;
  onPass: () => void;
}) {
  const { t } = useI18n();
  const { numbers } = props.choices;
  const [picked, setPicked] = useState<number | null>(null);
  // The lowest bid the rules allow, until I choose a higher one.
  const at = Math.max(0, picked === null ? 0 : numbers.indexOf(picked));
  const value = numbers[at];
  return (
    <ClothControls>
      {value !== undefined && (
        <ControlRow>
          <Stepper
            label={t("sh_bidCol")}
            value={value}
            lower={numbers[at - 1] ?? null}
            higher={numbers[at + 1] ?? null}
            lowerLabel={t("sh_less")}
            higherLabel={t("sh_more")}
            onChange={setPicked}
          />
          <Button kind="main" onClick={() => props.onBid(value)}>
            {t("sh_bid", value)}
          </Button>
        </ControlRow>
      )}
      <ControlRow>
        <Button busy={!props.choices.pass} onClick={props.onPass}>
          {t("pass")}
        </Button>
        <Button
          busy={!props.choices.shelem}
          onClick={() => props.onBid("shelem")}
        >
          {t("sh_shelem")}
        </Button>
        <Button
          busy={!props.choices.blindShelem}
          onClick={() => props.onBid("blindShelem")}
        >
          {t("sh_blind")}
        </Button>
      </ControlRow>
      <p>{t("sh_special")}</p>
    </ClothControls>
  );
}
