import { Fragment, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Num } from "../../../ui/Num.tsx";

/**
 * A layer over the cloth with a result: of a hand, of the match, or of a
 * match that ended early. It has a small label, a title, and then what
 * the result needs.
 */
export function ResultLayer(props: {
  /** The small label above the title. A layer may have none. */
  label?: string;
  title: string;
  children: ReactNode;
}) {
  const { dir } = useI18n();
  return (
    <div className="result" dir={dir} role="status">
      <div className="result__box">
        {props.label && <span className="label">{props.label}</span>}
        <h2>{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}

/** One side of a result: a team or a player, with its number. */
export interface ResultSide {
  /** The name above the number: "We", "They", or a player. */
  label: string;
  /** The tricks of a hand, or the points of the match. */
  points: number;
}

/**
 * The large numbers of a result, one for each side, with the name of the
 * side above. Two sides for teams, or one for each player who plays alone.
 */
export function ResultNumbers(props: { sides: readonly ResultSide[] }) {
  const { t, num } = useI18n();
  return (
    <div
      className="result__numbers"
      role="img"
      aria-label={props.sides
        .map((side) => `${side.label} ${num(side.points)}`)
        .join(t("sep"))}
    >
      {props.sides.map((side, index) => (
        <Fragment key={index}>
          {index > 0 && <em>–</em>}
          <span>
            <i>{side.label}</i>
            <b>
              <Num value={side.points} />
            </b>
          </span>
        </Fragment>
      ))}
    </div>
  );
}
