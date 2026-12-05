import type { CharbargHandScore } from "@charbarg/engine";
import { useEffect, useState, type ReactNode } from "react";
import { Filled } from "../../../i18n/Filled.tsx";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { CardName } from "../../../ui/PlayingCard.tsx";
import { ResultLayer } from "../moments/Result.tsx";
import { CharbargPoints } from "./CharbargScore.tsx";
import type { Count, Stop } from "./charbargTable.ts";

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
 * What gave points to each side, item by item, and the points of the
 * hand. The sides are in the order of the score line.
 *
 * `soFar`: the count in the middle of a hand, after "per shodam". There
 * the points for the clubs go only to a side with 7 clubs or more.
 */
function PointsTable(props: {
  labels: readonly string[];
  points: readonly CharbargHandScore[];
  soFar?: boolean;
}) {
  const { t, num } = useI18n();
  const { points } = props;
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

  return (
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
        {row(t(props.soFar ? "cb_rClubs7" : "cb_rClubs"), (side) => (
          <>
            {plain(side.clubsPoints)}
            <small>
              {side.clubs === 1 ? t("cb_nClubs1") : t("cb_nClubs", side.clubs)}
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
  );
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
  const { t } = useI18n();
  const { count, points } = props;
  const left = useCountdown(props.seconds);
  const { taken } = count;
  const cards = taken?.cards ?? 0;
  return (
    <ResultLayer
      label={t("h_lbl", count.hand.handNumber)}
      title={t("cb_count")}
    >
      <PointsTable labels={props.labels} points={points} />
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

/**
 * A player said "per shodam", as a layer over the cloth: who said it and
 * with which card, what each side has for sure, the match points with
 * that added, and what it means: a side wins the match, or the best
 * sides are level and the hand goes on.
 *
 * The sides are in the order of the score line. `points` and `score`
 * follow it.
 */
export function CharbargStop(props: {
  stop: Stop;
  /** The name of each side, as on the score line. */
  labels: readonly string[];
  points: readonly CharbargHandScore[];
  score: readonly number[];
  /** Who said it: the name, or `null` for me. */
  by: string | null;
  /** "Your team won the match", when a side has the most points. */
  won: string | null;
  /** How long the layer stays, in seconds. */
  seconds: number;
}) {
  const { t } = useI18n();
  const { stop } = props;
  const left = useCountdown(props.seconds);
  return (
    <ResultLayer
      label={t("h_lbl", stop.handNumber)}
      title={props.by === null ? t("cb_psYou") : t("cb_psBy", props.by)}
    >
      <p className="result__small">
        <Filled text="cb_psWith" parts={[<CardName card={stop.card} />]} />
      </p>
      <PointsTable labels={props.labels} points={props.points} soFar />
      <p className="result__match">
        <span>{t("h_match")}</span>
        <CharbargPoints labels={props.labels} points={props.score} />
      </p>
      {props.won === null ? (
        <>
          <p className="result__small cb-stop__end">{t("cb_psLevel")}</p>
          <p className="result__next">
            {left === 1 ? t("cb_psOn1") : t("cb_psOn", left)}
          </p>
        </>
      ) : (
        <p className="cb-stop__end cb-stop__end--won">{props.won}</p>
      )}
    </ResultLayer>
  );
}
