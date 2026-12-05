import type { PokerAction } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button, buttonClass } from "../../../ui/Button.tsx";
import { useSecondsLeft, useTableFrame } from "../FramePlayer.ts";
import { useTableNotice, type TableNotice } from "../moments/Notice.tsx";
import { ResultLayer } from "../moments/Result.tsx";
import { Slip } from "../moments/Slip.tsx";
import type { TableScreenProps } from "../tableScreen.ts";
import { TableShell } from "../TableShell.tsx";
import { PokerCloth } from "./PokerCloth.tsx";
import { PokerScoreLine, PokerScoreSheet } from "./PokerScore.tsx";
import {
  framesFor,
  gameSeatOf,
  handNumber,
  myLine,
  NEXT_HAND_MS,
  seatOwners,
  viewerSeat,
  type PokerFrame,
  type PokerGameMessage,
  type SeatOwner,
} from "./pokerTable.ts";

/** The pictures of a step of a hand, from the step before it. */
const pokerFrames = (
  before: PokerGameMessage | null,
  message: PokerGameMessage,
) => framesFor(before?.view ?? null, message);

/**
 * What the poker table shows and what it sends out: the props of every
 * table screen with the poker types, and the calls that only a table of
 * hands has.
 */
export type PokerTableProps = Omit<
  TableScreenProps,
  "game" | "connected" | "onAction"
> & {
  onAction: (action: PokerAction) => void;
  /** Sit down, at a table seat or at the first free one. */
  onSitAt: (tableSeat?: number) => void;
  /** Buy in again, when I have no chips left. */
  onBuyIn: () => void;
  /** Put a bot on an empty seat. Only the host of a table with bots may. */
  onSeatBot: (tableSeat: number) => void;
  /** Take the bot off a seat. Only the host may. */
  onRemoveBot: (tableSeat: number) => void;
};

/**
 * Stand-in: who held each seat when a hand started. The `game` message
 * has seats but no people, and a seat can change hands while its cards
 * are still in play. The page keeps the people of the first moment it
 * saw the hand. Delete this when the server says who plays the hand.
 */
function useDealtTo(
  table: TableInfo,
  gameId: string | null,
): readonly SeatOwner[] | null {
  const [dealt, setDealt] = useState<{
    gameId: string | null;
    owners: SeatOwner[] | null;
  }>({ gameId: null, owners: null });
  if (dealt.gameId !== gameId) {
    const owners = gameId === null ? null : seatOwners(table);
    setDealt({ gameId, owners });
    return owners;
  }
  return dealt.owners;
}

/**
 * The poker table. It fills the window and does not scroll.
 *
 * It is driven by the messages of the table socket: `table` for the
 * people, their chips and the score sheet, `game` for the view of my
 * seat in the hand in play. One game is one hand: when it is over, its
 * end stays on the cloth until the next hand comes.
 */
export function PokerTableScreen(
  props: PokerTableProps & {
    game: PokerGameMessage | null;
    /** The connection to the server is open. */
    connected: boolean;
  },
) {
  const { game, connected, ...rest } = props;
  const { frame, clockOffset } = useTableFrame(game, pokerFrames);
  // The news of a match (a bot takes the seat, the match ends) is not
  // true at a table of hands. Only my own lost connection shows.
  const notice = useTableNotice(rest.table, connected, false);
  const mine = game ? viewerSeat(game.view) : null;
  const myDeadline =
    game?.turn.find((turn) => turn.seat === mine)?.deadline ?? null;
  const secondsLeft = useSecondsLeft(myDeadline, clockOffset);
  const nextHandIn = useSecondsLeft(
    game?.view.result ? game.now + NEXT_HAND_MS : null,
    clockOffset,
  );
  const dealtTo = useDealtTo(rest.table, game?.gameId ?? null);
  return (
    <PokerTableView
      {...rest}
      frame={frame}
      handKey={game?.gameId ?? null}
      seatMap={game?.seatMap ?? null}
      dealtTo={dealtTo}
      secondsLeft={secondsLeft}
      nextHandIn={nextHandIn}
      notice={notice}
    />
  );
}

/**
 * The poker table for one picture of a hand. `PokerTableScreen` feeds it
 * the pictures in order. The sample pages give it a fixed picture.
 */
