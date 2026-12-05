import { HOKM_POINTS_TO_WIN } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { freeSeats } from "../../lobby/lobby.ts";
import { MySeat, Seat } from "../Seat.tsx";
import type { SeatFace } from "../seats.ts";
import { TableCloth } from "../TableCloth.tsx";

/** The seat the cloth is drawn from, before a game: mine, or seat 0. */
export function viewerTableSeat(table: TableInfo): number {
  return table.you.seat ?? 0;
}

/** The table seat at a side of the cloth, seen from `viewer`. */
function tableSeatAt(
  side: "s" | "e" | "n" | "w",
  viewer: number,
  seats: number,
): number {
  return (viewer + ["s", "e", "n", "w"].indexOf(side)) % seats;
}

/**
 * Before the game: who sits at the table, how many players are missing,
 * the terms of the table, and the buttons to invite, to fill the seats
 * with bots and to start.
 *
 * The start button is dimmed until the server says I may start.
 */
export function BeforeGameCloth(props: {
  table: TableInfo;
  /** Who is in a table seat. */
  faceOf: (tableSeat: number) => SeatFace;
  /** The speaker mark of the player at a table seat, if the table has voice. */
  voiceOf?: (tableSeat: number) => ReactNode;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  onInvite: () => void;
  /** Put bots in the empty seats. `null`: this cannot be done here. */
  onFillBots: (() => void) | null;
  onStart: () => void;
  /** Take a seat. `null`: I sit already, or I may not. */
  onSit: (() => void) | null;
}) {
  const { t, money, dir } = useI18n();
  const { table } = props;
  const { you } = table;
  const viewer = viewerTableSeat(table);
  const seated = you.seat !== null;
  const free = freeSeats(table);
  // The host starts the game. The server says when anyone else may.
  const starts = you.isHost || you.canStart;

  const seat = (side: "n" | "e" | "w") => {
    const tableSeat = tableSeatAt(side, viewer, table.seats.length);
    return (
      <Seat
        side={side}
        face={props.faceOf(tableSeat)}
        cards={0}
        turn={false}
        hakem={false}
        partner={seated && side === "n"}
        voice={props.voiceOf?.(tableSeat)}
        onInvite={you.canInvite ? props.onInvite : undefined}
      />
    );
  };

  const title =
    free === 0 ? t("w_full") : free === 1 ? t("w_title1") : t("w_title", free);
  const terms =
    table.stake > 0
      ? t("w_terms", HOKM_POINTS_TO_WIN, money(table.stake))
      : t("scoreSub0", HOKM_POINTS_TO_WIN);
  const timer =
    table.turnSeconds === null
      ? t("nt_timerOff")
      : t("nt_timerOn", table.turnSeconds);
  const hint =
    free === 1
      ? t("w_free1")
      : free > 1
        ? t("w_free", free)
        : you.canStart
          ? t("w_ready")
          : t("w_waitHost");

  return (
    <TableCloth
      trump={null}
      top={seat("n")}
      west={seat("w")}
      east={seat("e")}
      middle={
        <div className="table-stage" dir={dir}>
          <b>{title}</b>
          <span>{terms}</span>
          <span>{`${t(table.botsAllowed ? "botsOk" : "botsNo")} · ${timer}`}</span>
        </div>
      }
      slip={props.slip}
      mine={
        <MySeat
          face={props.faceOf(viewer)}
          tags={[seated && t("you"), you.isHost && t("hostTag")].filter(
            (tag) => tag !== false,
          )}
          hakem={false}
          turn={false}
          countdown={null}
          now={t("w_now")}
          hint={hint}
        />
      }
      bottom={
        <div className="table-brief" dir={dir}>
          <div className="table-brief__acts">
            {props.onSit && (
              <Button kind="main" onClick={props.onSit}>
                {t("sit")}
              </Button>
            )}
            {free > 0 && you.canInvite && (
              <Button onClick={props.onInvite}>{t("w_invite")}</Button>
            )}
            {free > 0 && table.botsAllowed && starts && props.onFillBots && (
              <Button onClick={props.onFillBots}>{t("w_bots")}</Button>
            )}
            {starts && (
              <Button kind="main" busy={!you.canStart} onClick={props.onStart}>
                {t("w_start")}
              </Button>
            )}
          </div>
          {free > 0 && <p>{t("w_need")}</p>}
        </div>
      }
    />
  );
}
