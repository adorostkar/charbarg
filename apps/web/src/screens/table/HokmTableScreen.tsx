import {
  HOKM_POINTS_TO_WIN,
  type HokmAction,
  type HokmEvent,
  type HokmView,
  type Seat as GameSeat,
} from "@charbarg/engine";
import { Filled } from "../../i18n/Filled.tsx";
import { useI18n } from "../../i18n/I18n.tsx";
import { CardName } from "../../ui/PlayingCard.tsx";
import { ScoreLine, ScoreSheet } from "../../ui/Score.tsx";
import { weFirst, type Side } from "./common.ts";
import { useSecondsLeft, useTableFrame } from "./FramePlayer.ts";
import { HokmCloth } from "./HokmCloth.tsx";
import {
  framesFor,
  hokmSeat,
  ourTeam,
  sheetHands,
  viewerSeat,
  type HokmGameMessage,
  type TableFrame,
} from "./hokmTable.ts";
import { LeftEnd } from "./moments/LeftEnd.tsx";
import { MatchEnd } from "./moments/MatchEnd.tsx";
import { useTableNotice, type TableNotice } from "./moments/Notice.tsx";
import { TimeoutSlip, useTimedOutStep } from "./moments/Timeout.tsx";
import {
  standInGameSeat,
  tableSeatAt,
  useGameFaces,
  useSeatFaces,
  type SeatFace,
} from "./seats.ts";
import type { TableScreenProps } from "./tableScreen.ts";
import { termsLine, useGameTerms } from "../lobby/TableRow.tsx";
import { TableShell } from "./TableShell.tsx";
import { useTeamWords } from "./teams.ts";

/** The pictures of a step of a Hokm game, from the step before it. */
const hokmFrames = (before: HokmGameMessage | null, message: HokmGameMessage) =>
  framesFor(before?.view ?? null, message);

/**
 * What the Hokm table shows and what it sends out: the props of every
 * table screen, with the Hokm types for the game and its actions.
 */
export type HokmTableProps = Omit<
  TableScreenProps,
  "game" | "connected" | "onAction"
> & {
  onAction: (action: HokmAction) => void;
};

/**
 * The Hokm table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people and the terms, `game` for the view of my seat with its legal
 * actions. With no game (`null`), it shows the table before the game.
 * What I do goes out through the callbacks. The screen sends nothing by
 * itself.
 */
export function HokmTableScreen(
  props: HokmTableProps & {
    game: HokmGameMessage | null;
    /** The connection to the server is open. */
    connected: boolean;
  },
) {
  const { game, connected, ...rest } = props;
  const { frame, clockOffset } = useTableFrame(game, hokmFrames);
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
  const late = useTimedOutStep(game);
  const lateSeat = late?.timedOut[0];
  return (
    <HokmTableView
      {...rest}
      frame={frame}
      seatMap={game?.seatMap ?? null}
      players={game?.players}
      timedOut={
        late && lateSeat !== undefined
          ? { seat: lateSeat, events: late.events }
          : null
      }
      secondsLeft={secondsLeft}
      notice={notice}
    />
  );
}

/**
 * The Hokm table for one picture of the table. `HokmTableScreen` feeds
 * it the pictures of a game in order. The sample pages give it a fixed
 * picture, to show one moment of the table.
 *
 * It gives the shared frame (`TableShell`) the parts of Hokm: the score
 * line, the score sheet, and the cloth with its moments.
 */
