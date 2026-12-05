import type { Card } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { PlayingCard } from "../../../ui/PlayingCard.tsx";
import { ClothControls, ControlRow } from "../bidding/Controls.tsx";
import { cardPoints } from "./shelemTable.ts";

/**
 * My 16 cards while I must put 4 down. A tap on a card chooses it, a
 * second tap puts it back. A chosen card is lifted and has a saffron
 * outline. A card that came from the 4 cards has a saffron bar.
 * On the phone the cards lie in two rows.
 */
export function DiscardHand(props: {
  cards: readonly Card[];
  chosen: readonly Card[];
  /** The cards that came from the 4 cards. */
  widow: readonly Card[];
  onToggle: (card: Card) => void;
}) {
  return (
    <div className="hand hand--two-rows">
      {props.cards.map((card) => {
        const chosen = props.chosen.includes(card);
        return (
          <span className="hand__slot" key={card}>
            <button
              type="button"
              className={cx(
                "hand__pick",
                chosen && "is-chosen",
                props.widow.includes(card) && "is-widow",
              )}
              aria-pressed={chosen}
              onClick={() => props.onToggle(card)}
            >
              <PlayingCard card={card} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

/**
 * The button that puts the chosen cards down, and under it what the
 * saffron bar means and what the chosen cards are worth.
 */
export function DiscardControls(props: {
  /** How many cards must go down. */
  count: number;
  chosen: readonly Card[];
  onPutDown: () => void;
}) {
  const { t } = useI18n();
  const { chosen } = props;
  return (
    <ClothControls>
      <ControlRow>
        <Button
          kind="main"
          busy={chosen.length !== props.count}
          onClick={props.onPutDown}
        >
          {t("sh_wGo")}
        </Button>
      </ControlRow>
      <p>
        <span className="widow-key" />
        {t("sh_wKey")}
        {chosen.length > 0 && ` · ${t("sh_wPts", cardPoints(chosen))}`}
      </p>
    </ClothControls>
  );
}
