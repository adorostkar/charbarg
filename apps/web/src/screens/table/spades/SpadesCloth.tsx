import {
  SPADES_SEATS,
  suitOf,
  teamOf,
  type Card,
  type Seat as GameSeat,
  type SpadesAction,
} from "@charbarg/engine";
import { useCountdownFrom } from "../tableTimes.tsx";
import { useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { sounds } from "../../../sound/sounds.ts";
import { cx } from "../../../ui/cx.ts";
import { useAutoPlayNote } from "../../../ui/autoPlay.ts";
import { Hand, PlayingCard } from "../../../ui/PlayingCard.tsx";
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
import {
  BidControls,
  BidsPad,
  BlindControls,
  FaceDownHand,
  SpadeMark,
  useBidText,
} from "./SpadesBidding.tsx";
import { SpadesHandEnd } from "./SpadesHandEnd.tsx";
import {
  bidChoices,
  ourTeam,
  playableCards,
  viewerSeat,
  type SpadesFrame,
} from "./spadesTable.ts";

/**
 * The cloth of the Spades table while a game is in play: the spade mark,
 * the three other seats with their bids and tricks, what lies in the
 * middle (the bids, the words of a moment, or the trick), my own row with
 * the turn line, the controls of my bid, and my hand.
 *
 * It draws one picture (`frame`). It knows nothing about the server.
 */
export function SpadesCloth(props: {
  frame: SpadesFrame;
  /** Who sits at a game seat now: a person, or a bot that plays on. */
  faceOf: (seat: GameSeat) => SeatFace;
  /**
   * The player of a game seat, for the bids and a result: the person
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
  onAction: (action: SpadesAction) => void;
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
  const watching = view.viewer === "spectator";
  const standIn = watching ? (props.standIn ?? null) : null;
  const me = viewerSeat(view, standIn ?? 0);
  const mine = (seat: GameSeat | null) => !watching && seat === me;
  const myTurn = frame.live && mine(view.turn);
  // The sounds of this picture: a card that is played, a trick that is
  // taken.
  useFrameSounds(frame, () => {
    if (frame.fresh) playCardSound();
    if (frame.wonBy !== null) sounds.play("take", TRICK_TAKE.atMs);
  });
  useTurnSound(myTurn);
  const take = trickTake(
    frame.wonBy === null ? null : sideOf(frame.wonBy, me, SPADES_SEATS),
  );
  const counting =
    myTurn && props.secondsLeft !== null && props.secondsLeft <= countFrom;
  const nameOf = (seat: GameSeat) => faceOf(seat).name;
  const playerOf = props.nameOf ?? nameOf;
  /** In a list the players read, my own row says "You". */
  const whoOf = (seat: GameSeat) => (mine(seat) ? t("you") : playerOf(seat));
  /** In the pad of the bids, so does the row of a person whose seat a bot holds. */
  const rowOf = (seat: GameSeat) =>
    seat === me && standIn !== null ? t("you") : whoOf(seat);

  const bidding = view.phase === "bidding";
  const playing = view.phase === "play";
  // My cards lie face down until I look at them or bid Blind Nil.
  const faceDown = !watching && bidding && view.looked[me] === false;
  const choices = bidChoices(view);

  /** The small line of a seat: its bid, and in play the tricks it won. */
  const noteOf = (seat: GameSeat) => {
    const bid = view.bids[seat] ?? null;
    if (bid === null) return undefined;
    const won = view.tricksWon[seat] ?? 0;
    if (typeof bid !== "number") {
      return playing ? t("sp_nilWon", bidText(bid), won) : bidText(bid);
    }
    return playing ? t("sp_won", won, bid) : t("sp_bidTag", bid);
  };

  const seat = (side: "n" | "e" | "w") => {
    const gameSeat = seatAt(side, me, SPADES_SEATS) ?? me;
    return (
      <Seat
        side={side}
        face={faceOf(gameSeat)}
        cards={view.cardCounts[gameSeat] ?? 0}
        turn={view.turn === gameSeat}
        hakem={false}
        note={noteOf(gameSeat)}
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
    const { turn } = view;
    if (turn === null) return { now: "", hint: "" };
    if (bidding) {
      if (mine(turn)) {
        if (faceDown) return { now: t("sp_yourBid"), hint: t("sp_blindNow") };
        const partner = (me + 2) % SPADES_SEATS;
        const theirs = view.bids[partner] ?? null;
        return {
          now: t("sp_yourBid"),
          hint:
            theirs === null
              ? t("sp_ask")
              : t("sp_mate", nameOf(partner), bidText(theirs)),
        };
      }
      // Another seat bids. The first line says my own bid, if I made it.
      const waiting = t("sp_biddingOf", nameOf(turn));
      const myBid = watching ? null : (view.bids[me] ?? null);
      if (myBid === null) {
        return { now: waiting, hint: faceDown ? t("sp_blindNow") : "" };
      }
      return {
        now:
          myBid === "blindNil"
            ? t("sp_youBlind")
            : typeof myBid === "number"
              ? t("sp_bidTag", myBid)
              : bidText(myBid),
        hint: waiting,
      };
    }
    if (!mine(turn)) return { now: t("turnOf", nameOf(turn)), hint: "" };
    const lead = view.trick[0];
    if (!lead) {
      // A spade may not be led before spades are broken, if I have a choice.
      const barred = playableCards(view).length < view.hand.length;
      return {
        now: t("sh_leadNow"),
        hint: t(barred ? "sp_leadNo" : "leadAny"),
      };
    }
    const led = suitOf(lead.card);
    const canFollow = view.hand.some((card) => suitOf(card) === led);
    return {
      now: t("yourTurn"),
      hint: t(canFollow ? "follow" : "anyCard", t(`s_${led}`)),
    };
  };
  const { now, hint } = line();

  const middle = () => {
    if (bidding && myTurn && faceDown) {
      const we = ourTeam(view);
      const behind = view.score[we === 0 ? 1 : 0] - view.score[we];
      return (
        <div className="table-stage" dir={dir}>
          <b>{t("sp_blindT", behind)}</b>
          <span>{t("sp_blindText")}</span>
        </div>
      );
    }
    if (bidding) return <BidsPad view={view} nameOf={rowOf} />;
    return (
      <div className={cx("trick", take.className)} style={take.style}>
        {view.trick.map((play, index) => (
          <PlayingCard
            key={play.card}
            card={play.card}
            className={cx(
              "trick__card",
              `trick__card--${sideOf(play.seat, me, SPADES_SEATS)}`,
              frame.fresh && index === view.trick.length - 1 && "is-new",
              frame.wonBy === play.seat && "is-won",
            )}
          />
        ))}
      </div>
    );
  };

  const bid = (amount: Parameters<typeof bidText>[0]) =>
    props.onAction({ type: "bid", bid: amount });
  const bottom = () => {
    if (watching && props.watchBrief) return props.watchBrief;
    return (
      <>
        {myTurn && bidding && choices.look && (
          <BlindControls
            onLook={() => props.onAction({ type: "look" })}
            onBlindNil={() => bid("blindNil")}
          />
        )}
        {myTurn && bidding && !choices.look && (
          <BidControls
            // A new hand starts again from the count of its own cards.
            key={view.handNumber}
            choices={choices}
            onBid={bid}
          />
        )}
        {faceDown ? (
          <FaceDownHand count={view.cardCounts[me] ?? 0} />
        ) : (
          <Hand
            cards={sortHand(view.hand)}
            playable={myTurn && playing ? playableCards(view) : null}
            onPlay={(card) => props.onAction({ type: "playCard", card })}
            onLift={setLifted}
            onAuto={tellAutoPlay}
            // Cards that are dealt now come in packet by packet.
            cardClass={(card) => dealtCard(frame.dealing, me, card)?.className}
            cardStyle={(card) => dealtCard(frame.dealing, me, card)?.style}
          />
        )}
      </>
    );
  };

  const ended = frame.handEnded;
  const myNote = noteOf(me);
  return (
    <TableCloth
      game="spades"
      corner={playing && <SpadeMark broken={view.spadesBroken} />}
      top={seat("n")}
      west={seat("w")}
      east={seat("e")}
      middle={middle()}
      slip={props.slip}
      mine={
        <MySeat
          face={faceOf(me)}
          tags={[
            standIn !== null ? t("botYou") : watching ? undefined : t("you"),
            myNote,
          ].filter((one) => one !== undefined)}
          hakem={false}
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
          <SpadesHandEnd
            hand={ended}
            we={teamOf(me)}
            words={props.words}
            whoOf={whoOf}
            seconds={Math.ceil(frame.holdMs / 1000)}
          />
        ) : (
          props.layer
        )
      }
    />
  );
}
