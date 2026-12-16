import {
  isShelemLastCall,
  SHELEM_SEATS,
  suitOf,
  type Card,
  type Seat as GameSeat,
  type ShelemAction,
} from "@charbarg/engine";
import { useCountdownFrom } from "../tableTimes.tsx";
import { useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { sounds } from "../../../sound/sounds.ts";
import { cx } from "../../../ui/cx.ts";
import { useAutoPlayNote } from "../../../ui/autoPlay.ts";
import { Hand, PlayingCard } from "../../../ui/PlayingCard.tsx";
import { TrumpMark } from "../../../ui/SeatMark.tsx";
import { TrumpScene } from "../moments/TrumpScene.tsx";
import { seatAt, sideOf, sortHand } from "../common.ts";
import {
  playCardSound,
  trickTake,
  TRICK_TAKE,
  useFrameSounds,
  useTurnSound,
} from "../motion.ts";
import { MySeat, Seat } from "../Seat.tsx";
import type { SeatFace } from "../seats.ts";
import type { TeamWords } from "../teams.ts";
import { TableCloth } from "../TableCloth.tsx";
import { dealtCard } from "../deal.ts";
import { DealScene } from "../moments/DealScene.tsx";
import { BidControls, BiddingPad, useBidText } from "./ShelemBidding.tsx";
import { ShelemHandEnd } from "./ShelemHandEnd.tsx";
import {
  bidChoices,
  discardChoice,
  highestCall,
  ourTeam,
  playableCards,
  trickWorth,
  viewerSeat,
  widowCards,
  type ShelemFrame,
} from "./shelemTable.ts";
import { DiscardControls } from "./ShelemWidow.tsx";

/**
 * The cloth of the Shelem table while a game is in play: the trump mark,
 * the three other seats, what lies in the middle (the bidding, the words
 * of a moment, or the trick), my own row with the turn line, the controls
 * of my call, and my hand.
 *
 * It draws one picture (`frame`). It knows nothing about the server.
 */
export function ShelemCloth(props: {
  frame: ShelemFrame;
  /** Who sits at a game seat now: a person, or a bot that plays on. */
  faceOf: (seat: GameSeat) => SeatFace;
  /**
   * The player of a game seat, for the bidding and a result: the person
   * who started the game in it. Without it: who sits there now.
   */
  nameOf?: (seat: GameSeat) => string;
  /** How the two teams are named on this page. */
  words: TeamWords;
  /** What a person who watches gets in the place of a hand. */
  watchBrief?: ReactNode;
  /**
   * The game seat where a bot plays for me, if I watch for that reason.
   * The cloth is drawn from it, with the bot at the bottom, "for you".
   */
  standIn?: GameSeat | null;
  /** Seconds left of my turn, or `null` when the table has no timer. */
  secondsLeft: number | null;
  /** The speaker mark of the player at a game seat, if the table has voice. */
  voiceOf?: (seat: GameSeat) => ReactNode;
  onAction: (action: ShelemAction) => void;
  /** News about the people at the table: a slip on the cloth. */
  slip?: ReactNode;
  /** A layer over the cloth, such as the end of the match. */
  layer?: ReactNode;
}) {
  const { t, dir } = useI18n();
  // The card I lifted with a first tap: the hand tells it.
  const [lifted, setLifted] = useState<Card | null>(null);
  // The page played my only card for me: a line says so for a moment.
  const [autoPlayed, tellAutoPlay] = useAutoPlayNote();
  // With no turn timer the countdown starts later: see `tableTimes.tsx`.
  const countFrom = useCountdownFrom();
  const bidText = useBidText();
  const { frame, faceOf } = props;
  const { view } = frame;
  // The trump was just made: the scene that shows it to everyone.
  const scene = frame.trumpScene ?? null;
  const watching = view.viewer === "spectator";
  const standIn = watching ? (props.standIn ?? null) : null;
  const me = viewerSeat(view, standIn ?? 0);
  const mine = (seat: GameSeat | null) => !watching && seat === me;
  const myTurn = frame.live && mine(view.turn);
  // The sounds of this picture: a card that is played, a trick that is
  // taken, the trump that is named.
  useFrameSounds(frame, () => {
    if (frame.fresh) playCardSound();
    if (frame.wonBy !== null) sounds.play("take", TRICK_TAKE.atMs);
    if (frame.trumpScene?.stage === "shown") sounds.play("slap");
  });
  useTurnSound(myTurn);
  const take = trickTake(
    frame.wonBy === null ? null : sideOf(frame.wonBy, me, SHELEM_SEATS),
  );
  const counting =
    myTurn && props.secondsLeft !== null && props.secondsLeft <= countFrom;
  const nameOf = (seat: GameSeat) => faceOf(seat).name;
  const playerOf = props.nameOf ?? nameOf;
  /** In a list the players read, my own row says "You". */
  // So does the row of a person whose seat a bot holds.
  const whoOf = (seat: GameSeat) =>
    seat === me && (!watching || standIn !== null) ? t("you") : playerOf(seat);

  // The cards I chose to put down, for the hand they were chosen in.
  const [picked, setPicked] = useState<{ hand: number; cards: Card[] }>({
    hand: 0,
    cards: [],
  });
  const putDown = myTurn ? discardChoice(view) : null;
  const chosen =
    putDown && picked.hand === view.handNumber
      ? picked.cards.filter((card) => putDown.from.includes(card))
      : [];
  const toggle = (card: Card) => {
    if (!putDown) return;
    const cards = chosen.includes(card)
      ? chosen.filter((one) => one !== card)
      : chosen.length < putDown.count
        ? [...chosen, card]
        : chosen;
    setPicked({ hand: view.handNumber, cards });
  };

  const { declarer, bid } = view;
  const bidding = view.phase === "bidding";
  // The gold tag of the declarer says the bid.
  const tag =
    bid === null
      ? undefined
      : typeof bid === "number"
        ? t("sh_tag", bid)
        : bidText(bid);
  const dealerNote = (gameSeat: GameSeat) =>
    bidding && view.dealer === gameSeat ? t("dealerTag") : undefined;

  const seat = (side: "n" | "e" | "w") => {
    const gameSeat = seatAt(side, me, SHELEM_SEATS) ?? me;
    return (
      <Seat
        side={side}
        face={faceOf(gameSeat)}
        cards={view.cardCounts[gameSeat] ?? 0}
        turn={view.turn === gameSeat}
        hakem={declarer === gameSeat}
        tag={tag}
        note={dealerNote(gameSeat)}
        partner={(!watching || standIn !== null) && side === "n"}
        voice={props.voiceOf?.(gameSeat)}
      />
    );
  };

  /** The line beside my name: what happens now, and what I must do. */
  const line = (): { now: string; hint: string } => {
    if (frame.wonBy !== null) {
      return {
        now: mine(frame.wonBy) ? t("youTake") : t("takes", nameOf(frame.wonBy)),
        hint: "",
      };
    }
    // Nobody bid: nobody calls while the page says so.
    if (frame.allPassed) return { now: t("sh_allT"), hint: t("sh_allHint") };
    const { turn } = view;
    if (turn === null) return { now: "", hint: "" };
    if (bidding) {
      const high = highestCall(view);
      return {
        now: myTurn ? t("sh_yourCall") : t("sh_callOf", nameOf(turn)),
        hint: !high
          ? // Nobody has bid, and I call last: what my own pass would do.
            myTurn && isShelemLastCall(view.bidding)
            ? t("sh_lastCall")
            : ""
          : mine(high.seat)
            ? t("sh_highYou", bidText(high.bid))
            : t("sh_high", bidText(high.bid), nameOf(high.seat)),
      };
    }
    if (view.phase === "discard") {
      return mine(turn)
        ? { now: t("sh_wNow"), hint: t("sh_wCount", chosen.length) }
        : { now: t("sh_wOtherNow", nameOf(turn)), hint: "" };
    }
    if (!mine(turn)) return { now: t("turnOf", nameOf(turn)), hint: "" };
    if (view.trump === null) {
      return { now: t("sh_leadNow"), hint: t("sh_leadSub") };
    }
    const lead = view.trick[0];
    if (!lead) return { now: t("yourTurn"), hint: t("leadAny") };
    const led = suitOf(lead.card);
    const canFollow = view.hand.some((card) => suitOf(card) === led);
    return {
      now: t("yourTurn"),
      hint: t(canFollow ? "follow" : "anyCard", t(`s_${led}`)),
    };
  };
  const { now, hint } = line();

  const stage = (title: string, text: string) => (
    <div className="table-stage" dir={dir}>
      <b>{title}</b>
      <span>{text}</span>
    </div>
  );
  const middle = () => {
    // Nobody bid. The pad showed the passes: now the words.
    if (frame.allPassed === "note") {
      return stage(t("sh_allT"), t("sh_allText"));
    }
    if (bidding) return <BiddingPad view={view} nameOf={whoOf} />;
    if (view.phase === "discard" && declarer !== null && bid !== null) {
      return mine(declarer)
        ? stage(t("sh_wTitle", bidText(bid)), t("sh_wText"))
        : stage(
            t("sh_wOtherTitle", nameOf(declarer), bidText(bid)),
            t("sh_wOtherText", nameOf(declarer)),
          );
    }
    // Before the first card of the hand: no suit is trump yet.
    if (
      view.phase === "play" &&
      view.trump === null &&
      view.turn !== null &&
      !frame.handEnded
    ) {
      return stage(
        t("sh_leadT"),
        mine(view.turn)
          ? t("sh_leadText")
          : t("sh_leadOtherText", nameOf(view.turn)),
      );
    }
    return (
      <div className="trick-col">
        <div className={cx("trick", take.className)} style={take.style}>
          {view.trick.map((play, index) => (
            <PlayingCard
              key={play.card}
              card={play.card}
              className={cx(
                "trick__card",
                `trick__card--${sideOf(play.seat, me, SHELEM_SEATS)}`,
                frame.fresh && index === view.trick.length - 1 && "is-new",
                frame.wonBy === play.seat && "is-won",
              )}
            />
          ))}
        </div>
        {view.trick.length > 0 && (
          <span className="trick-note" dir={dir}>
            {t("sh_trick", trickWorth(view.trick))}
          </span>
        )}
      </div>
    );
  };

  const hand = sortHand(view.hand);
  const bottom = () => {
    if (watching && props.watchBrief) return props.watchBrief;
    if (putDown) {
      return (
        <>
          <DiscardControls
            count={putDown.count}
            chosen={chosen}
            onPutDown={() => props.onAction({ type: "discard", cards: chosen })}
          />
          {/* My 16 cards: a tap chooses a card, a second tap puts it
              back. A card that came from the 4 cards has a saffron bar.
              On the phone the cards lie in two rows. */}
          <Hand
            className="hand--two-rows"
            cards={hand}
            playable={hand}
            picked={chosen}
            cardClass={(card) => widowCards(view).includes(card) && "is-widow"}
            onPlay={toggle}
          />
        </>
      );
    }
    return (
      <>
        {myTurn && bidding && (
          <BidControls
            // A new turn starts again from the lowest bid.
            key={view.bidding.length}
            choices={bidChoices(view)}
            onBid={(points) => props.onAction({ type: "bid", bid: points })}
            onPass={() => props.onAction({ type: "pass" })}
          />
        )}
        <Hand
          cards={hand}
          playable={
            myTurn && view.phase === "play" ? playableCards(view) : null
          }
          onPlay={(card) => props.onAction({ type: "playCard", card })}
          onLift={setLifted}
          onAuto={tellAutoPlay}
          // Cards that are dealt now come in packet by packet.
          cardClass={(card) => dealtCard(frame.dealing, me, card)?.className}
          cardStyle={(card) => dealtCard(frame.dealing, me, card)?.style}
        />
      </>
    );
  };

  const ended = frame.handEnded;
  return (
    <TableCloth
      game="shelem"
      corner={
        scene ? (
          <TrumpScene
            step={{
              suit: scene.suit,
              stage: scene.stage,
              by: mine(scene.seat)
                ? t("ts_firstYou")
                : t("ts_first", nameOf(scene.seat)),
            }}
          />
        ) : (
          view.trump && <TrumpMark suit={view.trump} />
        )
      }
      top={seat("n")}
      west={seat("w")}
      east={seat("e")}
      middle={middle()}
      slip={props.slip}
      mine={
        <MySeat
          face={faceOf(me)}
          tags={
            standIn !== null
              ? [t("botYou")]
              : watching
                ? []
                : [t("you"), dealerNote(me)].filter((one) => one !== undefined)
          }
          hakem={declarer === me}
          tag={tag}
          // For a person who watches, this is the seat of another player.
          turn={watching ? frame.live && view.turn === me : myTurn}
          countdown={counting ? props.secondsLeft : null}
          now={now}
          hint={
            lifted !== null
              ? t("tapAgain")
              : autoPlayed && !myTurn
                ? t("autoPlayed")
                : hint
          }
        />
      }
      bottom={bottom()}
      scene={frame.dealing && <DealScene dealing={frame.dealing} viewer={me} />}
      layer={
        ended ? (
          <ShelemHandEnd
            hand={ended}
            we={ourTeam(view, me)}
            words={props.words}
            declarer={{
              name: playerOf(ended.declarer),
              mine: mine(ended.declarer),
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
