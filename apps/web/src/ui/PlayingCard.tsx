import type { Card, Suit } from "@charbarg/engine";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { useLayoutMode } from "../layout/LayoutMode.tsx";
import { useAutoPlay } from "./autoPlay.ts";
import { cx } from "./cx.ts";
import { handRows, HandLayoutContext, HandLiftContext } from "./handLayout.ts";
import { isRedSuit, SuitIcon } from "./Icon.tsx";

export function suitOf(card: Card): Suit {
  return card.charAt(1) as Suit;
}

/** The rank as printed on the card. Ranks are always Latin: A, K, Q, J, 10 to 2. */
export function rankText(card: Card): string {
  const rank = card.charAt(0);
  return rank === "T" ? "10" : rank;
}

function faceClass(card: Card): string {
  const rank = card.charAt(0);
  return cx(
    "playing-card",
    isRedSuit(suitOf(card)) && "playing-card--red",
    "JQK".includes(rank) && "playing-card--court",
    rank === "A" && "playing-card--ace",
    // The only rank with two signs: a large corner mark makes it narrower.
    rank === "T" && "playing-card--ten",
  );
}

/** What a screen reader says for a card: "K Clubs". */
function useCardName(): (card: Card) => string {
  const { t } = useI18n();
  return (card) => `${rankText(card)} ${t(`s_${suitOf(card)}`)}`;
}

/**
 * The name of a card inside a line of text: the rank and the suit mark,
 * such as "7♣". Ranks are Latin and the card reads left to right, also
 * in Persian. `colour` shows hearts and diamonds in red, for a line on
 * an ivory ground.
 */
export function CardName(props: { card: Card; colour?: boolean }) {
  const name = useCardName();
  const suit = suitOf(props.card);
  return (
    <bdi
      className={cx(
        "card-name",
        props.colour && isRedSuit(suit) && "card-name--red",
      )}
      dir="ltr"
      role="img"
      aria-label={name(props.card)}
    >
      {rankText(props.card)}
      <SuitIcon suit={suit} />
    </bdi>
  );
}

/** The drawing on a card: rank and suit in two corners, one large suit. */
function CardFace(props: { card: Card }) {
  const suit = suitOf(props.card);
  const index = (
    <>
      <b>{rankText(props.card)}</b>
      <SuitIcon suit={suit} />
    </>
  );
  return (
    <>
      <span className="playing-card__index">{index}</span>
      <span className="playing-card__pip">
        <SuitIcon suit={suit} />
      </span>
      <span className="playing-card__index playing-card__index--end">
        {index}
      </span>
    </>
  );
}

/**
 * A playing card, drawn in SVG and CSS. Its width is the CSS value `--w`.
 * Cards are never mirrored, also not in Persian.
 */
export function PlayingCard(props: {
  card: Card;
  className?: string;
  style?: CSSProperties;
}) {
  const name = useCardName();
  return (
    <span
      className={cx(faceClass(props.card), props.className)}
      style={props.style}
      role="img"
      aria-label={name(props.card)}
    >
      <CardFace card={props.card} />
    </span>
  );
}

/**
 * A card that lies face down, at full size: the deck, a hidden card.
 * Its width is the CSS value `--w`. Children lie on it, such as the
 * number of cards left in a deck.
 */
export function CardBack(props: {
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <span
      className={cx("playing-card playing-card--back", props.className)}
      style={props.style}
      aria-hidden={props.children === undefined ? true : undefined}
    >
      {props.children}
    </span>
  );
}

/**
 * My hand: a row of cards I can play from.
 *
 * `playable` holds the cards I may play now. The others get a
 * turquoise tint. No card is lifted before I touch it: the page never
 * points at a card. When it is not my turn, pass `null`: then no card
 * is marked and none can be played.
 *
 * A card is played with two taps, so a slip of the finger plays
 * nothing. The first tap lifts the card, with a saffron outline. A tap
 * on the lifted card plays it: `onPlay`. A tap on another card lifts
 * that one. A tap beside the cards on the cloth, or Escape, puts the
 * card back. A tap outside the cloth (the chat, a reaction) does not. Two
 * quick taps on one card play it at once. The keyboard works the same:
 * Enter lifts the card, Enter again plays it. The hand keeps the lifted
 * card itself, and forgets it when the hand changes or the turn is
 * over. `onLift` tells the game which card I lifted, for its words.
 *
 * When I can play exactly one card, the hand lifts it by itself: there
 * is nothing to choose, so one tap plays it. `onLift` does not tell
 * this, because I did not tap yet. A tap beside puts the card back, and
 * then it stays down in that turn until I tap it. With "Auto-play" on
 * in the settings, the hand also plays that card after a short wait,
 * and tells it with `onAuto`: see `autoPlay.ts`.
 *
 * In a game where a card is chosen and then played with a button,
 * `picked` is the card I chose: it looks the same. `onPlay` is then
 * every tap on a card, and the game decides what it means.
 *
 * To choose several cards, `picked` is a list: the cards to put down, or
 * the cards to change. Then a card I can tap is not lifted: only the
 * chosen cards are. A tap on a card is `onPlay`, and the game puts the
 * card into the list or takes it out.
 *
 * With `apart`, the cards never overlap, also on the phone. Use it for a
 * hand of four cards or fewer.
 *
 * The order of the cards is the order given. It does not change in Persian.
 *
 * A hand that is played with two taps lies in the layout the person
 * chose in the settings: see `handLayout.ts`. A hand to choose from
 * (`picked`) keeps the plain row, or the layout of its game.
 */
