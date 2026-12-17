import type { Seat as GameSeat } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { PlayingCard } from "../../../ui/PlayingCard.tsx";
import { hokmSide, type DealStep } from "../hokmTable.ts";

/**
 * Finding the first Hakem: the cards dealt face up, each in front of its
 * seat. The newest card slides in. The ace that decides gets a saffron
 * outline.
 */
export function FirstHakemCards(props: { deal: DealStep; viewer: GameSeat }) {
  const { draws, done } = props.deal;
  const last = draws.length - 1;
  // A new card covers the older cards of its seat. Two cards for each
  // seat are enough to draw: the top one, and the one it slides over.
  const perSeat = new Map<GameSeat, number>();
  const shown = [...draws.entries()].reverse().filter(([, draw]) => {
    const count = perSeat.get(draw.seat) ?? 0;
    perSeat.set(draw.seat, count + 1);
    return count < 2;
  });
  return (
    <div className="trick trick--search">
      {shown.reverse().map(([index, draw]) => (
        <PlayingCard
          key={draw.card}
          card={draw.card}
          className={cx(
            "trick__card",
            `trick__card--${hokmSide(draw.seat, props.viewer)}`,
            index === last && "is-new",
            index === last && done && "is-first-ace",
          )}
          style={{ zIndex: index + 1 }}
        />
      ))}
    </div>
  );
}

/**
 * The words under the cloth while the first Hakem is found, in the place
 * of my hand: what happens, and at the end who the Hakem is.
 */
export function FirstHakemBrief(props: {
  deal: DealStep;
  /** The name of the Hakem. */
  hakem: string;
  /** I am the Hakem. */
  mine: boolean;
}) {
  const { t, dir } = useI18n();
  const { done } = props.deal;
  return (
    <div className="table-brief" dir={dir} role="status">
      <b>
        {done
          ? props.mine
            ? t("p_now")
            : t("d_done", props.hakem)
          : t("d_title")}
      </b>
      <p>
        {done
          ? props.mine
            ? t("d_doneTextYou")
            : t("d_doneText", props.hakem)
          : t("d_text")}
      </p>
    </div>
  );
}
