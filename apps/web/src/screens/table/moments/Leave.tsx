import type { TableInfo } from "@charbarg/protocol";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import type { Debt } from "../../lobby/lobby.ts";
import { DebtLines } from "./Slip.tsx";

/**
 * What leaving means at this table, at this moment:
 * - `free`: no game is in play. The seat becomes free.
 * - `bot`: a match is in play and the table allows bots. A bot sits in.
 * - `end`: a match is in play and the table has no bots. The match ends.
 */
export type LeaveKind = "free" | "bot" | "end";

/** `playing`: I hold a seat in a game that is in play now. */
export function leaveKind(table: TableInfo, playing: boolean): LeaveKind {
  if (!playing) return "free";
  return table.botsAllowed ? "bot" : "end";
}

/**
 * The answer to "Leave the table?": what happens when I leave, and the
 * two buttons. "Lobby" keeps the seat. Only this gives it up.
 *
 * `accounts` says that the site keeps who owes whom. Without it, the
 * answer says nothing about what a player owes.
 */
export function LeaveQuestion(props: {
  table: TableInfo;
  kind: LeaveKind;
  meId: string;
  /** I am a guest of this table. */
  guest: boolean;
  /** The site keeps who owes whom. */
  accounts: boolean;
  /** My partner, when a person sits there. */
  partner: string | null;
  /** The people of the other team. */
  opponents: readonly { id: string; name: string }[];
  onStay: () => void;
  onLeave: () => void;
}) {
  const { t, money } = useI18n();
  const { table, kind, meId } = props;
  const me = { id: meId, name: "" };
  const alone = !table.seats.some(
    (seat) => seat.kind === "person" && seat.user.id !== meId,
  );
  const staked = props.accounts && table.stake > 0;
  // A player who leaves owes the stake to each player of the other team.
  const owed: Debt[] = props.opponents.map((to) => ({
    from: me,
    to,
    amount: table.stake,
  }));
  return (
    <div className="leave">
      {kind === "free" && (
        <>
          <h3>{t("lv_freeT")}</h3>
          <p>{t("lv_pre")}</p>
          {alone ? (
            <p>{t("lv_preLast")}</p>
          ) : (
            table.you.isHost && <p>{t("lv_preHost")}</p>
          )}
        </>
      )}
      {kind === "bot" && (
        <>
          <h3>{t("lv_botT")}</h3>
          <p>{t("lv_bot")}</p>
          {props.accounts && (
            <p>
              {table.stake > 0
                ? t("lv_botStake", money(table.stake))
                : t("e_none")}
            </p>
          )}
        </>
      )}
      {kind === "end" && (
        <>
          <h3>{t("lv_endT")}</h3>
          <p>{t("lv_end")}</p>
          {staked ? (
            <>
              <span className="label">{t("e_slip", money(table.stake))}</span>
              <div className="leave__debts">
                <DebtLines debts={owed} meId={meId} />
              </div>
              <p className="note">
                {props.partner === null
                  ? t("lv_endRule1")
                  : t("lv_endRule", props.partner)}
              </p>
            </>
          ) : (
            props.accounts && <p>{t("e_none")}</p>
          )}
        </>
      )}
      {props.guest && <p className="note">{t("lv_guest", table.host.name)}</p>}
      <div className="form-actions">
        <Button onClick={props.onStay}>{t("lv_stay")}</Button>
        <Button kind="dark" onClick={props.onLeave}>
          {t("tb_leave")}
        </Button>
      </div>
    </div>
  );
}
