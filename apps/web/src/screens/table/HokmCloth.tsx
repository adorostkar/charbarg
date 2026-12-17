import {
  teamOf,
  type Card,
  type Seat as GameSeat,
  type Suit,
} from "@charbarg/engine";
import { useCountdownFrom } from "./tableTimes.tsx";
import { useState, type ReactNode } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { useAutoPlayNote } from "../../ui/autoPlay.ts";
import { sounds } from "../../sound/sounds.ts";
import { cx } from "../../ui/cx.ts";
import { Hand, PlayingCard } from "../../ui/PlayingCard.tsx";
import { TrumpMark } from "../../ui/SeatMark.tsx";
import { TrumpScene } from "./moments/TrumpScene.tsx";
import { sortHand, weFirst } from "./common.ts";
import { dealtCard } from "./deal.ts";
import {
  hokmSeat,
  hokmSide,
  playableCards,
  trumpChoices,
  turnLine,
  viewerSeat,
  type TableFrame,
} from "./hokmTable.ts";
import { DealScene } from "./moments/DealScene.tsx";
import { FirstHakemBrief, FirstHakemCards } from "./moments/FirstHakem.tsx";
import { HandEnd } from "./moments/HandEnd.tsx";
import { TrumpPicker, TrumpWait } from "./moments/TrumpChoice.tsx";
import {
  playCardSound,
  trickTake,
  TRICK_TAKE,
  useFrameSounds,
  useTurnSound,
} from "./motion.ts";
import { MySeat, Seat } from "./Seat.tsx";
import type { SeatFace } from "./seats.ts";
import { TableCloth } from "./TableCloth.tsx";
import type { TeamWords } from "./teams.ts";

/**
 * The cloth of the Hokm table while a game is in play: the trump mark,
 * the three other seats, the cards of the current trick, my own row with
 * the turn line, and my hand.
 *
 * It draws one picture (`frame`). It knows nothing about the server.
 */
