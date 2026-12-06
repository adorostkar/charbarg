import type { Suit } from "@charbarg/engine";
import { TRUMP_SCENE } from "@charbarg/protocol";
import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import { isRedSuit, SuitIcon } from "../../../ui/Icon.tsx";
import { TrumpMark } from "../../../ui/SeatMark.tsx";

/**
 * The trump was just chosen, by a person or by a bot: one step of the
 * scene that shows it to everyone at the table.
 * - `shown`: the suit stands large in the middle of the cloth.
 * - `move`: it goes to the corner where the trump stands, with a slap.
 * The server holds the next turn, its timer and the bots for both
 * (`TRUMP_SCENE` in the protocol).
 */
export interface TrumpSceneStep {
  suit: Suit;
  stage: "shown" | "move";
  /** Who made it the trump, in words: "Mina chose it". */
  by: string;
}

/**
 * The scene of a trump that was just chosen. It goes into the corner
 * slot of the cloth, in the place of the trump mark: the large star
 * ends exactly where the mark stands, and the mark takes over after it.
 *
 * With reduced motion nothing moves: the suit shows in the middle, and
 * then it stands in its corner.
 */
export function TrumpScene(props: { step: TrumpSceneStep }) {
  const { t, dir } = useI18n();
  const { suit, stage, by } = props.step;
  const title = t("p_go", t(`s_${suit}`));
  return (
    <>
      {/* The mark of the corner, with no star yet: the large star lands
          in its place. Its small label is there from the start of the
          move. */}
      {stage === "move" && (
        <div className="trump-landing">
          <TrumpMark suit={suit} />
        </div>
      )}
      <div
        className={cx(
          "trump-scene",
          `is-${stage}`,
          isRedSuit(suit) && "trump-scene--red",
        )}
        style={{ "--move-ms": `${TRUMP_SCENE.moveMs}ms` } as CSSProperties}
        role="status"
      >
        <span className="trump-scene__star" aria-hidden="true">
          <SuitIcon suit={suit} />
        </span>
        <div className="trump-scene__words" dir={dir}>
          <b>{title}</b>
          <span>{by}</span>
        </div>
      </div>
    </>
  );
}