export function PokerTableView(
  props: PokerTableProps & {
    /** The picture of the hand, or `null` when no hand is known. */
    frame: PokerFrame | null;
    /** The id of the hand of `frame`. */
    handKey: string | null;
    seatMap: readonly number[] | null;
    dealtTo: readonly SeatOwner[] | null;
    secondsLeft: number | null;
    nextHandIn: number | null;
    notice: TableNotice | null;
    /**
     * Start with the layer "You were away too long", for a fixed picture.
     * On the real page the screen finds it out itself.
     */
    freed?: boolean;
  },
) {
  const { t, num, money } = useI18n();
  const { table, notice, me } = props;
  // With no connection nobody can act.
  const frame =
    props.frame && notice?.kind === "offline"
      ? { ...props.frame, live: false }
      : props.frame;
  const view = frame?.view ?? null;
  const mySeat = table.you.seat;
  const myGameSeat =
    view && mySeat !== null ? gameSeatOf(props.seatMap, mySeat) : null;
  const mine =
    view && myGameSeat !== null && viewerSeat(view) === myGameSeat
      ? (view.seats[myGameSeat] ?? null)
      : null;
  const inPlay = view !== null && view.result === null;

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

  const line = myLine(table, me.id);
  const there = mySeat === null ? null : table.seats[mySeat];
  const tableChips = there && there.kind !== "empty" ? (there.chips ?? 0) : 0;
  const upOrDown = (net: number) =>
    net > 0
      ? t("pk_lvUp", net)
      : net < 0
        ? t("pk_lvDown", -net)
        : t("pk_lvEven");
  // The design says a result counts for who owes whom. A table with play
  // chips adds nothing, and says so.
  const counts = (
    <p className="note">{t(table.stake > 0 ? "pk_lvNote" : "e_none")}</p>
  );
  // What I would leave with now: what I took away before, and my chips.
  const leaveWith =
    (line?.leftWith ?? 0) + (mine && inPlay ? mine.stack : tableChips);
  const boughtIn = line?.boughtIn ?? 0;

  const sitLabel = table.stake > 0 ? t("pk_sit", money(table.stake)) : t("sit");
  const act = (action: PokerAction) => {
    if (frame?.live) props.onAction(action);
  };
  const host = table.you.isHost && table.botsAllowed;

  return (
    <TableShell
      {...props}
      onFillBots={null}
      onLeave={() => {
        setAsked(true);
        props.onLeave();
      }}
      playing={inPlay && mine !== null}
      partner={null}
      notice={notice}
      scoreLine={
        <PokerScoreLine table={table} hand={handNumber(table, props.handKey)} />
      }
      scoreSheet={() => (
        <PokerScoreSheet table={table} meId={me.id} inPlay={inPlay} />
      )}
      info={[
        t("g_poker"),
        t(table.visibility === "private" ? "priv" : "open"),
        table.watchers.length > 0 && t("watching", table.watchers.length),
      ]
        .filter(Boolean)
        .join(" · ")}
      leaveInfo={
        <>
          <h3>{t("pk_lvT")}</h3>
          <p>
            {t("pk_lv", boughtIn, leaveWith)} {upOrDown(leaveWith - boughtIn)}
          </p>
          {inPlay && mine !== null && !mine.folded && <p>{t("pk_lvHand")}</p>}
          {counts}
        </>
      }
      cloth={(parts) => (
        <PokerCloth
          me={me}
          table={table}
          frame={frame}
          handKey={props.handKey}
          seatMap={props.seatMap}
          dealtTo={props.dealtTo}
          faceOf={parts.faceOf}
          voiceOf={parts.voiceOf}
          secondsLeft={props.secondsLeft}
          nextHandIn={props.nextHandIn}
          onAction={act}
          onSit={props.onSitAt}
          onBuyIn={props.onBuyIn}
          onSeatBot={host ? props.onSeatBot : null}
          onRemoveBot={host ? props.onRemoveBot : null}
          onStart={props.onStart}
          onInvite={parts.openInvite}
          onLeave={parts.openLeave}
          slip={parts.slip}
          layer={
            freed && (
              <ResultLayer label={t("pk_awLabel")} title={t("pk_awT")}>
                <p>{t("pk_awFree")}</p>
                {seat.inPlay && (
                  <p className="result__small">{t("pk_awHand")}</p>
                )}
                {/* The chips come when the hand I left is over. */}
                {line && line.seat === null && line.chips === null && (
                  <Slip>
                    <b>{t("pk_awChips", num(line.leftWith))}</b>
                    {t("pk_aw", line.boughtIn, line.leftWith)}{" "}
                    {upOrDown(line.net)}
                    {counts}
                  </Slip>
                )}
                {!table.you.canSit && (
                  <p className="result__small">{t("pk_noSeat")}</p>
                )}
                <div className="result__acts">
                  {table.you.canSit && (
                    <Button kind="main" onClick={() => props.onSitAt()}>
                      {sitLabel}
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
