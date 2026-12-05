import type { TwentyOneAction } from "@charbarg/engine";
import { useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button, buttonClass } from "../../../ui/Button.tsx";
import { useSecondsLeft, useTableFrame } from "../FramePlayer.ts";
import { useTableNotice, type TableNotice } from "../moments/Notice.tsx";
import { ResultLayer } from "../moments/Result.tsx";
import { Slip } from "../moments/Slip.tsx";
import { TimeoutSlip, useTimedOutStep } from "../moments/Timeout.tsx";
import type { TableScreenProps } from "../tableScreen.ts";
import { TableShell } from "../TableShell.tsx";
import { TwentyOneCloth } from "./TwentyOneCloth.tsx";
import { TwentyOneScoreLine, TwentyOneScoreSheet } from "./TwentyOneScore.tsx";
import {
  myRounds,
  newCards,
  ownRow,
  roundNumber,
  sheetLines,
  timedOutMove,
  type NewCards,
  type RoundStep,
  type TimedOutMove,
  type TwentyOneGameMessage,
} from "./twentyOneTable.ts";

/** One step of a round, as the cloth shows it. No step is held. */
interface RoundFrame {
  message: TwentyOneGameMessage;
  /** The cards that came with this step. */
  fresh: NewCards;
  holdMs: 0;
}

/** The picture of a step of a round: the step itself, shown at once. */
const roundFrames = (
  _before: TwentyOneGameMessage | null,
  message: TwentyOneGameMessage,
): RoundFrame[] => [{ message, fresh: newCards(message.events), holdMs: 0 }];

/**
 * What the 21 table shows and what it sends out: the props of every
 * table screen, with the types of 21 for the game and its actions.
 */
export type TwentyOneTableProps = Omit<
  TableScreenProps,
  "game" | "connected" | "onAction"
> & {
  onAction: (action: TwentyOneAction) => void;
};

/**
 * The 21 table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people, their chips and the score sheet, `game` for the round in play.
 * One game is one round. When it is over, its end stays on the cloth
 * until the next round comes.
 */
export function TwentyOneTableScreen(
  props: TwentyOneTableProps & {
    game: TwentyOneGameMessage | null;
    /** The connection to the server is open. */
    connected: boolean;
  },
) {
  const { game, connected, ...rest } = props;
  // A table that waits has no round, also when an old one is still known.
  const round = rest.table.status === "playing" ? game : null;
  const { frame, clockOffset } = useTableFrame(round, roundFrames);
  // The news of a match (a bot takes the seat, the match ends) is not
  // true at a table of rounds. Only my own lost connection shows.
  const notice = useTableNotice(rest.table, connected, false, clockOffset);
  const mySeat = rest.table.you.seat;
  const mine = round && mySeat !== null ? round.seatMap.indexOf(mySeat) : -1;
  const myDeadline =
    round?.turn.find((turn) => turn.seat === mine)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(myDeadline, clockOffset);
  const nextIn = useSecondsLeft(rest.table.nextHandAt, clockOffset);
  // Several players may run out of time at the same moment, one step
  // each. My own step is the one I read.
  const lateAny = useTimedOutStep(round);
  const lateMine = useTimedOutStep(
    round && !round.timedOut.includes(mine)
      ? { ...round, timedOut: [] }
      : round,
  );
  const late = lateMine ?? lateAny;
  return (
    <TwentyOneTableView
      {...rest}
      message={frame?.message ?? null}
      fresh={frame?.fresh ?? null}
      timedOut={late && timedOutMove(late)}
      secondsLeft={secondsLeft}
      nextIn={nextIn}
      notice={notice}
    />
  );
}

/**
 * The 21 table for one step of a round. `TwentyOneTableScreen` feeds it
 * the steps as they come. The sample pages give it a fixed step.
 *
 * It gives the shared frame (`TableShell`) the parts of 21: the score
 * line, the score sheet, the cloth, and what leaving means here.
 */
