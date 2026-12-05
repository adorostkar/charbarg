import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { seatKeptWords } from "./Notice.tsx";
import { Button, buttonClass, LinkButton } from "../../../ui/Button.tsx";
import type { Debt } from "../../lobby/lobby.ts";
import { GuestKept } from "./Guest.tsx";
import { ResultLayer } from "./Result.tsx";
import { DebtLines, Slip } from "./Slip.tsx";

/** What the page knows of a match that ended while I was away. */
export interface AwayEnd {
  /** The stake of that match. */
  stake: number;
  /** What it added to who owes whom, as the server says it. */
  debts: readonly Debt[];
  /** Put the layer away. */
  onClose: () => void;
  /** Open the page of who owes whom. */
  onSeeAccounts: () => void;
}

/**
 * I was away too long at a table with no bots: the match ended there,
 * and my seat is free. The layer lies over the table before a game. It
 * says what happened and what it means for who owes whom, and offers
 * the lobby or a seat.
 */
export function AwayEndLayer(props: {
  end: AwayEnd;
  meId: string;
  /** A guest has only this table: no way to the lobby. */
  lobby: boolean;
  /** Sit down again. `null`: no seat is free for me. */
  onSit: (() => void) | null;
  /** How long a seat is kept, in seconds (`SiteInfo.seatGraceSeconds`). */
  seatGraceSeconds?: number;
}) {
  const { t, money } = useI18n();
  const { end } = props;
  const listed = end.stake > 0 && end.debts.length > 0;
  return (
    <ResultLayer label={t("l_endLbl")} title={t("ae_T")}>
      <p>{t("ae_text", seatKeptWords(t, props.seatGraceSeconds))}</p>
      {listed && (
        <Slip>
          <span className="label">{t("e_slip", money(end.stake))}</span>
          <DebtLines debts={end.debts} meId={props.meId} />
        </Slip>
      )}
      <div className="result__acts">
        {props.lobby && (
          <Link className={buttonClass("main")} to="/">
            {t("e_lobby")}
          </Link>
        )}
        {props.onSit ? (
          <Button
            onClick={() => {
              end.onClose();
              props.onSit?.();
            }}
          >
            {t("ae_sit")}
          </Button>
        ) : (
          <Button onClick={end.onClose}>{t("close")}</Button>
        )}
      </div>
      {listed &&
        (props.lobby ? (
          <LinkButton onClick={end.onSeeAccounts}>{t("seeAll")}</LinkButton>
        ) : (
          <GuestKept />
        ))}
    </ResultLayer>
  );
}
