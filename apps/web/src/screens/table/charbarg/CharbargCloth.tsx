import type { Card, Seat as GameSeat } from "@charbarg/engine";
import { useCountdownFrom } from "../tableTimes.tsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Filled } from "../../../i18n/Filled.tsx";
import { useAutoPlay, useAutoPlayNote } from "../../../ui/autoPlay.ts";
import { sounds } from "../../../sound/sounds.ts";
import { CardName, Hand } from "../../../ui/PlayingCard.tsx";
import { seatAt, sideOf } from "../common.ts";
import {
  CAPTURE_TAKE,
  playTake,
  useFrameSounds,
  useTurnSound,
} from "../motion.ts";
import { MySeat, Seat } from "../Seat.tsx";
import type { SeatFace } from "../seats.ts";
import { TableCloth } from "../TableCloth.tsx";
import { dealtCard } from "../deal.ts";
import { DealScene } from "../moments/DealScene.tsx";
import { CharbargCount, CharbargStop } from "./CharbargCount.tsx";
import {
  DeckMark,
  PlayControls,
  SurStamp,
  TableCards,
} from "./CharbargParts.tsx";
import { useSideWords } from "./CharbargScore.tsx";
import {
  bySide,
  capturesOf,
  hasSide,
  mayStop,
  nowLine,
  sidesOf,
  STOP_MS,
  stopsWith,
  surOf,
  viewerSeat,
  type Play,
  type TableFrame,
} from "./charbargTable.ts";

/**
 * The cloth of the Charbarg table while a match is in play: the deck in
 * the corner, the other seats, the cards on the table, my own row with
 * the turn line, the controls for the card I chose, and my hand.
 *
 * It draws one picture (`frame`). It knows nothing about the server.
 */