export function TwentyOneTableView(
  props: TwentyOneTableProps & {
    /** The step of the round, or `null` when no round is known. */
    message: (RoundStep & { gameId: string }) | null;
    /** The cards that came with this step. */
    fresh: NewCards | null;
    /** The time of a player ran out a moment ago: who, and what was done. */
    timedOut?: TimedOutMove | null;
    secondsLeft: number | null;
    nextIn: number | null;
    notice: TableNotice | null;
    /**
     * Start with the layer "You were away too long", for a fixed picture.
     * On the real page the screen finds it out itself.
     */
    freed?: boolean;
  },
) {
  const { t } = useI18n();
  const { table, message, notice, me } = props;
  const view = message?.view ?? null;
  const mySeat = table.you.seat;
  const mine = mySeat === null ? null : ownRow(table, message, mySeat);
  // I play the round only when its view is that of my seat.
  const myRound =
    mine && view && view.viewer === mine.gameSeat ? mine.round : null;
  const inPlay = view !== null && view.phase !== "finished";
  // My chips are on the table in a round that is not over.
  const atStake = inPlay && myRound !== null && (myRound.bet ?? 0) > 0;

  // My seat was taken from me while the page was open: I was away too
  // long. Leaving by my own choice is not that.
  const [asked, setAsked] = useState(false);
  const [seat, setSeat] = useState({
    seated: mySeat !== null,
    freed: props.freed ?? false,
    inPlay: props.freed ?? false,
  });
  if (seat.seated !== (mySeat !== null)) {
    setSeat({
      seated: mySeat !== null,
      freed: mySeat === null && !asked,
      inPlay,
    });
  }
  const freed = seat.freed && mySeat === null;

  // The time of a player ran out: who, and what the game did for them.
  const late = (message && props.timedOut) ?? null;
  const lateMine = late !== null && view?.viewer === late.seat;
  const lateName = late ? (message?.players[late.seat]?.user?.name ?? "") : "";
  const lateText = {
    satOut: "Out",
    noInsurance: "Ins",
    stood: "Stand",
  } as const;
  const lateSlip = late && (
    <TimeoutSlip name={lateMine ? null : lateName}>
      {lateMine
        ? t(`t21_to${lateText[late.did]}You`)
        : t(`t21_to${lateText[late.did]}`, lateName)}
    </TimeoutSlip>
  );

  const lines = sheetLines(table, message, me.id);
  const myLine = lines.find((line) => line.me) ?? null;
  const fun = t("t21_awFun");

  return (
    <TableShell
      {...props}
      onFillBots={null}
      onLeave={() => {
        setAsked(true);
        props.onLeave();
      }}
      playing={atStake}
      partner={null}
      notice={notice}
      info={[
        t("g_twenty-one"),
        t(table.visibility === "private" ? "priv" : "open"),
        t("noStake"),
      ].join(" · ")}
      scoreLine={<TwentyOneScoreLine round={roundNumber(table, message)} />}
      scoreSheet={() => (
        <TwentyOneScoreSheet
          lines={lines}
          rounds={myRounds(table, me.id)}
          mine={myLine !== null}
        />
      )}
      leaveInfo={
        <>
          <h3>{t("lv_freeT")}</h3>
          {atStake ? (
            <>
              <p>{t("t21_lvRound")}</p>
              <p>{fun}</p>
            </>
          ) : (
            <p>{t("t21_lvText", mine?.chips ?? 0)}</p>
          )}
        </>
      }
      cloth={(parts) => (
        <TwentyOneCloth
          table={table}
          step={message}
          fresh={props.fresh}
          live={notice?.kind !== "offline"}
          faceOf={parts.faceOf}
          voiceOf={parts.voiceOf}
          slip={lateSlip || parts.slip}
          watchBrief={parts.watchBrief}
          secondsLeft={props.secondsLeft}
          nextIn={props.nextIn}
          onAction={props.onAction}
          onSit={props.onSit}
          onStart={props.onStart}
          onInvite={parts.openInvite}
          onLeave={parts.openLeave}
          layer={
            freed && (
              <ResultLayer label={t("t21_awLabel")} title={t("t21_awT")}>
                <p>{t("t21_awFree")}</p>
                {seat.inPlay && (
                  <p className="result__small">{t("t21_awRound")}</p>
                )}
                {/* The chips come when the round I left is over. */}
                {myLine?.left && (
                  <Slip>
                    <b>{t("t21_awChips", myLine.chips)}</b>
                    {fun}
                  </Slip>
                )}
                {!props.onSit && (
                  <p className="result__small">{t("t21_awNoSeat")}</p>
                )}
                <div className="result__acts">
                  {props.onSit && (
                    <Button kind="main" onClick={props.onSit}>
                      {t("t21_awSit")}
                    </Button>
                  )}
                  {me.role !== "guest" && (
                    <Link className={buttonClass("light")} to="/">
                      {t("e_lobby")}
                    </Link>
                  )}
                </div>
              </ResultLayer>
            )
          }
        />
      )}
    />
  );
}