export function HokmTableView(
  props: HokmTableProps & {
    /** The picture of the game, or `null` when no game is in play. */
    frame: TableFrame | null;
    /** `seatMap[gameSeat]` is the table seat. `null`: they are the same. */
    seatMap: readonly number[] | null;
    /** Who started the game in each game seat, and who left since. */
    players?: HokmGameMessage["players"];
    /**
     * The time of a player ran out a moment ago: the game seat, and
     * what the server did for it.
     */
    timedOut?: { seat: GameSeat; events: readonly HokmEvent[] } | null;
    /** Seconds left of my turn, or `null` when the table has no timer. */
    secondsLeft: number | null;
    /** News about the people at the table, shown as a slip on the cloth. */
    notice: TableNotice | null;
  },
) {
  const { t } = useI18n();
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
  const from = (view: HokmView) => viewerSeat(view, standIn ?? 0);
  // I hold a seat in a game that is in play now.
  const playing =
    view !== null && view.viewer !== "spectator" && view.result === null;

  // The table seat at each side of the cloth. During a game the cloth is
  // drawn from my game seat, before it from my table seat.
  const tableSeatOf = (seat: GameSeat) => props.seatMap?.[seat] ?? seat;
  const seatAtSide = (side: Side) =>
    view ? tableSeatOf(hokmSeat(side, from(view))) : tableSeatAt(table, side);
  // Who plays a game seat: the player the cards belong to, whoever sits
  // in that seat of the table now.
  const playerOf = useGameFaces(
    table,
    props.seatMap && { seatMap: props.seatMap, players: props.players },
  );
  const faceAtSide = (side: Side) => {
    if (view) return playerOf(hokmSeat(side, from(view)));
    const seat = tableSeatAt(table, side);
    return seat === null ? null : faceAt(seat);
  };
  const nameAt = (side: Side) => faceAtSide(side)?.name ?? "";
  // The score sheet names the player of a seat, also after they left: a
  // bot plays for them, or the seat is empty because they left.
  const sheetName = (face: SeatFace) => {
    if (face.kind === "bot") return face.standsInFor ?? face.name;
    return face.kind === "empty" ? (end?.leftBy ?? face.name) : face.name;
  };
  // The seat of the player who left is empty now. The rule of the slip
  // names the partner of that player.
  const sides = ["s", "e", "n", "w"] as const;
  const leftSide = sides.findIndex((side) => {
    const seat = seatAtSide(side);
    return seat !== null && faceAt(seat).kind === "empty";
  });
  const sparedName =
    leftSide === -1 ? null : nameAt((["n", "w", "s", "e"] as const)[leftSide]!);

  const play = (action: HokmAction) => {
    if (frame?.live) props.onAction(action);
  };

  // A person with no seat in the game is on no team.
  const spectator = view
    ? view.viewer === "spectator"
    : table.you.seat === null;
  const watching = spectator && standIn === null;
  const sheetNameAt = (side: Side) => {
    const face = faceAtSide(side);
    return face ? sheetName(face) : "";
  };
  const playerAt = (side: Side) => {
    const face = faceAtSide(side);
    return !face || face.kind === "empty" ? null : sheetName(face);
  };
  const words = useTeamWords(watching, [
    [playerAt("s"), playerAt("n")],
    [playerAt("e"), playerAt("w")],
  ]);

  // The time of a player ran out: who, and what the game did for them.
  const late = props.timedOut ?? null;
  const lateMine = late !== null && view?.viewer === late.seat;
  const lateName = late && !lateMine ? playerOf(late.seat).name : "";
  const lateCard = late?.events.find(
    (event) => event.type === "cardPlayed" && event.seat === late.seat,
  );
  const lateTrump = late?.events.find(
    (event) => event.type === "trumpChosen" && event.seat === late.seat,
  );
  const lateSlip = late && view && (lateCard || lateTrump) && (
    <TimeoutSlip name={lateMine ? null : lateName}>
      {lateCard?.type === "cardPlayed" ? (
        <Filled
          text={lateMine ? "tu_playedYou" : "tu_played"}
          parts={[<CardName card={lateCard.card} colour />, lateName]}
        />
      ) : (
        lateTrump?.type === "trumpChosen" &&
        t(
          lateMine ? "tu_trumpYou" : "tu_trump",
          t(`s_${lateTrump.suit}`),
          lateName,
        )
      )}
    </TimeoutSlip>
  );

  const we = view ? ourTeam(view, standIn ?? 0) : 0;
  const tricks = weFirst(view?.tricksWon ?? [0, 0], we);
  const points = weFirst(view?.score ?? [0, 0], we);
  const hands = view
    ? sheetHands(
        view,
        (seat) => sheetName(playerOf(seat)),
        frame?.handEnded,
        standIn ?? 0,
      )
    : [];

  return (
    <TableShell
      {...props}
      target={HOKM_POINTS_TO_WIN}
      seatAt={seatAtSide}
      playing={playing}
      partner={seatAtSide("n")}
      scoreLine={
        <ScoreLine
          tricks={tricks}
          points={points}
          names={words.long}
          labels={words.short}
        />
      }
      scoreSheet={(withTeams) => (
        <ScoreSheet
          target={HOKM_POINTS_TO_WIN}
          stake={table.stake}
          term={gameTerms || null}
          hands={hands}
          labels={words.short}
          teams={
            // A person who watches reads who is in each team here too.
            withTeams || spectator
              ? {
                  // A seat keeps the name of its player on the sheet,
                  // also while a bot plays for them.
                  we: [sheetNameAt("s"), sheetNameAt("n")],
                  they: [sheetNameAt("e"), sheetNameAt("w")],
                  tricks,
                  points,
                }
              : undefined
          }
        />
      )}
      cloth={
        frame &&
        ((parts) => (
          <HokmCloth
            frame={frame}
            faceOf={playerOf}
            secondsLeft={props.secondsLeft}
            voiceOf={(seat) => {
              // A player who left the seat has no speaker mark there.
              const { tableSeat } = playerOf(seat);
              return tableSeat === null ? null : parts.voiceOf(tableSeat);
            }}
            onPlay={(card) => play({ type: "playCard", card })}
            onChooseTrump={(suit) => play({ type: "chooseTrump", suit })}
            slip={lateSlip || parts.slip}
            watchBrief={parts.watchBrief}
            words={words}
            standIn={standIn}
            layer={
              leftEnd ? (
                <LeftEnd
                  leftBy={end.leftBy}
                  points={points}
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
                      (score, side) => ({
                        label: words.short[side]!,
                        points: score,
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
