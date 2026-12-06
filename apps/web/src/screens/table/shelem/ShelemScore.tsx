import { SHELEM_GOAL, type Seat } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { isRedSuit, SuitIcon } from "../../../ui/Icon.tsx";
import { MatchPoints, type Labels, type Pair } from "../../../ui/Score.tsx";
import { HandPoints, Points } from "../bidding/Points.tsx";
import { useBidText } from "./ShelemBidding.tsx";
import type { ShelemSheetHand } from "./shelemTable.ts";

/**
 * The slim score line above the cloth: "We" with its points in this
 * hand, the score of the match, the points of "They" with "They".
 * The team of the declarer shows its points beside its bid: "60/120".
 * Before the first card of a hand there are no hand points.
 */
export function ShelemScoreLine(props: {
  /** The points each team has in this hand, or `null` before play. */
  handPoints: Pair | null;
  /** The bid in points, and the team that made it. `null` if there is none. */
  bid: { ours: boolean; points: number } | null;
  /** The score of the match. */
  score: Pair;
  /**
   * The names of the two sides. Without them: "We" and "They". A person
   * who watches reads the names of the players.
   */
  names?: Labels;
  /** The short names, for screen readers. Without them: `names`. */
  labels?: Labels;
}) {
  const { t } = useI18n();
  const { handPoints, bid } = props;
  const names = props.names ?? [t("we"), t("they")];
  const side = (kind: "we" | "they", index: 0 | 1) => {
    const points = handPoints?.[index];
    const bidder = bid !== null && bid.ours === (kind === "we");
    return (
      <div
        className={`score-line__team score-line__team--${kind}`}
        role={points === undefined ? undefined : "img"}
        aria-label={
          points === undefined
            ? undefined
            : t("sh_handPts", names[index], points)
        }
      >
        <b className="score-line__name">{names[index]}</b>
        {points !== undefined && (
          <HandPoints value={points} of={bidder ? bid.points : undefined} />
        )}
      </div>
    );
  };
  return (
    <div className="panel score-line">
      {side("we", 0)}
      <div className="score-line__points">
        <MatchPoints points={props.score} labels={props.labels ?? names} />
      </div>
      {side("they", 1)}
    </div>
  );
}

/**
 * The score sheet of a Shelem match: the title, one line with the terms,
 * and the list of hands as given (newest first): who declared, the bid
 * with the trump, and what each team scored. A loss is red.
 *
 * With `teams` it also shows both teams by name and the score of the
 * match in large numbers. The phone panel uses that.
 */
export function ShelemScoreSheet(props: {
  /** The stake of the match, in the smallest unit of the site currency. */
  stake: number;
  /**
   * More terms of the match, after the stake: the settings of the game
   * that are not the usual ones, such as less shuffle.
   */
  term?: string | null;
  hands: readonly ShelemSheetHand[];
  /** The name to show for a game seat. */
  nameOf: (seat: Seat) => string;
  /**
   * The short names of the two sides. Without them: "We" and "They".
   * A person who watches reads "Team 1" and "Team 2".
   */
  labels?: Labels;
  teams?: {
    we: readonly [string, string];
    they: readonly [string, string];
    score: Pair;
  };
}) {
  const { t, num, money } = useI18n();
  const bidText = useBidText();
  const { teams, hands } = props;
  const labels = props.labels ?? [t("we"), t("they")];
  const team = (kind: "we" | "they", names: readonly [string, string]) => (
    <div
      className={`score-sheet__team score-sheet__team--${kind === "we" ? "start" : "end"}`}
    >
      <span className="label">{labels[kind === "we" ? 0 : 1]}</span>
      <b>{t("and", names[0], names[1])}</b>
    </div>
  );
  return (
    <div className="score-sheet">
      <h2 className="heading score-sheet__title">{t("scoreTitle")}</h2>
      <p className="score-sheet__sub">
        {props.stake > 0
          ? t("scoreSub", SHELEM_GOAL, money(props.stake))
          : t("scoreSub0", SHELEM_GOAL)}
        {props.term && ` · ${props.term}`}
      </p>
      {hands.length === 0 && <p className="note">{t("ss_none")}</p>}
      {hands.length > 0 && teams && (
        <div className="score-sheet__teams">
          {team("we", teams.we)}
          <MatchPoints points={teams.score} labels={labels} />
          {team("they", teams.they)}
        </div>
      )}
      {hands.length > 0 && (
        <table className="score-sheet__hands">
          <thead>
            <tr>
              <th className="label" scope="col">
                {t("colHand")}
              </th>
              <th className="label" scope="col">
                {t("sh_decl")}
              </th>
              <th className="label" scope="col">
                {t("sh_bidCol")}
              </th>
              <th className="label is-num" scope="col">
                {labels[0]}
              </th>
              <th className="label is-num" scope="col">
                {labels[1]}
              </th>
            </tr>
          </thead>
          <tbody>
            {hands.map((hand) => (
              <tr
                key={hand.number}
                className={cx(hand.points === null && "is-current")}
              >
                <td>{num(hand.number)}</td>
                <td>{props.nameOf(hand.declarer)}</td>
                <td>
                  {bidText(hand.bid)}
                  {hand.trump && (
                    <>
                      {" "}
                      <span
                        className={cx(
                          "score-sheet__suit",
                          isRedSuit(hand.trump) && "score-sheet__suit--red",
                        )}
                        role="img"
                        aria-label={t(`s_${hand.trump}`)}
                      >
                        <SuitIcon suit={hand.trump} />
                      </span>
                    </>
                  )}
                </td>
                <td className="is-num">
                  {hand.points && <Points value={hand.points[0]} />}
                </td>
                <td className="is-num">
                  {hand.points && <Points value={hand.points[1]} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
