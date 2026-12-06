import type { TableInfo } from "@charbarg/protocol";
import { useTimerTerms } from "../tableTimes.tsx";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { freeSeats } from "../../lobby/lobby.ts";
import { termsLine, useGameTerms } from "../../lobby/TableRow.tsx";
import { isHandsTable, seatAt } from "../common.ts";
import { useSidesLine } from "./ArrangeSeats.tsx";
import { MySeat, Seat } from "../Seat.tsx";
import { viewerTableSeat, type SeatFace } from "../seats.ts";
import { TableCloth } from "../TableCloth.tsx";

/**
 * Before the game: who sits at the table, how many players are missing,
 * the terms of the table, and the buttons to invite, to fill the seats
 * with bots and to start.
 *
 * The start button is dimmed until the server says I may start.
 */
export function BeforeGameCloth(props: {
  table: TableInfo;
  /** The points that win the match, for the line with the terms. */
  target?: number;
  /** Who is in a table seat. */
  faceOf: (tableSeat: number) => SeatFace;
  /** The speaker mark of the player at a table seat, if the table has voice. */
  voiceOf?: (tableSeat: number) => ReactNode;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  /** What a person who watches gets in the place of the buttons. */
  watchBrief?: ReactNode;
  onInvite: () => void;
  /** Put bots in the empty seats. `null`: this cannot be done here. */
  onFillBots: (() => void) | null;
  onStart: () => void;
  /** Take a seat. `null`: I sit already, or I may not. */
  onSit: (() => void) | null;
  /**
   * Open the sheet that arranges the seats. Only the host has it, and
   * only while no match is in play.
   */
  onArrange?: (() => void) | null;
}) {
  const { t, money, dir } = useI18n();
  const { table } = props;
  const { you } = table;
  const viewer = viewerTableSeat(table);
  const seated = you.seat !== null;
  const free = freeSeats(table);
  // The host starts the game. The server says when anyone else may.
  const starts = you.isHost || you.canStart;

  const seats = table.seats.length;
  // At a table of a match the bots come when the match starts: they
  // take the seats that are free then.
  const botsLater = table.botsAllowed && !isHandsTable(table);
  const sidesLine = useSidesLine()(table, props.faceOf);
  const seat = (side: "n" | "e" | "w") => {
    const tableSeat = seatAt(side, viewer, seats);
    // A table with two or three seats has no seat at some sides.
    if (tableSeat === null) return null;
    // Only at a table of four the player across is my partner.
    const partner = seated && seats === 4 && side === "n";
    const info = table.seats[tableSeat];
    const hosts = info?.kind === "person" && info.user.id === table.host.id;
    // A seat that stays free gets a bot when the match starts.
    const orBot = info?.kind === "empty" && botsLater;
    return (
      <Seat
        side={side}
        face={props.faceOf(tableSeat)}
        cards={0}
        turn={false}
        hakem={false}
        partner={partner}
        note={
          hosts
            ? `${partner ? "· " : ""}${t("hostTag")}`
            : orBot
              ? t("sd_orBot")
              : undefined
        }
        voice={props.voiceOf?.(tableSeat)}
        onInvite={you.canInvite ? props.onInvite : undefined}
        onSit={props.onSit ?? undefined}
      />
    );
  };

  const title =
    free === 0 ? t("w_full") : free === 1 ? t("w_title1") : t("w_title", free);
  // A game with no points to win, such as 21, has no line with the terms.
  const terms =
    props.target === undefined
      ? null
      : table.stake > 0
        ? t("w_terms", props.target, money(table.stake))
        : t("scoreSub0", props.target);
  const timer = useTimerTerms()(table);
  // The settings of the game, said only when they are not the usual
  // ones: the rules of a Shelem table, and less shuffle.
  const gameTerms = useGameTerms()(table);
  const hint = !seated
    ? ""
    : free === 1
      ? t("w_free1")
      : free > 1
        ? t("w_free", free)
        : you.canStart
          ? t("w_ready")
          : t("w_waitHostN", table.host.name);

  const need = t("w_need", t(`g_${table.game}`), seats);
  const buttons = [
    props.onSit && (
      <Button key="sit" kind="main" onClick={props.onSit}>
        {t("sit")}
      </Button>
    ),
    free > 0 && you.canInvite && (
      <Button key="invite" onClick={props.onInvite}>
        {t("w_invite")}
      </Button>
    ),
    free > 0 && table.botsAllowed && starts && props.onFillBots && (
      <Button key="bots" onClick={props.onFillBots}>
        {t("w_bots")}
      </Button>
    ),
  ].filter(Boolean);

  return (
    <TableCloth
      game={table.game}
      top={seat("n")}
      west={seat("w")}
      east={seat("e")}
      middle={
        <div className="table-stage" dir={dir}>
          <b>{title}</b>
          {terms && <span>{terms}</span>}
          <span>{`${t(table.botsAllowed ? "botsOk" : "botsNo")} · ${timer}`}</span>
          {gameTerms.length > 0 && <span>{termsLine(gameTerms)}</span>}
          {/* Who plays with whom: the people across from each other. */}
          {sidesLine && <span className="table-stage__sides">{sidesLine}</span>}
          {props.onArrange && (
            <button
              type="button"
              className="cut barbtn table-stage__arrange"
              onClick={props.onArrange}
            >
              {t("sd_btn")}
            </button>
          )}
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
          onSit={props.onSit ?? undefined}
        />
      }
      bottom={
        !seated && props.watchBrief ? (
          props.watchBrief
        ) : (
          <div className="table-brief" dir={dir}>
            {(buttons.length > 0 || starts) && (
              <div className="table-brief__acts">
                {buttons}
                {starts && (
                  <Button
                    kind="main"
                    busy={!you.canStart}
                    onClick={props.onStart}
                  >
                    {t("w_start")}
                  </Button>
                )}
              </div>
            )}
            {starts
              ? free > 0 && <p>{need}</p>
              : seated && (
                  // The host starts the game, not me.
                  <p>
                    {t("w_hostStarts", table.host.name) +
                      (free > 0
                        ? ` ${table.botsAllowed ? t("w_botsFill") : need}`
                        : "")}
                  </p>
                )}
          </div>
        )
      }
    />
  );
}
