import {
  SHELEM_GOAL,
  SHELEM_SEATS,
  type Seat as GameSeat,
  type ShelemAction,
} from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { seatAt, weFirst, type Side } from "../common.ts";
import { useSecondsLeft, useTableFrame } from "../FramePlayer.ts";
import { LeftEnd } from "../moments/LeftEnd.tsx";
import { MatchEnd } from "../moments/MatchEnd.tsx";
import { useTableNotice, type TableNotice } from "../moments/Notice.tsx";
import { tableSeatAt, useSeatFaces } from "../seats.ts";
import type { TableScreenProps } from "../tableScreen.ts";
import { TableShell } from "../TableShell.tsx";
import { ShelemCloth } from "./ShelemCloth.tsx";
import { ShelemScoreLine, ShelemScoreSheet } from "./ShelemScore.tsx";
import {
  framesFor,
  ourTeam,
  scoreLineOf,
  sheetHands,
  viewerSeat,
  type ShelemFrame,
  type ShelemGameMessage,
} from "./shelemTable.ts";

/**
 * What the Shelem table shows and what it sends out: the props of every
 * table screen, with the Shelem types for the game and its actions.
 */
export type ShelemTableProps = Omit<
  TableScreenProps,
  "game" | "connected" | "onAction"
> & {
  onAction: (action: ShelemAction) => void;
};

/**
 * The Shelem table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people and the terms, `game` for the view of my seat with its legal
 * actions. With no game (`null`), it shows the table before the game.
 * What I do goes out through the callbacks. The screen sends nothing by
 * itself.
 */
export function ShelemTableScreen(
  props: ShelemTableProps & {
    game: ShelemGameMessage | null;
    /** The connection to the server is open. */
    connected: boolean;
  },
) {
  const { game, connected, ...rest } = props;
  const { frame, clockOffset } = useTableFrame(game, framesFor);
  const notice = useTableNotice(
    rest.table,
    connected,
    frame !== null && frame.view.result === null && rest.end === null,
  );
  const me = frame ? viewerSeat(frame.view) : null;
  const watching = frame?.view.viewer === "spectator";
  const myDeadline =
    game?.turn.find((turn) => turn.seat === me)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(watching ? null : myDeadline, clockOffset);
  return (
    <ShelemTableView
      {...rest}
      frame={frame}
      seatMap={game?.seatMap ?? null}
      secondsLeft={secondsLeft}
      notice={notice}
    />
  );
}

/**
 * The Shelem table for one picture of the table. `ShelemTableScreen`
 * feeds it the pictures of a game in order. The sample pages give it a
 * fixed picture, to show one moment of the table.
 *
 * It gives the shared frame (`TableShell`) the parts of Shelem: the
 * score line, the score sheet, and the cloth with its moments.
 */
export function ShelemTableView(
  props: ShelemTableProps & {
    /** The picture of the game, or `null` when no game is in play. */
    frame: ShelemFrame | null;
    /** `seatMap[gameSeat]` is the table seat. `null`: they are the same. */
    seatMap: readonly number[] | null;
    /** Seconds left of my turn, or `null` when the table has no timer. */
    secondsLeft: number | null;
    /** News about the people at the table, shown as a slip on the cloth. */
    notice: TableNotice | null;
  },
) {
  const { t } = useI18n();
  const { table, notice, end } = props;
  const faceAt = useSeatFaces(table);
  // The match ended early because a player left: its last picture stays
  // under the layer that says so. With no connection nobody can act.
  const leftEnd = end?.reason === "player_left";
  const frame =
    props.frame && (leftEnd || notice?.kind === "offline")
      ? { ...props.frame, live: false }
      : props.frame;

  const view = frame?.view ?? null;
  // I hold a seat in a game that is in play now.
  const playing =
    view !== null && view.viewer !== "spectator" && view.result === null;

  // The table seat at each side of the cloth. During a game the cloth is
  // drawn from my game seat, before it from my table seat.
  const tableSeatOf = (seat: GameSeat) => props.seatMap?.[seat] ?? seat;
  const seatAtSide = (side: Side) => {
    if (!view) return tableSeatAt(table, side);
    const seat = seatAt(side, viewerSeat(view), SHELEM_SEATS);
    return seat === null ? null : tableSeatOf(seat);
  };
  const nameAt = (side: Side) => {
    const seat = seatAtSide(side);
    return seat === null ? "" : faceAt(seat).name;
  };
  // The score sheet names the player of a seat, also after they left: a
  // bot plays for them, or the seat is empty because they left.
  const sheetName = (seat: GameSeat) => {
    const face = faceAt(tableSeatOf(seat));
    if (face.kind === "bot") return face.standsInFor ?? face.name;
    return face.kind === "empty" ? (end?.leftBy ?? face.name) : face.name;
  };
  // The seat of the player who left is empty now. The rule of the slip
  // names the partner of that player, who sits across.
  const sides = ["s", "e", "n", "w"] as const;
  const leftSide = sides.findIndex((side) => {
    const seat = seatAtSide(side);
    return seat !== null && faceAt(seat).kind === "empty";
  });
  const sparedName =
    leftSide === -1 ? null : nameAt(sides[(leftSide + 2) % sides.length]!);

  const act = (action: ShelemAction) => {
    if (frame?.live) props.onAction(action);
  };

  const we = view ? ourTeam(view) : 0;
  const score = weFirst(view?.score ?? [0, 0], we);
  const line = frame
    ? scoreLineOf(frame)
    : { handPoints: null, bid: null, score };
  const hands = view ? sheetHands(view, frame?.handEnded) : [];

  return (
    <TableShell
      {...props}
      target={SHELEM_GOAL}
      seatAt={seatAtSide}
      playing={playing}
      partner={seatAtSide("n")}
      scoreLine={<ShelemScoreLine {...line} />}
      scoreSheet={(withTeams) => (
        <ShelemScoreSheet
          stake={table.stake}
          hands={hands}
          nameOf={sheetName}
          teams={
            withTeams
              ? {
                  we: [nameAt("s"), nameAt("n")],
                  they: [nameAt("e"), nameAt("w")],
                  score,
                }
              : undefined
          }
        />
      )}
      cloth={
        frame &&
        ((parts) => (
          <ShelemCloth
            frame={frame}
            faceOf={(seat) => parts.faceOf(tableSeatOf(seat))}
            secondsLeft={props.secondsLeft}
            voiceOf={(seat) => parts.voiceOf(tableSeatOf(seat))}
            onAction={act}
            slip={parts.slip}
            layer={
              leftEnd ? (
                <LeftEnd
                  leftBy={end.leftBy}
                  points={score}
                  stake={table.stake}
                  debts={end.debts}
                  spared={sparedName}
                  meId={props.me.id}
                  lobby={props.me.role !== "guest"}
                  onStay={props.onPlayAgain}
                  onSeeAccounts={props.onSeeAccounts}
                />
              ) : (
                // The match is over, and its last trick was shown.
                view?.result &&
                frame.live && (
                  <MatchEnd
                    title={t(view.result.winner === we ? "e_won" : "e_lost")}
                    hands={view.history.length}
                    sides={weFirst(view.result.score, we).map(
                      (points, side) => ({
                        label: t(side === 0 ? "we" : "they"),
                        points,
                      }),
                    )}
                    stake={table.stake}
                    debts={end?.debts ?? null}
                    meId={props.me.id}
                    lobby={props.me.role !== "guest"}
                    onPlayAgain={props.onPlayAgain}
                    onSeeAccounts={props.onSeeAccounts}
                  />
                )
              )
            }
          />
        ))
      }
    />
  );
}
