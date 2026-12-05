import {
  CHARBARG_POINTS_TO_WIN,
  charbargSideOf,
  type Card,
  type CharbargAction,
  type CharbargView,
  type Seat as GameSeat,
} from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { Filled } from "../../../i18n/Filled.tsx";
import { useI18n } from "../../../i18n/I18n.tsx";
import { CardName } from "../../../ui/PlayingCard.tsx";
import { seatAt, type Side } from "../common.ts";
import { useSecondsLeft, useTableFrame } from "../FramePlayer.ts";
import { LeftEnd } from "../moments/LeftEnd.tsx";
import { MatchEnd } from "../moments/MatchEnd.tsx";
import { useTableNotice, type TableNotice } from "../moments/Notice.tsx";
import { TimeoutSlip, useTimedOutStep } from "../moments/Timeout.tsx";
import {
  standInGameSeat,
  tableSeatAt,
  useGameFaces,
  useSeatFaces,
} from "../seats.ts";
import type { TableScreenProps } from "../tableScreen.ts";
import { TableShell } from "../TableShell.tsx";
import { CharbargCloth } from "./CharbargCloth.tsx";
import {
  CharbargScoreLine,
  CharbargScoreSheet,
  useSideWords,
} from "./CharbargScore.tsx";
import {
  bySide,
  framesFor,
  seenFrom,
  sidesOf,
  timedOutPlay,
  viewerSeat,
  type CharbargGameMessage,
  type TableFrame,
  type TimedOutPlay,
} from "./charbargTable.ts";

/** The pictures of a step of a Charbarg match, from the step before it. */
const charbargFrames = (
  before: CharbargGameMessage | null,
  message: CharbargGameMessage,
) => framesFor(before?.view ?? null, message);

/**
 * What the Charbarg table shows and what it sends out: the props of
 * every table screen, with the Charbarg types for the game and its
 * actions.
 */
export type CharbargTableProps = Omit<
  TableScreenProps,
  "game" | "connected" | "onAction"
> & {
  onAction: (action: CharbargAction) => void;
};

/**
 * The table before a match, as a view with nothing in it: the sides of a
 * table with this many seats, all at zero. The score line shows it.
 */
function emptyView(table: TableInfo): CharbargView {
  const seats = table.seats.length;
  const sides = table.seats.map((_, seat) => charbargSideOf(seat, seats));
  const zeros = Array.from({ length: new Set(sides).size }, () => 0);
  return {
    viewer: table.you.seat ?? "spectator",
    phase: "play",
    handNumber: 0,
    dealer: -1,
    turn: null,
    sides,
    hand: [],
    cardCounts: sides.map(() => 0),
    table: [],
    stockCount: 0,
    capturedCounts: zeros,
    surs: zeros,
    lastCapturer: null,
    score: zeros,
    history: [],
    legalActions: [],
    result: null,
  };
}

/**
 * The Charbarg table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people and the terms, `game` for the view of my seat with its legal
 * actions. With no game (`null`), it shows the table before the match.
 * What I do goes out through the callbacks. The screen sends nothing by
 * itself.
 */
export function CharbargTableScreen(
  props: CharbargTableProps & {
    game: CharbargGameMessage | null;
    /** The connection to the server is open. */
    connected: boolean;
  },
) {
  const { game, connected, ...rest } = props;
  const { frame, clockOffset } = useTableFrame(game, charbargFrames);
  const notice = useTableNotice(
    rest.table,
    connected,
    frame !== null && frame.view.result === null && rest.end === null,
    clockOffset,
  );
  const watching = frame?.view.viewer === "spectator";
  const me = frame ? viewerSeat(frame.view) : null;
  const myDeadline =
    game?.turn.find((turn) => turn.seat === me)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(watching ? null : myDeadline, clockOffset);
  const late = useTimedOutStep(game);
  return (
    <CharbargTableView
      {...rest}
      frame={frame}
      seatMap={game?.seatMap ?? null}
      players={game?.players}
      timedOut={late && timedOutPlay(late)}
      secondsLeft={secondsLeft}
      notice={notice}
    />
  );
}

/**
 * The Charbarg table for one picture of the table. `CharbargTableScreen`
 * feeds it the pictures of a match in order. The sample pages give it a
 * fixed picture, to show one moment of the table.
 *
 * It gives the shared frame (`TableShell`) the parts of Charbarg: the
 * score line, the score sheet, and the cloth with its moments.
 */
