import { Fragment } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button, buttonClass, LinkButton } from "../../../ui/Button.tsx";
import { Num } from "../../../ui/Num.tsx";
import type { Debt } from "../../lobby/lobby.ts";
import { GuestKept, GuestLeaveButton } from "./Guest.tsx";
import { ResultLayer } from "./Result.tsx";
import { DebtLines, Slip } from "./Slip.tsx";

/**
 * A player left a table without bots, and the match ended there. The
 * layer says who left, the score, and what it means for who owes whom.
 */
export function LeftEnd(props: {
  /** The name of the player who left, when it is known. */
  leftBy: string | null;
  /**
   * The points when it ended, mine first: two numbers for two teams, or
   * one for each player who plays alone.
   */
  points: readonly number[];
  /** The stake of the table. */
  stake: number;
  /** What the game added to who owes whom, if that is known. */
  debts: readonly Debt[] | null;
  /**
   * The partner of the player who left, to name in the rule under the
   * lines. `null` leaves the rule out.
   */
  spared: string | null;
  meId: string;
  /** A guest has only this table: no way to the lobby. */
  lobby: boolean;
  onStay: () => void;
  onSeeAccounts: () => void;
}) {
  const { t, money } = useI18n();
  const { debts } = props;
  // The score stays in one piece and in this order in both languages.
  const [before, after] = t("l_endText", "\u0000").split("\u0000");
  const listed = props.stake > 0 && debts !== null && debts.length > 0;
  return (
    <ResultLayer
      label={t("l_endLbl")}
      title={props.leftBy === null ? t("l_someone") : t("l_botT", props.leftBy)}
    >
      <p>
        {before}
        <span className="result__score">
          {props.points.map((points, index) => (
            <Fragment key={index}>
              {index > 0 && " – "}
              <Num value={points} />
            </Fragment>
          ))}
        </span>
        {after}
      </p>
      {listed && (
        <Slip>
          <span className="label">{t("e_slip", money(props.stake))}</span>
          <DebtLines debts={debts} meId={props.meId} />
          {props.spared !== null && (
            <p className="note">{t("l_rule", props.spared)}</p>
          )}
        </Slip>
      )}
      <div className="result__acts">
        {props.lobby ? (
          <Link className={buttonClass("main")} to="/">
            {t("e_lobby")}
          </Link>
        ) : (
          <GuestLeaveButton main />
        )}
        <Button onClick={props.onStay}>{t("l_stay")}</Button>
      </div>
      {listed &&
        (props.lobby ? (
          <LinkButton onClick={props.onSeeAccounts}>{t("seeAll")}</LinkButton>
        ) : (
          <GuestKept />
        ))}
    </ResultLayer>
  );
}
