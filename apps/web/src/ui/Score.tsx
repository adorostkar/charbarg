import { HOKM_TRICKS_TO_WIN, type Suit } from "@charbarg/engine";
import { useState } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";
import { isRedSuit, SuitIcon } from "./Icon.tsx";
import { Num } from "./Num.tsx";

/** A pair of numbers: first "We", then "They". */
export type Pair = readonly [we: number, they: number];
/** The names of the two sides, in the same order. */
export type Labels = readonly [string, string];

/**
 * The tricks of one side in the hand in play: a row of small diamonds,
 * one for each trick that wins the hand, in the look of the seat marks
 * of the lobby. One fills for each trick won, from the team name
 * outward. A full row means the hand is won.
 *
 * The diamond of a trick that was just won comes in with a small move.
 */
export function TrickPips(props: { count: number; of?: number }) {
  const of = props.of ?? HOKM_TRICKS_TO_WIN;
  const count = Math.max(0, Math.min(props.count, of));
  // What this row showed last, to know the trick that was just won.
  const [last, setLast] = useState({ count, fresh: false });
  if (last.count !== count) {
    setLast({ count, fresh: count === last.count + 1 });
  }
  const fresh = last.count === count && last.fresh;
  return (
    <span className="trick-pips" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i
          key={i}
          className={cx(
            "trick-pip",
            i < count && "is-on",
            fresh && i === count - 1 && "is-new",
          )}
        />
      ))}
    </span>
  );
}

/** The tricks of a side in words: "We: 3 of 7 tricks". */
function useTricksLabel(): (team: string, tricks: number) => string {
  const { t } = useI18n();
  return (team, tricks) => t("tricksOf", team, tricks, HOKM_TRICKS_TO_WIN);
}

/**
 * The match points: only the two numbers, such as "4 – 5". A number
 * below zero is red, but not on the layer with a result.
 * The word "Points" is not shown. Screen readers get it from the label.
 */
export function MatchPoints(props: {
  points: Pair;
  /** The names of the two sides. Without them: "We" and "They". */
  labels?: Labels;
}) {
  const { t, num } = useI18n();
  const [we, they] = props.points;
  const [first, second] = props.labels ?? [t("we"), t("they")];
  const label = `${t("points")}: ${first} ${num(we)}${t("sep")}${second} ${num(they)}`;
  return (
    <span className="match-points" role="img" aria-label={label}>
      <b className={we < 0 ? "is-neg" : undefined}>
        <Num value={we} />
      </b>
      <i>–</i>
      <b className={they < 0 ? "is-neg" : undefined}>
        <Num value={they} />
      </b>
    </span>
  );
}

/**
 * The slim score line above the cloth: "We" with its tricks, the match
 * points, the tricks of "They" with "They".
 * In Persian "We" is on the right, and the diamonds mirror with it.
 */
export function ScoreLine(props: {
  tricks: Pair;
  points: Pair;
  /**
   * The names of the two sides. Without them: "We" and "They". A person
   * who watches reads the names of the players.
   */
  names?: Labels;
  /** The short names, for screen readers. Without them: `names`. */
  labels?: Labels;
}) {
  const { t } = useI18n();
  const tricksLabel = useTricksLabel();
  const names = props.names ?? [t("we"), t("they")];
  // The names of the players, not the short words: they need more room.
  const people =
    props.labels !== undefined &&
    names.some((name, i) => name !== props.labels![i]);
  const side = (kind: "we" | "they", name: string, tricks: number) => (
    <div
      className={`score-line__team score-line__team--${kind}`}
      role="img"
      aria-label={tricksLabel(name, tricks)}
    >
      <b className="score-line__name">{name}</b>
      <TrickPips count={tricks} />
    </div>
  );
  return (
    <div className={cx("panel score-line", people && "score-line--names")}>
      {side("we", names[0], props.tricks[0])}
      <div className="score-line__points">
        <MatchPoints points={props.points} labels={props.labels ?? names} />
      </div>
      {side("they", names[1], props.tricks[1])}
    </div>
  );
}

