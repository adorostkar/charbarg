import type { Card } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import {
  CardBack,
  CardName,
  PlayingCard,
  rankText,
  suitOf,
} from "../../../ui/PlayingCard.tsx";
import type { Side } from "../common.ts";
import { CAPTURE_TAKE, takeStyle } from "../motion.ts";
import type { Play } from "./charbargTable.ts";

/** What a screen reader says for a card: "K Clubs". */
function useCardLabel(): (card: Card) => string {
  const { t } = useI18n();
  return (card) => `${rankText(card)} ${t(`s_${suitOf(card)}`)}`;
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
  /**
   * A capture: after a look, the marked cards slide to the player on
   * this side, who took them.
   */
  takeTo?: Side | null;
  /** A table with no side seats has room for five cards in a row. */
  wide: boolean;
}) {
  const { t } = useI18n();
  const { played, takeTo } = props;
  return (
    <div
      className={cx(
        "cb-table",
        props.wide && "cb-table--wide",
        takeTo && `cb-table--to-${takeTo}`,
      )}
      style={takeTo ? takeStyle(CAPTURE_TAKE) : undefined}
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
 *   No way is chosen until I choose one, and the main button waits.
 */
export function PlayControls(props: {
  /** The groups of table cards the chosen card can take. */
  ways: readonly (readonly Card[])[];
  /** The way that is chosen now. `null`: I did not choose one yet. */
  chosen: number | null;
  onChoose: (way: number) => void;
  onPlay: () => void;
  /**
   * I may say "per shodam" with this play. Then the controls have a
   * second choice. It is a switch, not a play: I turn it on, read what
   * it does, and play the card with the main button. So one tap by
   * mistake stops nothing.
   */
  stop?: { on: boolean; onToggle: () => void } | null;
}) {
  const { t, dir } = useI18n();
  const label = useCardLabel();
  const { ways, stop } = props;
  const waiting = props.chosen === null;
  const take = props.chosen === null ? [] : (ways[props.chosen] ?? []);
  const what = waiting
    ? t("cb_pick")
    : ways.length === 0
      ? t("cb_put")
      : take.length === 1
        ? t("cb_take1")
        : t("cb_takeN", take.length);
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
      {stop?.on && (
        <p className="cb-ctl__stop" role="status">
          {t("cb_psText")}
        </p>
      )}
      <div className="cb-ctl__row">
        <Button kind="main" busy={waiting} onClick={props.onPlay}>
          {stop?.on ? t("cb_psAnd", what) : what}
        </Button>
        {stop && (
          <Button
            className="cb-ctl__say"
            aria-pressed={stop.on}
            onClick={stop.onToggle}
          >
            {t("cb_psSay")}
          </Button>
        )}
      </div>
    </div>
  );
}
