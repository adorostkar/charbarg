import { otherTeam, type Card, type Seat as GameSeat } from "@charbarg/engine";
import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { Cloth, ClothArt } from "../../ui/Cloth.tsx";
import { cx } from "../../ui/cx.ts";
import { Hand, PlayingCard } from "../../ui/PlayingCard.tsx";
import { HakemTag, SeatMark, TrumpMark } from "../../ui/SeatMark.tsx";
import {
  COUNTDOWN_SECONDS,
  ourTeam,
  playableCards,
  seatAt,
  sideOf,
  sortHand,
  turnLine,
  viewerSeat,
  type TableFrame,
} from "./hokmTable.ts";
import { Seat } from "./Seat.tsx";

/**
 * The cloth of the Hokm table: the trump mark, the three other seats, the
 * cards of the current trick, my own row with the turn line, and my hand.
 *
 * It draws one picture (`frame`). It knows nothing about the server.
 */
export function HokmCloth(props: {
  frame: TableFrame;
  /** The name of the player at a game seat. */
  nameOf: (seat: GameSeat) => string;
  /** Seconds left of my turn, or `null` when the table has no timer. */
  secondsLeft: number | null;
  /** The speaker mark of the player at a game seat, if the table has voice. */
  voiceOf?: (seat: GameSeat) => ReactNode;
  onPlay: (card: Card) => void;
}) {
  const { t, num, dir } = useI18n();
  const { frame, nameOf } = props;
  const { view } = frame;
  const me = viewerSeat(view);
  const watching = view.viewer === "spectator";
  const myTurn = frame.live && !watching && view.turn === me;
  const counting =
    myTurn &&
    props.secondsLeft !== null &&
    props.secondsLeft <= COUNTDOWN_SECONDS;
  const line = turnLine(frame, nameOf);

  const seat = (side: "n" | "e" | "w") => {
    const gameSeat = seatAt(side, me);
    return (
      <Seat
        side={side}
        name={nameOf(gameSeat)}
        cards={view.cardCounts[gameSeat] ?? 0}
        turn={view.turn === gameSeat}
        hakem={view.hakem === gameSeat}
        partner={!watching && side === "n"}
        voice={props.voiceOf?.(gameSeat)}
      />
    );
  };

  const ended = frame.handEnded;
  const weWon = ended ? ended.winner === ourTeam(view) : false;

  return (
    <Cloth className="hokm-cloth">
      {view.trump && <TrumpMark suit={view.trump} />}
      <div className="hokm-cloth__top">{seat("n")}</div>
      <div className="hokm-cloth__mid">
        <ClothArt game="hokm" />
        {seat("w")}
        <div className="trick">
          {view.trick.map((play, index) => (
            <PlayingCard
              key={play.card}
              card={play.card}
              className={cx(
                "trick__card",
                `trick__card--${sideOf(play.seat, me)}`,
                frame.fresh && index === view.trick.length - 1 && "is-new",
                frame.wonBy === play.seat && "is-won",
              )}
              style={{ zIndex: index + 1 }}
            />
          ))}
        </div>
        {seat("e")}
      </div>
      <div
        className={cx("my-seat", myTurn && "is-turn", counting && "is-count")}
        dir={dir}
      >
        <SeatMark name={nameOf(me)} turn={myTurn} hakem={view.hakem === me} />
        <span className="seat__who">
          <span className="seat__name">
            <b>{nameOf(me)}</b>
          </span>
          {(!watching || view.hakem === me) && (
            <span className="seat__sub">
              {!watching && <i>{t("you")}</i>}
              {view.hakem === me && <HakemTag />}
            </span>
          )}
        </span>
        <span className="my-seat__now" role="status">
          <b>{line.main && t(...line.main)}</b>
          <i>
            {line.hint &&
              (line.hint.length === 2
                ? t(line.hint[0], t(`s_${line.hint[1]}`))
                : t(line.hint[0]))}
          </i>
        </span>
        <span className="my-seat__seconds">
          {counting ? num(props.secondsLeft ?? 0) : ""}
        </span>
        <span className="my-seat__timer">
          <i
            style={{ "--t": counting ? props.secondsLeft : 0 } as CSSProperties}
          />
        </span>
      </div>
      <Hand
        cards={sortHand(view.hand)}
        playable={myTurn && view.phase === "play" ? playableCards(view) : null}
        onPlay={props.onPlay}
      />
      {ended && (
        <div className="hand-result" dir={dir} role="status">
          <div>
            <h2>{t(weWon ? "weWin" : "theyWin")}</h2>
            <p>
              {t(
                "handScore",
                ended.tricksWon[ended.winner],
                ended.tricksWon[otherTeam(ended.winner)],
              )}
            </p>
          </div>
        </div>
      )}
    </Cloth>
  );
}
