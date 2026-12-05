import type { ReactNode } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button, buttonClass, LinkButton } from "../../../ui/Button.tsx";
import type { Debt } from "../../lobby/lobby.ts";
import { GuestKept, GuestLeaveButton } from "./Guest.tsx";
import { ResultLayer, ResultNumbers, type ResultSide } from "./Result.tsx";
import { DebtLines, Slip } from "./Slip.tsx";

/**
 * The end of the match, as a layer over the cloth: who won, the match
 * points, what it means for who owes whom, and what to do next.
 */
export function MatchEnd(props: {
  /** Who won, in words: "Your team won the match". */
  title: string;
  /** How many hands the match had. */
  hands: number;
  /** The points of each side: two teams, or each player who plays alone. */
  sides: readonly ResultSide[];
  /**
   * One line of the game about how the match ended, under the points:
   * for example that a rule of the game stopped it early.
   */
  note?: ReactNode;
  /** The stake of the table, in the smallest unit of the site currency. */
  stake: number;
  /** What the match added to who owes whom, if that is known. */
  debts: readonly Debt[] | null;
  meId: string;
  /** A guest has only this table: no way to the lobby. */
  lobby: boolean;
  onPlayAgain: () => void;
  onSeeAccounts: () => void;
}) {
  const { t, money } = useI18n();
  // The lines show only when the server sent some.
  const debts = props.debts && props.debts.length > 0 ? props.debts : null;
  return (
    <ResultLayer label={t("e_lbl", props.hands)} title={props.title}>
      <ResultNumbers sides={props.sides} />
      {props.note && <p className="result__small">{props.note}</p>}
      {props.stake === 0 ? (
        <Slip>{t("e_none")}</Slip>
      ) : (
        debts && (
          <Slip>
            <span className="label">{t("e_slip", money(props.stake))}</span>
            <DebtLines debts={debts} meId={props.meId} />
            <p className="note">{t("e_added")}</p>
          </Slip>
        )
      )}
      <div className="result__acts">
        <Button kind="main" onClick={props.onPlayAgain}>
          {t("e_again")}
        </Button>
        {props.lobby ? (
          <Link className={buttonClass()} to="/">
            {t("e_lobby")}
          </Link>
        ) : (
          <GuestLeaveButton />
        )}
      </div>
      {props.stake > 0 &&
        debts &&
        (props.lobby ? (
          <LinkButton onClick={props.onSeeAccounts}>{t("seeAll")}</LinkButton>
        ) : (
          <GuestKept />
        ))}
    </ResultLayer>
  );
}