export function HokmCloth(props: {
  frame: TableFrame;
  /** Who sits at a game seat. */
  faceOf: (seat: GameSeat) => SeatFace;
  /** Seconds left of my turn, or `null` when the table has no timer. */
  secondsLeft: number | null;
  /** The speaker mark of the player at a game seat, if the table has voice. */
  voiceOf?: (seat: GameSeat) => ReactNode;
  onPlay: (card: Card) => void;
  onChooseTrump: (suit: Suit) => void;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  /** What a person who watches gets in the place of a hand. */
  watchBrief?: ReactNode;
  /** How the two teams are named on this page. */
  words: TeamWords;
  /**
   * A bot plays in my seat, and I watch: the game seat that was mine.
   * The cloth is drawn from it, with the bot at the bottom, "for you".
   */
  standIn?: GameSeat | null;
  /** A layer over the cloth, such as the end of the match. */
  layer?: ReactNode;
}) {
  const { t } = useI18n();
  // The card I lifted with a first tap: the hand tells it.
  const [lifted, setLifted] = useState<Card | null>(null);
  // The page played my only card for me: a line says so for a moment.
  const [autoPlayed, tellAutoPlay] = useAutoPlayNote();
  // With no turn timer the countdown starts later: see `tableTimes.tsx`.
  const countFrom = useCountdownFrom();
  const { frame, faceOf } = props;
  const { view } = frame;
  const watching = view.viewer === "spectator";
  const standIn = watching ? (props.standIn ?? null) : null;
  const me = viewerSeat(view, standIn ?? 0);
  const myTurn = frame.live && !watching && view.turn === me;
  const counting =
    myTurn && props.secondsLeft !== null && props.secondsLeft <= countFrom;
  const line = turnLine(frame, (seat) => faceOf(seat).name);
  const { deal } = frame;
  // The trump was just chosen: the scene that shows it to everyone.
  const scene = frame.trumpScene ?? null;
  // The Hakem must choose the trump now.
  const choosing = view.phase === "chooseTrump" && view.turn !== null;
  // While the first Hakem is searched, nobody has the mark yet.
  const hakem = deal && !deal.done ? null : view.hakem;

  const seat = (side: "n" | "e" | "w") => {
    const gameSeat = hokmSeat(side, me);
    return (
      <Seat
        side={side}
        face={faceOf(gameSeat)}
        cards={view.cardCounts[gameSeat] ?? 0}
        turn={view.turn === gameSeat}
        hakem={hakem === gameSeat}
        partner={(!watching || standIn !== null) && side === "n"}
        voice={props.voiceOf?.(gameSeat)}
      />
    );
  };

  const ended = frame.handEnded;
  const we = teamOf(me);
  // The sounds of this picture: a card that is turned or played, a
  // trick that is taken, the trump that is named.
  useFrameSounds(frame, () => {
    if (frame.deal) {
      if (frame.fresh) sounds.play("deal");
    } else if (frame.fresh) {
      playCardSound();
    }
    if (frame.wonBy !== null) sounds.play("take", TRICK_TAKE.atMs);
    if (frame.trumpScene?.stage === "shown") sounds.play("slap");
  });
  useTurnSound(myTurn);
  const take = trickTake(
    frame.wonBy === null ? null : hokmSide(frame.wonBy, me),
  );

  return (
    <TableCloth
      game="hokm"
      corner={
        scene ? (
          <TrumpScene
            step={{
              suit: scene.suit,
              stage: scene.stage,
              by:
                !watching && scene.seat === me
                  ? t("ts_byYou")
                  : t("ts_by", faceOf(scene.seat).name),
            }}
          />
        ) : (
          view.trump && <TrumpMark suit={view.trump} />
        )
      }
      top={seat("n")}
      west={seat("w")}
      east={seat("e")}
      middle={
        deal ? (
          <FirstHakemCards deal={deal} viewer={me} />
        ) : choosing && myTurn ? (
          // A new hand gets a new picker, with no suit picked.
          <TrumpPicker
            key={view.handNumber}
            suits={trumpChoices(view)}
            onChoose={props.onChooseTrump}
          />
        ) : choosing ? (
          <TrumpWait hakem={faceOf(view.hakem).name} seated={!watching} />
        ) : (
          <div className={cx("trick", take.className)} style={take.style}>
            {view.trick.map((play, index) => (
              <PlayingCard
                key={play.card}
                card={play.card}
                className={cx(
                  "trick__card",
                  `trick__card--${hokmSide(play.seat, me)}`,
                  frame.fresh && index === view.trick.length - 1 && "is-new",
                  frame.wonBy === play.seat && "is-won",
                )}
              />
            ))}
          </div>
        )
      }
      slip={props.slip}
      mine={
        <MySeat
          face={faceOf(me)}
          tags={standIn !== null ? [t("botYou")] : watching ? [] : [t("you")]}
          hakem={hakem === me}
          // For a person who watches, this is the seat of another player.
          turn={watching ? frame.live && view.turn === me : myTurn}
          countdown={counting ? props.secondsLeft : null}
          now={line.main ? t(...line.main) : ""}
          hint={
            // A card is lifted: the line says what the second tap does.
            lifted !== null
              ? t("tapAgain")
              : autoPlayed && !myTurn
                ? t("autoPlayed")
                : line.hint
                  ? line.hint.length === 2
                    ? t(line.hint[0], t(`s_${line.hint[1]}`))
                    : t(line.hint[0])
                  : ""
          }
        />
      }
      bottom={
        deal ? (
          <FirstHakemBrief
            deal={deal}
            hakem={faceOf(view.hakem).name}
            mine={!watching && view.hakem === me}
          />
        ) : watching && props.watchBrief ? (
          props.watchBrief
        ) : (
          <Hand
            cards={sortHand(view.hand)}
            playable={
              myTurn && view.phase === "play" ? playableCards(view) : null
            }
            onPlay={props.onPlay}
            onLift={setLifted}
            onAuto={tellAutoPlay}
            // Cards that are dealt now come in packet by packet.
            cardClass={(card) => dealtCard(frame.dealing, me, card)?.className}
            cardStyle={(card) => dealtCard(frame.dealing, me, card)?.style}
          />
        )
      }
      scene={frame.dealing && <DealScene dealing={frame.dealing} viewer={me} />}
      layer={
        ended && frame.nextHakem !== null ? (
          <HandEnd
            hand={ended}
            we={we}
            words={props.words}
            tricks={weFirst(ended.tricksWon, we)}
            points={weFirst(ended.score, we)}
            nextHakem={{
              name: faceOf(frame.nextHakem).name,
              mine: !watching && frame.nextHakem === me,
            }}
            seconds={Math.ceil(frame.holdMs / 1000)}
          />
        ) : (
          props.layer
        )
      }
    />
  );
}