export function CharbargCloth(props: {
  frame: TableFrame;
  /** Who sits at a game seat. */
  faceOf: (seat: GameSeat) => SeatFace;
  /** Seconds left of my turn, or `null` when the table has no timer. */
  secondsLeft: number | null;
  /** The speaker mark of the player at a game seat, if the table has voice. */
  voiceOf?: (seat: GameSeat) => ReactNode;
  /**
   * Play a card. `capture` is empty when the card stays on the table.
   * `perShodam`: I also say "per shodam" with it.
   */
  onPlay: (card: Card, capture: Card[], perShodam: boolean) => void;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  /** A layer over the cloth, such as the end of the match. */
  layer?: ReactNode;
  /** What a person who watches reads in the place of a hand. */
  watchBrief?: ReactNode;
  /** A card that is chosen from the start, for the picture of a moment. */
  pick?: Card;
  /** "Per shodam" is switched on from the start, for such a picture. */
  say?: boolean;
}) {
  const { t, num } = useI18n();
  // With no turn timer the countdown starts later: see `tableTimes.tsx`.
  const countFrom = useCountdownFrom();
  const { frame, faceOf } = props;
  const { view, count } = frame;
  const seats = view.sides.length;
  const me = viewerSeat(view);
  const watching = view.viewer === "spectator";
  // A bot plays in my seat, and I watch: the cloth is drawn from that
  // seat, with the bot at the bottom, "for you".
  const standIn = watching && hasSide(view);
  const myTurn = frame.live && !watching && view.turn === me;
  // The sounds of this picture: a card that is put on the table, and
  // the cards it takes when they slide to their player.
  useFrameSounds(frame.news, () => [
    frame.fresh && sounds.play("card"),
    frame.taking && playTake(CAPTURE_TAKE),
  ]);
  useTurnSound(myTurn);
  const nameOf = (seat: GameSeat) => faceOf(seat).name;
  const words = useSideWords(view, nameOf);
  const labels = words.short;

  // The card I chose, the way it captures, and whether I say "per
  // shodam" with it. All are forgotten when the turn is over: the choice
  // counts only for the hand it was made from, and after my play, or a
  // play the game made for me, the hand is another one. Another card or
  // another way starts without "per shodam".
  // A card that captures in more ways than one starts with no way
  // chosen (`null`): the page does not choose for me.
  const hand = view.hand.join(" ");
  const [chosen, setChosen] = useState<{
    card: Card;
    way: number | null;
    say?: boolean;
    hand: string;
  } | null>(
    props.pick ? { card: props.pick, way: null, say: props.say, hand } : null,
  );
  const touched = chosen !== null && chosen.hand === hand ? chosen : null;
  // The only card I can play, with nothing to choose: the last card of
  // my hand, when it takes cards in one way or in none, and I may not
  // say "per shodam" with it. The page chooses it by itself, so one tap
  // plays it, until I put it back or it is played. `settled` is the
  // hand in which that happened.
  const lastCard = myTurn && view.hand.length === 1 ? view.hand[0]! : null;
  const lastWays = lastCard !== null ? capturesOf(view, lastCard) : null;
  const only =
    lastCard !== null &&
    lastWays !== null &&
    lastWays.length <= 1 &&
    !stopsWith(view, lastCard, lastWays[0] ?? [])
      ? lastCard
      : null;
  const [settled, setSettled] = useState<string | null>(null);
  const choice =
    touched ??
    (only !== null && settled !== hand
      ? { card: only, way: null, say: false, hand }
      : null);
  // The page played my only card for me: a line says so for a moment.
  const [autoPlayed, tellAutoPlay] = useAutoPlayNote();
  // With "Auto-play" on, the page plays the only card after a short wait.
  const playedByMe = useAutoPlay(only, (card) => {
    setChosen(null);
    setSettled(hand);
    props.onPlay(card, lastWays?.[0] ?? [], false);
    tellAutoPlay();
  });
  const setChoice = (
    next: { card: Card; way: number | null; say?: boolean } | null,
  ) => setChosen(next && { ...next, hand });
  const ways = myTurn && choice !== null ? capturesOf(view, choice.card) : null;
  const picked = ways !== null && choice !== null ? choice.card : null;
  // The way that is chosen. With one way or none there is nothing to
  // choose.
  const chosenWay = choice?.way ?? null;
  const way =
    ways === null
      ? null
      : ways.length <= 1
        ? 0
        : chosenWay !== null && chosenWay < ways.length
          ? chosenWay
          : null;
  // I may say "per shodam" with the play that is chosen now.
  const canStop =
    picked !== null &&
    ways !== null &&
    way !== null &&
    stopsWith(view, picked, ways[way] ?? []);
  const saying = canStop && choice?.say === true;
  const playChosen = () => {
    if (picked === null || ways === null || way === null) return;
    props.onPlay(picked, ways[way] ?? [], saying);
    setChosen(null);
    setSettled(hand);
    playedByMe();
  };
  // A second tap on the chosen card plays it, when there is nothing
  // more to choose: the card takes cards in one way, or it takes none.
  // With more ways I choose one first, and the tap picks none for me.
  // Where I may say "per shodam" with the play, only the button plays
  // it: the switch stands beside that button, and two quick taps would
  // pass the chance before I saw it.
  const tapPlays = ways !== null && ways.length <= 1 && !canStop;

  // A tap on the cloth beside my cards and the controls, or Escape,
  // puts the chosen card back.
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picked === null) return;
    const back = () => {
      setChosen(null);
      setSettled(hand);
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const kept = target?.closest(
        '.cb-ctl, .playing-card[aria-disabled="false"]',
      );
      if (kept && bottom.current?.contains(kept)) return;
      // A tap outside the cloth is about something else: the chat, a
      // reaction, the microphone, the settings. The card stays chosen.
      const cloth = bottom.current?.closest(".cloth");
      if (cloth && target && !cloth.contains(target)) return;
      back();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") back();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [picked, hand]);

  const counting =
    myTurn && props.secondsLeft !== null && props.secondsLeft <= countFrom;

  const seat = (side: "n" | "e" | "w") => {
    const gameSeat = seatAt(side, me, seats);
    // A table with two or three seats has no seat at some sides.
    if (gameSeat === null) return null;
    return (
      <Seat
        side={side}
        face={faceOf(gameSeat)}
        cards={view.cardCounts[gameSeat] ?? 0}
        turn={view.turn === gameSeat}
        hakem={false}
        note={view.dealer === gameSeat ? t("cb_dealer") : undefined}
        // Only at a table of four the player across is my partner.
        partner={hasSide(view) && seats === 4 && side === "n"}
        voice={props.voiceOf?.(gameSeat)}
      />
    );
  };

  /** What a play did, in a few words. A sur is named once it shows. */
  const said = (play: Play): string => {
    const mine = !watching && play.seat === me;
    const taken = play.captured.length;
    if (frame.live && play.sur === "scored") {
      return mine ? t("cb_surNow") : t("cb_surBy", nameOf(play.seat));
    }
    if (frame.live && play.sur === "cancelled") return t("cb_surOff");
    if (taken === 0) {
      return mine ? t("cb_youPut") : t("cb_putBy", nameOf(play.seat));
    }
    if (mine) return taken === 1 ? t("cb_youTook1") : t("cb_youTook", taken);
    return taken === 1
      ? t("cb_took1", nameOf(play.seat))
      : t("cb_took", nameOf(play.seat), taken);
  };
  /** The words for the side that won with the count, by its engine number. */
  const wonBy = (winner: number | null): string | null => {
    if (winner === null) return null;
    const index = sidesOf(view).findIndex((side) => side.side === winner);
    return words.won(index);
  };
  // The words are about a card I chose with a tap. A card the page
  // chose by itself changes no word: I did not tap yet.
  const line = nowLine(frame, touched !== null ? picked : null);
  let now: ReactNode = "";
  let hint: ReactNode = "";
  if (line.kind === "mine") {
    now = t("yourTurn");
    const name = line.picked && <CardName card={line.picked.card} />;
    hint = !line.picked ? (
      mayStop(view) ? (
        t("cb_psMay")
      ) : view.mustPlayOut ? (
        t("cb_outHint")
      ) : (
        t("cb_tap")
      )
    ) : line.picked.ways === 0 ? (
      <Filled text="cb_none" parts={[name]} />
    ) : line.picked.ways === 1 ? (
      <Filled text="cb_way1" parts={[name]} />
    ) : (
      <Filled text="cb_ways" parts={[name, num(line.picked.ways)]} />
    );
  } else if (line.kind === "other") {
    const turn = t("turnOf", nameOf(line.seat));
    now = line.last ? said(line.last) : turn;
    hint = autoPlayed ? t("autoPlayed") : line.last ? turn : "";
  } else if (line.last) {
    now = said(line.last);
  }

  const sur = surOf(frame);
  const { taking, last } = frame;
  const from = last && frame.fresh ? sideOf(last.seat, me, seats) : null;

  return (
    <TableCloth
      game="charbarg"
      corner={<DeckMark left={view.stockCount} />}
      top={seat("n")}
      west={seat("w")}
      east={seat("e")}
      middle={
        sur ? (
          <SurStamp
            play={sur}
            by={!watching && sur.seat === me ? null : nameOf(sur.seat)}
          />
        ) : (
          <TableCards
            cards={view.table}
            take={
              taking
                ? [...taking.captured, taking.card]
                : picked !== null && way !== null
                  ? (ways?.[way] ?? [])
                  : []
            }
            played={frame.fresh && from ? { card: frame.fresh, from } : null}
            takeTo={taking ? sideOf(taking.seat, me, seats) : null}
            wide={seats === 2}
          />
        )
      }
      slip={props.slip}
      mine={
        <MySeat
          face={faceOf(me)}
          tags={[
            standIn ? t("botYou") : !watching && t("you"),
            view.dealer === me && t("cb_dealer"),
          ].filter((tag) => tag !== false)}
          hakem={false}
          turn={frame.live && view.turn === me}
          countdown={counting ? props.secondsLeft : null}
          now={now}
          hint={hint}
        />
      }
      bottom={
        props.watchBrief ?? (
          <div className="cb-bottom" ref={bottom}>
            {picked !== null && ways !== null && (
              <PlayControls
                ways={ways}
                chosen={way}
                onChoose={(index) => setChoice({ card: picked, way: index })}
                onPlay={playChosen}
                stop={
                  canStop
                    ? {
                        on: saying,
                        onToggle: () =>
                          setChoice({ card: picked, way, say: !saying }),
                      }
                    : null
                }
              />
            )}
            {/* A card is not played with one tap. I choose it first. A
              second tap on it plays it, if nothing is left to choose. */}
            <Hand
              cards={view.hand}
              playable={myTurn ? view.hand : null}
              picked={myTurn ? picked : undefined}
              apart
              // Cards that are dealt now come in when their packet lands.
              cardClass={(card) =>
                dealtCard(frame.dealing, me, card)?.className
              }
              cardStyle={(card) => dealtCard(frame.dealing, me, card)?.style}
              onPlay={(card) => {
                if (card !== picked) setChoice({ card, way: null });
                else if (tapPlays) playChosen();
              }}
            />
          </div>
        )
      }
      scene={frame.dealing && <DealScene dealing={frame.dealing} viewer={me} />}
      layer={
        frame.stop ? (
          <CharbargStop
            // Each count has its own countdown.
            key={`${frame.stop.handNumber}:${frame.stop.card}`}
            stop={frame.stop}
            labels={labels}
            points={bySide(view, frame.stop.points)}
            score={bySide(view, frame.stop.score)}
            by={
              frame.stop.seat === me && !watching
                ? null
                : nameOf(frame.stop.seat)
            }
            won={wonBy(frame.stop.winner)}
            seconds={Math.ceil(STOP_MS / 1000)}
          />
        ) : count ? (
          <CharbargCount
            // A new hand gets a new countdown.
            key={count.hand.handNumber}
            count={count}
            labels={labels}
            points={bySide(view, count.hand.points)}
            score={bySide(view, count.hand.score)}
            takenBy={
              count.taken && !(count.taken.seat === me && !watching)
                ? nameOf(count.taken.seat)
                : null
            }
            seconds={Math.ceil(frame.holdMs / 1000)}
          />
        ) : (
          props.layer
        )
      }
    />
  );
}