export function Hand(props: {
  cards: readonly Card[];
  playable: readonly Card[] | null;
  /**
   * The card I chose, in a game that asks to choose first. A list in a
   * game that asks to choose several.
   */
  picked?: Card | readonly Card[] | null;
  /** The cards lie side by side and never overlap. */
  apart?: boolean;
  /** What the row is, for screen readers. With it the row is a group. */
  label?: string;
  /** One more class for the row, for a layout of the game. */
  className?: string;
  /** One more class for a card, for a mark of the game. */
  cardClass?: (card: Card) => string | false | undefined;
  /** A style for a card, for a move of the game. */
  cardStyle?: (card: Card) => CSSProperties | undefined;
  onPlay: (card: Card) => void;
  /** The card I lifted with a tap, or `null`: see above. */
  onLift?: (card: Card | null) => void;
  /** The hand played my only card for me: see above. */
  onAuto?: (card: Card) => void;
}) {
  const { cards, playable, picked, onPlay, onLift, onAuto } = props;
  const name = useCardName();
  const several = typeof picked === "object" && picked !== null;
  // The game does not choose first: the hand asks for the second tap.
  const twoTaps = picked === undefined;
  // The layout the person chose. Only a hand that is played with two
  // taps takes it. Two rows are for the phone: on desktop that layout
  // is the plain row.
  const chosen = useContext(HandLayoutContext);
  const startLift = useContext(HandLiftContext);
  const phone = useLayoutMode() === "phone";
  const layout = !twoTaps || (chosen === "rows" && !phone) ? "row" : chosen;
  const rows = layout === "rows" ? handRows(cards) : null;
  const root = useRef<HTMLDivElement>(null);
  // The card that the first tap lifted, with the hand it was lifted
  // from. It counts only while that hand is the same and the card may
  // still be played: after my play, or a play the game made for me, the
  // hand is another one.
  const hand = cards.join(" ");
  const [lift, setLift] = useState<{ card: Card; hand: string } | null>(() =>
    startLift ? { card: startLift, hand } : null,
  );
  const tapped =
    twoTaps &&
    lift !== null &&
    lift.hand === hand &&
    playable !== null &&
    playable.includes(lift.card)
      ? lift.card
      : null;
  // The only card I can play: there is nothing to choose. The hand
  // lifts it by itself, until I put it back or it is played. `settled`
  // is the hand in which that happened.
  const only =
    twoTaps && playable !== null && playable.length === 1 ? playable[0]! : null;
  const [settled, setSettled] = useState<string | null>(null);
  const lifted = tapped ?? (settled === hand ? null : only);
  // With "Auto-play" on, the hand plays the only card after a short wait.
  const playedByMe = useAutoPlay(only, (card) => {
    setLift(null);
    setSettled(hand);
    onPlay(card);
    onAuto?.(card);
  });
  const isPicked = (card: Card) =>
    twoTaps
      ? card === lifted
      : several
        ? picked.includes(card)
        : card === picked;

  useEffect(() => {
    onLift?.(tapped);
  }, [tapped, onLift]);
  // A tap beside the cards I may play, or Escape, puts the card back.
  useEffect(() => {
    if (lifted === null) return;
    const back = () => {
      setLift(null);
      setSettled(hand);
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const card = target?.closest('.playing-card[aria-disabled="false"]');
      if (card && root.current?.contains(card)) return;
      // A tap outside the cloth is about something else: the chat, a
      // reaction, the microphone, the settings. The card stays lifted.
      const cloth = root.current?.closest(".cloth");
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
  }, [lifted, hand]);

  const tap = (card: Card) => {
    if (!twoTaps) return onPlay(card);
    if (card !== lifted) return setLift({ card, hand });
    setLift(null);
    setSettled(hand);
    playedByMe();
    onPlay(card);
  };
  // The place of a card in the hand: a fan turns each card by it.
  const placed = (at: number) =>
    layout === "fan" ? ({ "--i": at } as CSSProperties) : undefined;
  const slot = (card: Card, at: number) => {
    const ok = playable !== null && playable.includes(card);
    return (
      <span className="hand__slot" key={card} style={placed(at)}>
        <button
          type="button"
          className={cx(
            faceClass(card),
            playable !== null && (ok ? "is-ok" : "is-no"),
            isPicked(card) && "is-picked",
            props.cardClass?.(card),
          )}
          style={props.cardStyle?.(card)}
          aria-label={name(card)}
          aria-disabled={!ok}
          aria-pressed={
            twoTaps && playable === null ? undefined : isPicked(card)
          }
          onClick={() => {
            if (ok) tap(card);
          }}
        >
          <CardFace card={card} />
        </button>
      </span>
    );
  };
  // The number of cards in a row: the styles of a layout work out from
  // it how much of a card shows.
  const counted = (count: number) => ({ "--n": count }) as CSSProperties;
  const oneRow = layout === "big" || layout === "fan";
  return (
    <div
      ref={root}
      className={cx(
        "hand",
        props.apart && "hand--apart",
        several && "hand--choose",
        layout !== "row" && `hand--${layout}`,
        props.className,
      )}
      style={oneRow ? counted(cards.length) : undefined}
      role={props.label ? "group" : undefined}
      aria-label={props.label}
    >
      {rows
        ? rows.map((row, at) => (
            <div className="hand__row" key={at} style={counted(row.length)}>
              {row.map(slot)}
            </div>
          ))
        : cards.map(slot)}
    </div>
  );
}

/** The cards another player holds, as small card backs. */
export function CardBacks(props: { count: number }) {
  return (
    <span className="card-backs" aria-hidden="true">
      {Array.from({ length: props.count }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
