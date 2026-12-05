import type { CharbargHandScore } from "@charbarg/engine";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { ResultLayer } from "../moments/Result.tsx";
import { CharbargPoints } from "./CharbargScore.tsx";
import type { Count } from "./charbargTable.ts";

/** Whole seconds from `seconds` down to 1, one step each second. */
function useCountdown(seconds: number): number {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 1) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return left;
}

/**
 * The count at the end of a hand, as a layer over the cloth: what gave
 * points to each side, the points of the hand, who took the cards that
 * were left on the table, the match points, and the seconds to the next
 * hand.
 *
 * The sides are in the order of the score line. `points` and `score`
 * follow it.
 */
export function CharbargCount(props: {
  count: Count;
  /** The name of each side, as on the score line. */
  labels: readonly string[];
  /** The points of each side in this hand, item by item. */
  points: readonly CharbargHandScore[];
  /** The match points of each side after this hand. */
  score: readonly number[];
  /** Who took the cards left on the table: the name, or `null` for me. */
  takenBy: string | null;
  /** How long the layer stays, in seconds. */
  seconds: number;
}) {
  const { t, num } = useI18n();
  const { count, points } = props;
  const left = useCountdown(props.seconds);
  const none = "–";
  const plain = (value: number) => (value > 0 ? num(value) : none);

  const row = (
    label: string,
    cell: (side: CharbargHandScore) => ReactNode,
    total = false,
  ) => (
    <tr className={cx(total && "cb-count__total")}>
      <th scope="row">{label}</th>
      {points.map((side, index) => (
        <td key={index}>{cell(side)}</td>
      ))}
    </tr>
  );

  const { taken } = count;
  const cards = taken?.cards ?? 0;
  return (
    <ResultLayer
      label={t("h_lbl", count.hand.handNumber)}
      title={t("cb_count")}
    >
      <table className={cx("cb-count", points.length > 2 && "cb-count--three")}>
        <thead>
          <tr>
            <td />
            {props.labels.map((label, index) => (
              <th scope="col" key={index}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {row(t("cb_rClubs"), (side) => (
            <>
              {plain(side.clubsPoints)}
              <small>
                {side.clubs === 1
                  ? t("cb_nClubs1")
                  : t("cb_nClubs", side.clubs)}
              </small>
            </>
          ))}
          {row(t("cb_r10"), (side) => plain(side.tenOfDiamonds))}
          {row(t("cb_r2"), (side) => plain(side.twoOfClubs))}
          {row(t("cb_rA"), (side) => plain(side.aces))}
          {row(t("cb_rJ"), (side) => plain(side.jacks))}
          {row(t("cb_rSur"), (side) =>
            side.surs > 0 ? (
              <>
                {num(side.surPoints)}
                <small>
                  {side.surs === 1 ? t("cb_sur1") : t("cb_surs", side.surs)}
                </small>
              </>
            ) : (
              none
            ),
          )}
          {row(
            t("points"),
            (side) => (
              <bdi dir="ltr">{`+${num(side.total)}`}</bdi>
            ),
            true,
          )}
        </tbody>
      </table>
      {taken?.lastCapture && (
        <p className="result__small">
          {props.takenBy === null
            ? cards === 1
              ? t("cb_lastTakeYou1")
              : t("cb_lastTakeYou", cards)
            : cards === 1
              ? t("cb_lastTake1", props.takenBy)
              : t("cb_lastTake", props.takenBy, cards)}
        </p>
      )}
      <p className="result__match">
        <span>{t("h_match")}</span>
        <CharbargPoints labels={props.labels} points={props.score} />
      </p>
      {count.next && (
        <p className="result__next">
          {left === 1 ? t("h_next1") : t("h_next", left)}
        </p>
      )}
    </ResultLayer>
  );
}
