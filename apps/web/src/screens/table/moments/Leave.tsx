import type { TableInfo } from "@charbarg/protocol";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";

/**
 * What leaving means at this table, at this moment:
 * - `free`: no game is in play. The seat becomes free.
 * - `bot`: a match is in play and the table allows bots. A bot sits in.
 * - `bots`: the same, and I am the last person, and a bot already plays
 *   for a person who left before me. The bots finish the match, the
 *   result counts for both of us, and then the table closes.
 * - `closes`: the same, but every other seat was a bot from the start.
 *   The table closes at once and the match counts for nobody.
 * - `end`: a match is in play and the table has no bots. The match ends.
 */
export type LeaveKind = "free" | "bot" | "bots" | "closes" | "end";

/** `playing`: I hold a seat in a game that is in play now. */
export function leaveKind(
  table: TableInfo,
  playing: boolean,
  meId: string,
): LeaveKind {
  if (!playing) return "free";
  if (!table.botsAllowed) return "end";
  const others = table.seats.filter(
    (seat) => !(seat.kind === "person" && seat.user.id === meId),
  );
  if (others.some((seat) => seat.kind === "person")) return "bot";
  // I am the last person. Does the match count for someone who left?
  return others.some((seat) => seat.kind === "bot" && seat.standsInFor)
    ? "bots"
    : "closes";
}

/**
 * The answer to "Leave the table?": what happens when I leave, and the
 * two buttons. "Lobby" keeps the seat. Only this gives it up.
 *
 * With a stake it says the rule in words. It works out no amounts: who
 * owes what in the end comes from the server.
 */
export function LeaveQuestion(props: {
  table: TableInfo;
  kind: LeaveKind;
  meId: string;
  /** I am a guest of this table. */
  guest: boolean;
  /** My partner, when a person sits there. */
  partner: string | null;
  /**
   * What leaving means now, when the game says it itself. It takes the
   * place of the words that come from `kind`.
   */
  info?: ReactNode;
  onStay: () => void;
  onLeave: () => void;
}) {
  const { t, money } = useI18n();
  const { table, kind } = props;
  const alone = !table.seats.some(
    (seat) => seat.kind === "person" && seat.user.id !== props.meId,
  );
  return (
    <div className="leave">
      {props.info}
      {!props.info && kind === "free" && (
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
      {!props.info && (kind === "bot" || kind === "bots") && (
        <>
          <h3>{t(kind === "bot" ? "lv_botT" : "lv_lastT")}</h3>
          <p>{t(kind === "bot" ? "lv_bot" : "lv_last")}</p>
          <p>
            {table.stake > 0
              ? t("lv_botStake", money(table.stake))
              : t("e_none")}
          </p>
        </>
      )}
      {!props.info && kind === "closes" && (
        <>
          <h3>{t("lv_soloT")}</h3>
          <p>{t("lv_solo")}</p>
        </>
      )}
      {!props.info && kind === "end" && (
        <>
          <h3>{t("lv_endT")}</h3>
          <p>{t("lv_end")}</p>
          {table.stake > 0 ? (
            <>
              <span className="label">{t("e_slip", money(table.stake))}</span>
              <p className="note">
                {props.partner === null
                  ? t("lv_endRule1")
                  : t("lv_endRule", props.partner)}
              </p>
            </>
          ) : (
            <p>{t("e_none")}</p>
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
