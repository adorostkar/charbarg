import {
  CHARBARG_POINTS_TO_WIN,
  type CharbargView,
  type Seat,
} from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { bySide, sheetRows, sidesOf, type SideInfo } from "./charbargTable.ts";

/** The name of a game seat, as the table shows it. */
export type NameOf = (seat: Seat) => string;

/**
 * How a side is called on the score line and the sheet.
 * - A team: "We" and "They" for a player. A person who watches gets the
 *   two names.
 * - A player alone: "You" for me, the name for the others.
 */
export function useSideLabel(): (
  side: SideInfo,
  view: CharbargView,
  nameOf: NameOf,
) => string {
  const { t } = useI18n();
  return (side, view, nameOf) => {
    const [first, second] = side.seats;
    if (second === undefined) return side.mine ? t("you") : nameOf(first!);
    if (side.mine) return t("we");
    return view.viewer === "spectator"
      ? t("and", nameOf(first!), nameOf(second))
      : t("they");
  };
}

function useCounts() {
  const { t } = useI18n();
  return {
    cards: (count: number) =>
      count === 1 ? t("cb_cards1") : t("cb_cards", count),
    surs: (count: number) => (count === 1 ? t("cb_sur1") : t("cb_surs", count)),
  };
}

/** The match points of all sides: "23 – 22", or three numbers. */
export function CharbargPoints(props: {
  labels: readonly string[];
  points: readonly number[];
}) {
  const { t, num } = useI18n();
  const said = props.labels
    .map((label, index) => `${label} ${num(props.points[index]!)}`)
    .join(t("sep"));
  return (
    <span
      className="match-points"
      role="img"
      aria-label={`${t("points")}: ${said}`}
    >
      {props.points.map((points, index) => (
        // The sides of a match never change their order.
        <span className="cb-points__one" key={index}>
          {index > 0 && <i>–</i>}
          <b>{num(points)}</b>
        </span>
      ))}
    </span>
  );
}

/** The surs of a side in this hand: one saffron diamond for each. */
function SurMarks(props: { count: number }) {
  if (props.count === 0) return null;
  return (
    <span className="cb-surs" aria-hidden="true">
      {Array.from({ length: props.count }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  );
}

/**
 * The slim score line above the cloth: each side with its surs as
 * diamonds, and the match points. On desktop it also says how many cards
 * a side won in this hand.
 *
 * Two sides stand left and right of the points, as at the Hokm table.
 * Three sides stand in a row, each with its own points.
 */
export function CharbargScoreLine(props: {
  view: CharbargView;
  nameOf: NameOf;
}) {
  const { t, num } = useI18n();
  const label = useSideLabel();
  const counts = useCounts();
  const { view, nameOf } = props;
  const sides = sidesOf(view);
  const labels = sides.map((side) => label(side, view, nameOf));
  const won = bySide(view, view.capturedCounts);
  const surs = bySide(view, view.surs);
  const points = bySide(view, view.score);
  const three = sides.length > 2;

  const side = (index: number) => (
    <div
      className={cx(
        "score-line__team",
        !three && `score-line__team--${index === 0 ? "we" : "they"}`,
        three && "cb-line__side",
      )}
      key={index}
      role="img"
      aria-label={t(
        "cb_surA",
        labels[index]!,
        num(won[index]!),
        num(surs[index]!),
      )}
    >
      <b className="score-line__name">{labels[index]}</b>
      <SurMarks count={surs[index]!} />
      {three ? (
        <b className="cb-line__points">{num(points[index]!)}</b>
      ) : (
        <span className="cb-line__cards">{counts.cards(won[index]!)}</span>
      )}
    </div>
  );

  return (
    <div className={cx("panel score-line cb-line", three && "cb-line--three")}>
      {three ? (
        sides.map((_, index) => side(index))
      ) : (
        <>
          {side(0)}
          <div className="score-line__points">
            <CharbargPoints labels={labels} points={points} />
          </div>
          {side(1)}
        </>
      )}
    </div>
  );
}

/**
 * The score sheet: the title, one line with the terms of the match, the
 * sides with what they won in this hand, and the finished hands, newest
 * first.
 *
 * With `full` it also shows the match points in large numbers. The phone
 * panel uses that.
 */
export function CharbargScoreSheet(props: {
  view: CharbargView | null;
  nameOf: NameOf;
  /** The stake of the match, in the smallest unit of the site currency. */
  stake: number;
  full?: boolean;
}) {
  const { t, num, money } = useI18n();
  const label = useSideLabel();
  const counts = useCounts();
  const { view, nameOf } = props;
  const head = (
    <>
      <h2 className="heading score-sheet__title">{t("scoreTitle")}</h2>
      <p className="score-sheet__sub">
        {props.stake > 0
          ? t("scoreSub", CHARBARG_POINTS_TO_WIN, money(props.stake))
          : t("scoreSub0", CHARBARG_POINTS_TO_WIN)}
      </p>
    </>
  );
  if (!view) {
    return (
      <div className="score-sheet">
        {head}
        <p className="note">{t("ss_none")}</p>
      </div>
    );
  }

  const sides = sidesOf(view);
  const labels = sides.map((side) => label(side, view, nameOf));
  const won = bySide(view, view.capturedCounts);
  const surs = bySide(view, view.surs);
  const points = bySide(view, view.score);
  const rows = sheetRows(view);
  const three = sides.length > 2;

  const team = (index: number) => {
    const { seats } = sides[index]!;
    // A team is named under its label, unless the label has the names.
    const pair =
      seats.length === 2 ? t("and", nameOf(seats[0]!), nameOf(seats[1]!)) : "";
    const place =
      index === 0 ? "start" : index === sides.length - 1 ? "end" : "mid";
    return (
      <div
        className={`score-sheet__team score-sheet__team--${place}`}
        key={index}
      >
        <span className="label">{labels[index]}</span>
        {pair && pair !== labels[index] && <b>{pair}</b>}
        <i>{`${counts.cards(won[index]!)} · ${counts.surs(surs[index]!)}`}</i>
        {three && props.full && (
          <b className="cb-sheet__points">{num(points[index]!)}</b>
        )}
      </div>
    );
  };

  return (
    <div className="score-sheet cb-sheet">
      {head}
      <div
        className={cx("score-sheet__teams", three && "cb-sheet__teams--three")}
      >
        {three ? (
          sides.map((_, index) => team(index))
        ) : (
          <>
            {team(0)}
            {props.full ? (
              <CharbargPoints labels={labels} points={points} />
            ) : (
              <span />
            )}
            {team(1)}
          </>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="note">{t("ss_none")}</p>
      ) : (
        <table className="score-sheet__hands">
          <thead>
            <tr>
              <th className="label" scope="col">
                {t("colHand")}
              </th>
              {labels.map((name, index) => (
                <th className="label is-num" scope="col" key={index}>
                  {name}
                </th>
              ))}
              <th className="label is-num" scope="col">
                {t("cb_cMatch")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.number}>
                <td>{num(row.number)}</td>
                {row.points.map((gained, index) => (
                  <td className="is-num" key={index}>
                    <bdi dir="ltr">{`+${num(gained)}`}</bdi>
                    {row.surs[index]! > 0 && (
                      <small>{counts.surs(row.surs[index]!)}</small>
                    )}
                  </td>
                ))}
                <td className="is-num cb-sheet__match">
                  {row.score.map((n) => num(n)).join(" – ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
