import type { Card } from "@charbarg/engine";
import { Fragment, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import type { MessageKey } from "../../../i18n/messages.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { isRedSuit, SuitIcon } from "../../../ui/Icon.tsx";
import {
  CardBack,
  PlayingCard,
  rankText,
  suitOf,
} from "../../../ui/PlayingCard.tsx";
import type { Side } from "../common.ts";
import type { Play } from "./charbargTable.ts";

/** What a screen reader says for a card: "K Clubs". */
function useCardLabel(): (card: Card) => string {
  const { t } = useI18n();
  return (card) => `${rankText(card)} ${t(`s_${suitOf(card)}`)}`;
}

/**
 * The name of a card inside a line of text: the rank and the suit mark.
 * Ranks are Latin and the card reads left to right, also in Persian.
 * `colour` shows hearts and diamonds in red, on an ivory ground.
 */
export function CardName(props: { card: Card; colour?: boolean }) {
  const label = useCardLabel();
  const suit = suitOf(props.card);
  return (
    <bdi
      className={cx(
        "cb-card-name",
        props.colour && isRedSuit(suit) && "cb-card-name--red",
      )}
      dir="ltr"
      role="img"
      aria-label={label(props.card)}
    >
      {rankText(props.card)}
      <SuitIcon suit={suit} />
    </bdi>
  );
}

/**
 * A text of the messages with parts of the page in its places: the
 * text for `key`, where `{0}`, `{1}` and so on are filled with `parts`.
 */
export function Filled(props: { text: MessageKey; parts: ReactNode[] }) {
  const { t } = useI18n();
  // Marks that no text holds stand in for the places, then the text is
  // cut at them.
  const marks = props.parts.map((_, index) => `\uE000${index}\uE001`);
  const pieces = t(props.text, ...marks).split(/\uE000(\d+)\uE001/);
  return (
    <>
      {pieces.map((piece, index) => (
        <Fragment key={index}>
          {index % 2 === 0 ? piece : props.parts[Number(piece)]}
        </Fragment>
      ))}
    </>
  );
}

/**
 * The deck in the corner of the cloth, with the number of cards that are
 * not dealt yet. In the last round the deck is empty: a dashed place.
 */
export function DeckMark(props: { left: number }) {
  const { t, num, dir } = useI18n();
  const { left } = props;
  return (
    <div
      className="trump cb-deck"
      dir={dir}
      role="img"
      aria-label={left > 0 ? t("cb_deckA", left) : t("cb_lastA")}
    >
      {left > 0 ? (
        <CardBack>
          <b>{num(left)}</b>
        </CardBack>
      ) : (
        <span className="playing-card cb-deck__none" />
      )}
      <span className="label">{t(left > 0 ? "cb_deck" : "cb_last")}</span>
    </div>
  );
}

/**
 * The cards that lie face up on the table, in the order they came.
 *
 * `take` are the cards that the chosen card of my hand will take, or
 * that a played card takes right now: they are marked. `played` is the
 * card that was just put down, with the side it came from.
 */
export function TableCards(props: {
  cards: readonly Card[];
  take: readonly Card[];
  played: { card: Card; from: Side } | null;
  /** A table with no side seats has room for five cards in a row. */
  wide: boolean;
}) {
  const { t } = useI18n();
  const { played } = props;
  return (
    <div
      className={cx("cb-table", props.wide && "cb-table--wide")}
      role="group"
      aria-label={t("cb_tableA")}
    >
      {props.cards.map((card) => (
        <PlayingCard
          key={card}
          card={card}
          className={cx(
            props.take.includes(card) && "is-take",
            played?.card === card && `is-new is-new--${played.from}`,
          )}
        />
      ))}
    </div>
  );
}

/**
 * A sur, stamped on the empty table, with one line that says what it
 * means. A sur that only takes away a sur of another side says so.
 */
export function SurStamp(props: {
  play: Play;
  /** The name of the player who cleared the table, or `null` for me. */
  by: string | null;
}) {
  const { t, dir } = useI18n();
  const scored = props.play.sur === "scored";
  const { by } = props;
  return (
    <div
      className={cx("cb-sur", !scored && "cb-sur--off")}
      dir={dir}
      role="status"
    >
      <b>{t(scored ? "cb_sur" : "cb_surOff")}</b>
      <span>
        {by === null
          ? t(scored ? "cb_surText" : "cb_surOffText")
          : t(scored ? "cb_surTextBy" : "cb_surOffTextBy", by)}
      </span>
    </div>
  );
}

/**
 * The controls for the card I chose, between my name and my cards.
 * - It takes nothing: a line that says so, and "Put it on the table".
 * - It takes cards in one way: "Take 2 cards".
 * - It takes cards in more ways: one button for each way, then the same.
 */
export function PlayControls(props: {
  /** The groups of table cards the chosen card can take. */
  ways: readonly (readonly Card[])[];
  /** The way that is chosen now. */
  chosen: number;
  onChoose: (way: number) => void;
  onPlay: () => void;
}) {
  const { t, dir } = useI18n();
  const label = useCardLabel();
  const { ways } = props;
  const take = ways[props.chosen] ?? [];
  return (
    <div className="cb-ctl" dir={dir}>
      {ways.length === 0 && <p>{t("cb_stays")}</p>}
      {ways.length > 1 && (
        <div className="cb-ctl__ways" role="group" aria-label={t("cb_pick")}>
          {ways.map((way, index) => (
            <Button
              key={way.join()}
              aria-pressed={index === props.chosen}
              aria-label={way.map(label).join(t("sep"))}
              onClick={() => props.onChoose(index)}
            >
              {way.map((card) => (
                <CardName
                  key={card}
                  card={card}
                  colour={index !== props.chosen}
                />
              ))}
            </Button>
          ))}
        </div>
      )}
      <div className="cb-ctl__row">
        <Button kind="main" onClick={props.onPlay}>
          {ways.length === 0
            ? t("cb_put")
            : take.length === 1
              ? t("cb_take1")
              : t("cb_takeN", take.length)}
        </Button>
      </div>
    </div>
  );
}
