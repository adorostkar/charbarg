import { SPADES_GOAL } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { MatchPoints, type Labels, type Pair } from "../../../ui/Score.tsx";
import { HandPoints, Points } from "../bidding/Points.tsx";
import type { LineSide, SheetTeam, SpadesSheetHand } from "./spadesTable.ts";

/** "1 bag", "4 bags". */
function useBagsText(): (bags: number) => string {
  const { t } = useI18n();
  return (bags) => (bags === 1 ? t("sp_bags1") : t("sp_bagsN", bags));
}

/**
 * The slim score line above the cloth: "We" with its tricks won and
 * tricks bid ("3/7"), the score of the match, the same for "They".
 * The bags of each team show where there is room, on desktop.
 * While the seats bid there are no tricks to show.
 */
export function SpadesScoreLine(props: {
  /** "We" first. */
  sides: readonly [LineSide, LineSide];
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
  const bagsText = useBagsText();
  const names = props.names ?? [t("we"), t("they")];
  const side = (kind: "we" | "they", index: 0 | 1) => {
    const { count, bags } = props.sides[index];
    return (
      <div
        className={`score-line__team score-line__team--${kind}`}
        role={count ? "img" : undefined}
        aria-label={
          count
            ? t("sp_tricksA", names[index], count.won, count.bid)
            : undefined
        }
      >
        <b className="score-line__name">{names[index]}</b>
        {count && <HandPoints value={count.won} of={count.bid} />}
        <span className="score-line__bags">{bagsText(bags)}</span>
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
 * The score sheet of a Spades match: the title, one line with the terms,
 * both teams by name with their bags, and the list of hands as given
 * (newest first): for each team the tricks won and bid, with a Nil named,
 * and the points of the hand. A loss is red.
 *
 * With `score` it also shows the score of the match in large numbers.
 * The phone panel uses that.
 */
export function SpadesScoreSheet(props: {
  /** The stake of the match, in the smallest unit of the site currency. */
  stake: number;
  hands: readonly SpadesSheetHand[];
  /** Both teams, "We" first. `null` when no game is in play. */
  teams: {
    we: readonly [string, string];
    they: readonly [string, string];
    bags: Pair;
  } | null;
  score?: Pair;
  /**
   * The short names of the two sides. Without them: "We" and "They".
   * A person who watches reads "Team 1" and "Team 2".
   */
  labels?: Labels;
}) {
  const { t, num, money, lang } = useI18n();
  const labels = props.labels ?? [t("we"), t("they")];
  const bagsText = useBagsText();
  const { teams, hands } = props;
  const team = (
    kind: "we" | "they",
    names: readonly [string, string],
    bags: number,
  ) => (
    <div
      className={`score-sheet__team score-sheet__team--${kind === "we" ? "start" : "end"}`}
    >
      <span className="label">{labels[kind === "we" ? 0 : 1]}</span>
      <b>{t("and", names[0], names[1])}</b>
      <i>{bagsText(bags)}</i>
    </div>
  );
  const tricks = (one: SheetTeam) => (
    <td className="is-num">
      {/* English reads "9/7" left to right. Persian reads "۹ از ۷". */}
      <bdi dir={lang === "fa" ? undefined : "ltr"}>
        {num(one.won)}
        {t("outOf", one.bid)}
      </bdi>
      {one.nil && <small> + {t("nil")}</small>}
    </td>
  );
  return (
    <div className="score-sheet">
      <h2 className="heading score-sheet__title">{t("scoreTitle")}</h2>
      <p className="score-sheet__sub">
        {props.stake > 0
          ? t("scoreSub", SPADES_GOAL, money(props.stake))
          : t("scoreSub0", SPADES_GOAL)}
      </p>
      {teams && (
        <div className="score-sheet__teams">
          {team("we", teams.we, teams.bags[0])}
          {props.score ? (
            <MatchPoints points={props.score} labels={labels} />
          ) : (
            <span />
          )}
          {team("they", teams.they, teams.bags[1])}
        </div>
      )}
      {hands.length === 0 && <p className="note">{t("ss_none")}</p>}
      {hands.length > 0 && (
        <table className="score-sheet__hands">
          <thead>
            <tr>
              <th className="label" scope="col">
                {t("colHand")}
              </th>
              <th className="label is-num" scope="col">
                {t("sp_cWB")}
              </th>
              <th className="label is-num" scope="col">
                {labels[0]}
              </th>
              <th className="label is-num" scope="col">
                {t("sp_cWB")}
              </th>
              <th className="label is-num" scope="col">
                {labels[1]}
              </th>
            </tr>
          </thead>
          <tbody>
            {hands.map((hand) => (
              <tr key={hand.number}>
                <td>{num(hand.number)}</td>
                {tricks(hand.teams[0])}
                <td className="is-num">
                  <Points value={hand.teams[0].points} />
                </td>
                {tricks(hand.teams[1])}
                <td className="is-num">
                  <Points value={hand.teams[1].points} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
