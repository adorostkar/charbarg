import {
  SHELEM_GOAL,
  SHELEM_SEATS,
  type Seat as GameSeat,
  type ShelemAction,
  type ShelemEvent,
} from "@charbarg/engine";
import type { GameMessage } from "@charbarg/protocol";
import { useI18n } from "../../../i18n/I18n.tsx";
import {
  GameTimeoutSlip,
  playedCard,
  timedOutOf,
  type TimedOut,
} from "../bidding/TimedOut.tsx";
import { seatAt, weFirst, type Side } from "../common.ts";
import { useSecondsLeft, useTableFrame } from "../FramePlayer.ts";
import { LeftEnd } from "../moments/LeftEnd.tsx";
import { MatchEnd } from "../moments/MatchEnd.tsx";
import { useTableNotice, type TableNotice } from "../moments/Notice.tsx";
import { useTimedOutStep } from "../moments/Timeout.tsx";
import {
  standInGameSeat,
  tableSeatAt,
  useGameFaces,
  useSeatFaces,
  type SeatFace,
} from "../seats.ts";
import { useTeamWords } from "../teams.ts";
import type { TableScreenProps } from "../tableScreen.ts";
import { termsLine, useGameTerms } from "../../lobby/TableRow.tsx";
import { TableShell } from "../TableShell.tsx";
import { useBidText } from "./ShelemBidding.tsx";
import { ShelemCloth } from "./ShelemCloth.tsx";
import { ShelemScoreLine, ShelemScoreSheet } from "./ShelemScore.tsx";
import {
  framesFor,
  lateAction,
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
    clockOffset,
  );
  const me = frame ? viewerSeat(frame.view) : null;
  const watching = frame?.view.viewer === "spectator";
  const myDeadline =
    game?.turn.find((turn) => turn.seat === me)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(watching ? null : myDeadline, clockOffset);
  // The step in which the time of a player ran out, for a while.
  const late = useTimedOutStep(game);
  return (
    <ShelemTableView
      {...rest}
      frame={frame}
      seatMap={game?.seatMap ?? null}
      players={game?.players ?? null}
      timedOut={timedOutOf(late)}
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
    /** Who plays the game, per game seat. `null`: read it from the table. */
    players: GameMessage["players"] | null;
    /** The time of a player ran out, and the server acted for them. */
    timedOut?: TimedOut<ShelemEvent> | null;
    /** Seconds left of my turn, or `null` when the table has no timer. */
    secondsLeft: number | null;
    /** News about the people at the table, shown as a slip on the cloth. */
    notice: TableNotice | null;
  },
) {
  const { t, num } = useI18n();
  const bidText = useBidText();
  const { table, notice, end } = props;
  // The settings of the game that are not the usual ones. They are
  // settings of the table, fixed for the match.
  const gameTerms = termsLine(useGameTerms()(table));
  const faceAt = useSeatFaces(table);
  // The match ended early because a player left: its last picture stays
  // under the layer that says so. With no connection nobody can act.
  const leftEnd = end?.reason === "player_left";
  const frame =
    props.frame && (leftEnd || notice?.kind === "offline")
      ? { ...props.frame, live: false }
      : props.frame;

  const view = frame?.view ?? null;
  // A bot plays in my seat, and I watch: the cloth is drawn from the
  // seat that was mine, and the teams are still "We" and "They".
  const standIn =
    view?.viewer === "spectator"
      ? standInGameSeat(table, props.seatMap, props.me.id)
      : null;
  const from = standIn ?? 0;
  // I hold a seat in a game that is in play now.
  const playing =
    view !== null && view.viewer !== "spectator" && view.result === null;

  // The table seat at each side of the cloth. During a game the cloth is
  // drawn from my game seat, before it from my table seat.
  const tableSeatOf = (seat: GameSeat) => props.seatMap?.[seat] ?? seat;
  const seatAtSide = (side: Side) => {
    if (!view) return tableSeatAt(table, side);
    const seat = seatAt(side, viewerSeat(view, from), SHELEM_SEATS);
    return seat === null ? null : tableSeatOf(seat);
  };
  // Who plays a game seat: the player the cards belong to, whoever sits
  // in that seat of the table now.
  const playerOf = useGameFaces(
    table,
    props.seatMap && {
      seatMap: props.seatMap,
      players: props.players ?? undefined,
    },
  );
  const faceAtSide = (side: Side) => {
    if (!view) {
      const seat = tableSeatAt(table, side);
      return seat === null ? null : faceAt(seat);
    }
    const seat = seatAt(side, viewerSeat(view, from), SHELEM_SEATS);
    return seat === null ? null : playerOf(seat);
  };
  // The score sheet, the bidding and a result name the player of a seat,
  // also after they left: a bot plays for them, or the seat is empty
  // because they left.
  const sheetName = (face: SeatFace) => {
    if (face.kind === "bot") return face.standsInFor ?? face.name;
    return face.kind === "empty" ? (end?.leftBy ?? face.name) : face.name;
  };
  const playerName = (seat: GameSeat) => sheetName(playerOf(seat));
  /** The player at a side of the cloth. `null`: nobody sits there. */
  const playerAt = (side: Side) => {
    const face = faceAtSide(side);
    return !face || face.kind === "empty" ? null : sheetName(face);
  };
  const nameAt = (side: Side) => playerAt(side) ?? t("emptySeat");
  // A person with no seat in the game is on no team.
  const spectator = view
    ? view.viewer === "spectator"
    : table.you.seat === null;
  const watching = spectator && standIn === null;
  const words = useTeamWords(watching, [
    [playerAt("s"), playerAt("n")],
    [playerAt("e"), playerAt("w")],
  ]);
  // The seat of the player who left is empty now. The rule of the slip
  // names the partner of that player, who sits across.
  const sides = ["s", "e", "n", "w"] as const;
  const leftSide = sides.findIndex((side) => {
    const seat = seatAtSide(side);
    return seat !== null && faceAt(seat).kind === "empty";
  });
  const sparedName =
    leftSide === -1 ? null : nameAt(sides[(leftSide + 2) % sides.length]!);

  // The time of a player ran out: who, and what the game did for them.
  const late = props.timedOut ?? null;
  const lateDid = late && view ? lateAction(late.seat, late.events) : null;
  const lateMine = late !== null && view !== null && view.viewer === late.seat;
  const lateName = late && !lateMine ? playerName(late.seat) : null;
  const lateSlip =
    lateDid === null ? null : lateDid.kind === "pass" ? (
      <GameTimeoutSlip name={lateName} text="sh_toPass" />
    ) : lateDid.kind === "bid" ? (
      <GameTimeoutSlip
        name={lateName}
        text="sh_toBid"
        parts={[bidText(lateDid.bid)]}
      />
    ) : lateDid.kind === "discard" ? (
      <GameTimeoutSlip
        name={lateName}
        text="sh_toDown"
        parts={[num(lateDid.count)]}
      />
    ) : (
      <GameTimeoutSlip
        name={lateName}
        text="tu_played"
        parts={[playedCard(lateDid.card)]}
      />
    );

  const act = (action: ShelemAction) => {
    if (frame?.live) props.onAction(action);
  };

  const we = view ? ourTeam(view, from) : 0;
  const score = weFirst(view?.score ?? [0, 0], we);
  const line = frame
    ? scoreLineOf(frame, from)
    : { handPoints: null, bid: null, score };
  const hands = view ? sheetHands(view, frame?.handEnded, from) : [];

  return (
    <TableShell
      {...props}
      target={SHELEM_GOAL}
      seatAt={seatAtSide}
      playing={playing}
      partner={seatAtSide("n")}
      scoreLine={
        <ShelemScoreLine {...line} names={words.long} labels={words.short} />
      }
      scoreSheet={(withTeams) => (
        <ShelemScoreSheet
          stake={table.stake}
          term={gameTerms || null}
          hands={hands}
          nameOf={playerName}
          labels={words.short}
          teams={
            // A person who watches reads who is in each team here too.
            withTeams || watching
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
            faceOf={playerOf}
            nameOf={playerName}
            words={words}
            watchBrief={parts.watchBrief}
            standIn={standIn}
            secondsLeft={props.secondsLeft}
            voiceOf={(seat) => {
              // The speaker mark of the person who sits there now.
              const { tableSeat } = playerOf(seat);
              return tableSeat === null ? null : parts.voiceOf(tableSeat);
            }}
            onAction={act}
            slip={lateSlip || parts.slip}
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
                    title={words.won("match", view.result.winner === we)}
                    hands={view.history.length}
                    sides={weFirst(view.result.score, we).map(
                      (points, side) => ({
                        label: words.short[side]!,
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
