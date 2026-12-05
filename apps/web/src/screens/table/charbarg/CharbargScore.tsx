import { CHARBARG_POINTS_TO_WIN, type Seat } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { useTeamWords } from "../teams.ts";
import {
  bySide,
  hasSide,
  sheetRows,
  sidesOf,
  type SeenView,
} from "./charbargTable.ts";

/** The name of a game seat, as the table shows it. */
export type NameOf = (seat: Seat) => string;

/**
 * How the sides of a match are called on this page, in the order of
 * `sidesOf`.
 * - Two teams: "We" and "They" for a player. A person who watches reads
 *   "Team 1" and "Team 2" where there is little room, and the names of
 *   the players where there is room.
 * - Every player alone: "You" for me, the name for the others.
 */
export interface SideWords {
  /** For a place with little room, such as the head of a column. */
  short: string[];
  /** For a place with room, such as the score line. */
  long: string[];
  /** The title of the end of the match, for the side that won. */
  won: (index: number) => string;
}

export function useSideWords(view: SeenView, nameOf: NameOf): SideWords {
  const { t } = useI18n();
  const sides = sidesOf(view);
  const names = sides.map((side) => side.seats.map(nameOf));
  // A person whose seat a bot plays still has a team: "We" and "They".
  const teams = useTeamWords(!hasSide(view), [names[0] ?? [], names[1] ?? []]);
  if (sides.length === 2 && sides.every((side) => side.seats.length === 2)) {
    return {
      short: [...teams.short],
      long: [...teams.long],
      won: (index) => teams.won("match", index === 0),
    };
  }
  const alone = sides.map((side, index) =>
    side.mine ? t("you") : names[index]![0]!,
  );
  return {
    short: alone,
    long: alone,
    won: (index) =>
      sides[index]?.mine ? t("cb_wonYou") : t("cb_wonBy", alone[index]!),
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
export function CharbargScoreLine(props: { view: SeenView; nameOf: NameOf }) {
  const { t, num } = useI18n();
  const counts = useCounts();
  const { view, nameOf } = props;
  const sides = sidesOf(view);
  const labels = useSideWords(view, nameOf).long;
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
  view: SeenView | null;
  nameOf: NameOf;
  /** The stake of the match, in the smallest unit of the site currency. */
  stake: number;
  full?: boolean;
}) {
  const { t, money } = useI18n();
  const { view } = props;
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
  return (
    <div className="score-sheet cb-sheet">
      {head}
      {view ? (
        <SheetBody view={view} nameOf={props.nameOf} full={props.full} />
      ) : (
        <p className="note">{t("ss_none")}</p>
      )}
    </div>
  );
}

/** The sides and the hands of the score sheet, once a match is known. */
function SheetBody(props: { view: SeenView; nameOf: NameOf; full?: boolean }) {
  const { t, num } = useI18n();
  const counts = useCounts();
  const { view, nameOf } = props;
  const sides = sidesOf(view);
  const labels = useSideWords(view, nameOf).short;
  const won = bySide(view, view.capturedCounts);
  const surs = bySide(view, view.surs);
  const points = bySide(view, view.score);
  const rows = sheetRows(view);
  const three = sides.length > 2;
  // The hand that was stopped with "per shodam": always the last one.
  const stopped = rows.find((row) => row.stoppedBy !== null);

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
    <>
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
                <td>
                  {num(row.number)}
                  {row.stoppedBy !== null && <small>{t("cb_psTag")}</small>}
                </td>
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
      {stopped && stopped.stoppedBy !== null && (
        <p className="note cb-sheet__note">
          {view.viewer === stopped.stoppedBy
            ? t("cb_psSheetYou", stopped.number)
            : t("cb_psSheet", nameOf(stopped.stoppedBy), stopped.number)}
        </p>
      )}
      {view.mustPlayOut && view.result === null && (
        <p className="note cb-sheet__note">{t("cb_outNote")}</p>
      )}
    </>
  );
}
