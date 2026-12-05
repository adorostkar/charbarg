import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button, buttonClass, LinkButton } from "../../../ui/Button.tsx";
import type { Pair } from "../../../ui/Score.tsx";
import type { Debt } from "../../lobby/lobby.ts";
import { ResultLayer, ResultNumbers } from "./Result.tsx";
import { DebtLines, Slip } from "./Slip.tsx";

/**
 * How a game ended: the `gameOver` message of the table socket, with two
 * things the protocol does not carry yet.
 */
export interface GameEnd {
  reason: "finished" | "player_left" | "table_closed";
  /**
   * What this game added to who owes whom. `null` when it is not known:
   * the server does not keep these accounts yet.
   */
  debts: readonly Debt[] | null;
  /**
   * The name of the player who left, when the game ended because of that.
   * `null` when it is not known.
   */
  leftBy: string | null;
}

/**
 * The end of the match, as a layer over the cloth: who won, the match
 * points, what it means for who owes whom, and what to do next.
 */
export function MatchEnd(props: {
  /** My team won. */
  won: boolean;
  /** How many hands the match had. */
  hands: number;
  /** The match points, "We" first. */
  points: Pair;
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
    <ResultLayer
      label={t("e_lbl", props.hands)}
      title={t(props.won ? "e_won" : "e_lost")}
    >
      <ResultNumbers numbers={props.points} />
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
        {props.lobby && (
          <Link className={buttonClass()} to="/">
            {t("e_lobby")}
          </Link>
        )}
      </div>
      {props.stake > 0 && debts && (
        <LinkButton onClick={props.onSeeAccounts}>{t("seeAll")}</LinkButton>
      )}
    </ResultLayer>
  );
}
