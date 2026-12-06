import type { Card, Suit } from "@charbarg/engine";
import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";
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
 * In a game where a card is first chosen and then played, `picked` is
 * the card I chose: it is lifted with a saffron outline. `onPlay` is
 * then a tap on a card, and the game decides what it means.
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
  onPlay: (card: Card) => void;
}) {
  const { cards, playable, picked, onPlay } = props;
  const name = useCardName();
  const several = typeof picked === "object" && picked !== null;
  const isPicked = (card: Card) =>
    several ? picked.includes(card) : card === picked;
  return (
    <div
      className={cx(
        "hand",
        props.apart && "hand--apart",
        several && "hand--choose",
        props.className,
      )}
      role={props.label ? "group" : undefined}
      aria-label={props.label}
    >
      {cards.map((card) => {
        const ok = playable !== null && playable.includes(card);
        return (
          <span className="hand__slot" key={card}>
            <button
              type="button"
              className={cx(
                faceClass(card),
                playable !== null && (ok ? "is-ok" : "is-no"),
                isPicked(card) && "is-picked",
                props.cardClass?.(card),
              )}
              aria-label={name(card)}
              aria-disabled={!ok}
              aria-pressed={picked === undefined ? undefined : isPicked(card)}
              onClick={() => {
                if (ok) onPlay(card);
              }}
            >
              <CardFace card={card} />
            </button>
          </span>
        );
      })}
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