/** One hand of the match, for the score sheet. */
export interface SheetHand {
  number: number;
  /** The name of the Hakem of this hand. */
  hakem: string;
  /** `null` while the Hakem has not chosen yet. */
  trump: Suit | null;
  tricks: Pair;
  /** The hand in play now. It is the marked row and has no winner yet. */
  current?: boolean;
}

/**
 * The score sheet: the title, one line with the terms of the match, and
 * the list of hands as given (newest first). The winner's number is bold.
 *
 * With `teams` it also shows both teams by name, with their tricks and the
 * match points in large numbers. The phone panel uses that.
 *
 * Before the first hand it only says that no hand has been played.
 */
export function ScoreSheet(props: {
  /** The match points to win the match. */
  target: number;
  /** The stake of the match, in the smallest unit of the site currency. */
  stake: number;
  /**
   * More terms of the match, after the stake: the settings of the game
   * that are not the usual ones, such as less shuffle.
   */
  term?: string | null;
  hands: readonly SheetHand[];
  teams?: {
    we: readonly [string, string];
    they: readonly [string, string];
    tricks: Pair;
    points: Pair;
  };
  /**
   * The short names of the two sides. Without them: "We" and "They".
   * A person who watches reads "Team 1" and "Team 2".
   */
  labels?: Labels;
}) {
  const { t, num, money } = useI18n();
  const tricksLabel = useTricksLabel();
  const { teams } = props;
  const labels = props.labels ?? [t("we"), t("they")];

  const team = (
    kind: "we" | "they",
    names: readonly [string, string],
    tricks: number,
  ) => {
    const pair = t("and", names[0], names[1]);
    const label = labels[kind === "we" ? 0 : 1];
    return (
      <div
        className={`score-sheet__team score-sheet__team--${kind === "we" ? "start" : "end"}`}
        role="img"
        aria-label={`${pair}${t("sep")}${tricksLabel(label, tricks)}`}
      >
        <span className="label">{label}</span>
        <b>{pair}</b>
        <span className="score-sheet__tricks">
          <TrickPips count={tricks} />
        </span>
      </div>
    );
  };

  return (
    <div className="score-sheet">
      <h2 className="heading score-sheet__title">{t("scoreTitle")}</h2>
      <p className="score-sheet__sub">
        {props.stake > 0
          ? t("scoreSub", props.target, money(props.stake))
          : t("scoreSub0", props.target)}
        {props.term && ` · ${props.term}`}
      </p>
      {props.hands.length === 0 && <p className="note">{t("ss_none")}</p>}
      {props.hands.length > 0 && teams && (
        <div className="score-sheet__teams">
          {team("we", teams.we, teams.tricks[0])}
          <MatchPoints points={teams.points} labels={labels} />
          {team("they", teams.they, teams.tricks[1])}
        </div>
      )}
      {props.hands.length > 0 && (
        <table className="score-sheet__hands">
          <thead>
            <tr>
              <th className="label" scope="col">
                {t("colHand")}
              </th>
              <th className="label" scope="col">
                {t("hakem")}
              </th>
              <th className="label" scope="col">
                {t("trump")}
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
            {props.hands.map((hand) => {
              const [we, they] = hand.tricks;
              const winner = hand.current ? null : we > they ? "we" : "they";
              return (
                <tr
                  key={hand.number}
                  className={cx(hand.current && "is-current")}
                >
                  <td>{num(hand.number)}</td>
                  <td>{hand.hakem}</td>
                  <td>
                    {hand.trump && (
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
                    )}
                  </td>
                  <td className={cx("is-num", winner === "we" && "is-win")}>
                    {num(we)}
                  </td>
                  <td className={cx("is-num", winner === "they" && "is-win")}>
                    {num(they)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
