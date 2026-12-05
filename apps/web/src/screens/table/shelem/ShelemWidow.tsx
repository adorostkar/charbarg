import type { Card } from "@charbarg/engine";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { ClothControls, ControlRow } from "../bidding/Controls.tsx";
import { cardPoints } from "./shelemTable.ts";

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