export function CharbargTableView(
  props: CharbargTableProps & {
    /** The picture of the game, or `null` when no game is in play. */
    frame: TableFrame | null;
    /** `seatMap[gameSeat]` is the table seat. `null`: they are the same. */
    seatMap: readonly number[] | null;
    /** Who started the game in each game seat. */
    players?: CharbargGameMessage["players"];
    /** The time of a player ran out a moment ago: who, and the card. */
    timedOut?: TimedOutPlay | null;
    /** Seconds left of my turn, or `null` when the table has no timer. */
    secondsLeft: number | null;
    /** News about the people at the table, shown as a slip on the cloth. */
    notice: TableNotice | null;
    /** A card that is chosen from the start, for the picture of a moment. */
    pick?: Card;
    /** "Per shodam" is switched on from the start, for such a picture. */
    say?: boolean;
  },
) {
  const { t, money } = useI18n();
  const { table, notice, end } = props;
  const faceAt = useSeatFaces(table);
  // The match ended early because a player left: its last picture stays
  // under the layer that says so. With no connection nobody can act.
  const leftEnd = end?.reason === "player_left";
  // A bot plays in my seat, and I watch: the table is drawn from the
  // seat that was mine, and its side is still my side.
  const standIn =
    props.frame?.view.viewer === "spectator"
      ? standInGameSeat(table, props.seatMap, props.me.id)
      : null;
  const given = props.frame && {
    ...props.frame,
    view: seenFrom(props.frame.view, standIn),
  };
  const frame =
    given && (leftEnd || notice?.kind === "offline")
      ? { ...given, live: false }
      : given;

  const view = frame?.view ?? null;
  const seats = view?.sides.length ?? table.seats.length;
  const alone = seats < 4;
  // I hold a seat in a game that is in play now.
  const playing =
    view !== null && view.viewer !== "spectator" && view.result === null;

  // The table seat at each side of the cloth. During a game the cloth is
  // drawn from my game seat, before it from my table seat.
  const tableSeatOf = (seat: GameSeat) => props.seatMap?.[seat] ?? seat;
  const seatAtSide = (side: Side) => {
    if (!view) return tableSeatAt(table, side);
    const seat = seatAt(side, viewerSeat(view), seats);
    return seat === null ? null : tableSeatOf(seat);
  };
  // The score names the player of a seat, also after they left: a bot
  // plays for them, or the seat is empty because they left.
  // The player a game seat belongs to: the one who started the match
  // there, whoever sits in that seat of the table now.
  const playerOf = useGameFaces(
    table,
    view && props.seatMap
      ? { seatMap: props.seatMap, players: props.players }
      : null,
  );
  const nameOf = (seat: GameSeat) => {
    const face = playerOf(seat);
    if (face.kind === "bot") return face.standsInFor ?? face.name;
    return face.kind === "empty" ? (end?.leftBy ?? face.name) : face.name;
  };

  const play = (action: CharbargAction) => {
    if (frame?.live) props.onAction(action);
  };

  // The time of a player ran out: who, and what the game played for them.
  const late = (view && props.timedOut) ?? null;
  const lateMine = late !== null && view?.viewer === late.seat;
  const lateName = late && !lateMine ? nameOf(late.seat) : "";
  const lateSlip = late && (
    <TimeoutSlip name={lateMine ? null : lateName}>
      <Filled
        text={lateMine ? "tu_playedYou" : "tu_played"}
        parts={[<CardName card={late.card} colour />, lateName]}
      />
    </TimeoutSlip>
  );

  const shown = view ?? emptyView(table);
  const sides = sidesOf(shown);
  const words = useSideWords(shown, nameOf);
  // The partner of the player who left, for the rule under the lines.
  const leftSide = sides.find((side) =>
    side.seats.some((seat) => faceAt(tableSeatOf(seat)).kind === "empty"),
  );
  const spared = leftSide?.seats.find(
    (seat) => faceAt(tableSeatOf(seat)).kind !== "empty",
  );

  const { result } = shown;
  const winner = result
    ? sides.findIndex((side) => side.side === result.winner)
    : -1;

  return (
    <TableShell
      {...props}
      target={CHARBARG_POINTS_TO_WIN}
      seatAt={seatAtSide}
      playing={playing}
      partner={alone ? null : seatAtSide("n")}
      // A player alone has no team: the words about leaving say so.
      leaveInfo={
        playing && alone ? (
          table.botsAllowed ? (
            <>
              <h3>{t("lv_botT")}</h3>
              <p>{t("lv_bot")}</p>
              <p>
                {table.stake > 0
                  ? t("cb_lvStake", money(table.stake))
                  : t("e_none")}
              </p>
            </>
          ) : (
            <>
              <h3>{t("lv_endT")}</h3>
              <p>{t("lv_end")}</p>
              {table.stake > 0 ? (
                <>
                  <span className="label">
                    {t("e_slip", money(table.stake))}
                  </span>
                  <p className="note">{t("cb_leftRule")}</p>
                </>
              ) : (
                <p>{t("e_none")}</p>
              )}
            </>
          )
        ) : undefined
      }
      scoreLine={<CharbargScoreLine view={shown} nameOf={nameOf} />}
      scoreSheet={(full) => (
        <CharbargScoreSheet
          view={view}
          nameOf={nameOf}
          stake={table.stake}
          full={full}
        />
      )}
      cloth={
        frame &&
        ((parts) => (
          <CharbargCloth
            frame={frame}
            faceOf={playerOf}
            secondsLeft={props.secondsLeft}
            voiceOf={(seat) => {
              const { tableSeat } = playerOf(seat);
              return tableSeat === null ? null : parts.voiceOf(tableSeat);
            }}
            onPlay={(card, capture, perShodam) =>
              play({
                type: "play",
                card,
                capture,
                ...(perShodam ? { perShodam: true as const } : {}),
              })
            }
            slip={lateSlip || parts.slip}
            watchBrief={parts.watchBrief}
            pick={props.pick}
            say={props.say}
            layer={
              leftEnd ? (
                <LeftEnd
                  leftBy={end.leftBy}
                  points={bySide(shown, shown.score)}
                  stake={table.stake}
                  debts={end.debts}
                  spared={alone || spared === undefined ? null : nameOf(spared)}
                  meId={props.me.id}
                  lobby={props.me.role !== "guest"}
                  onStay={props.onPlayAgain}
                  onSeeAccounts={props.onSeeAccounts}
                />
              ) : (
                // The match is over, and the count of its last hand was shown.
                result &&
                frame.live && (
                  <MatchEnd
                    title={winner < 0 ? "" : words.won(winner)}
                    hands={shown.history.length}
                    sides={bySide(shown, result.score).map((points, index) => ({
                      label: words.short[index]!,
                      points,
                    }))}
                    // The match was stopped in the middle of a hand.
                    note={
                      result.stoppedBy === undefined
                        ? undefined
                        : shown.viewer === result.stoppedBy
                          ? t("cb_psEndYou")
                          : t("cb_psEnd", nameOf(result.stoppedBy))
                    }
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
