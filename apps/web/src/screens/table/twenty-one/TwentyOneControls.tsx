import { useState } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { clampBet, type HandAction, type MyMove } from "./twentyOneTable.ts";

/** The bets that one tap chooses. */
const QUICK_BETS = [10, 50, 100, 500];

/**
 * Choose a bet: four quick amounts, a number with less and more, then
 * "Sit out" and the bet itself. The amount stays inside the range the
 * server gives. It starts at the lowest bet of the table, not at an
 * amount the page picked.
 */
export function BetControls(props: {
  range: Extract<MyMove, { kind: "bet" }>;
  onBet: (amount: number) => void;
  onSitOut: () => void;
}) {
  const { t, num, dir } = useI18n();
  const { range } = props;
  const [chosen, setChosen] = useState(range.min);
  // The range can change from round to round, with my chips.
  const amount = clampBet(chosen, range);
  const set = (next: number) => setChosen(clampBet(next, range));
  return (
    <div className="t21-ctl" dir={dir}>
      <div className="t21-quick">
        {QUICK_BETS.map((quick) => (
          <Button
            key={quick}
            aria-pressed={amount === quick}
            busy={quick > range.max || quick < range.min}
            onClick={() => set(quick)}
          >
            {num(quick)}
          </Button>
        ))}
      </div>
      <div className="t21-ctl__row">
        <div className="stepper" role="group" aria-label={t("t21_cBet")}>
          <button
            type="button"
            className="cut icon-btn"
            aria-label={t("t21_less")}
            aria-disabled={amount <= range.min}
            onClick={() => set(amount - range.step)}
          >
            −
          </button>
          <output>{num(amount)}</output>
          <button
            type="button"
            className="cut icon-btn"
            aria-label={t("t21_more")}
            aria-disabled={amount >= range.max}
            onClick={() => set(amount + range.step)}
          >
            +
          </button>
        </div>
        <Button className="t21-ctl__out" onClick={props.onSitOut}>
          {t("t21_sitOut")}
        </Button>
        <Button kind="main" onClick={() => props.onBet(amount)}>
          {t("t21_bet", amount)}
        </Button>
      </div>
    </div>
  );
}

/** Say yes or no to insurance, with what it costs and what it pays. */
export function InsuranceControls(props: {
  cost: number;
  onAnswer: (take: boolean) => void;
}) {
  const { t, dir } = useI18n();
  return (
    <div className="t21-ctl" dir={dir}>
      <p>{t("t21_insText", props.cost)}</p>
      <div className="t21-ctl__row">
        <Button onClick={() => props.onAnswer(false)}>{t("t21_insNo")}</Button>
        <Button onClick={() => props.onAnswer(true)}>
          {t("t21_insYes", props.cost)}
        </Button>
      </div>
    </div>
  );
}

/**
 * Play the hand in turn: hit and stand, and double and split when the
 * rules allow them. Hit and stand have the same weight.
 */
export function PlayControls(props: {
  actions: readonly HandAction[];
  onPlay: (action: HandAction) => void;
}) {
  const { t, dir } = useI18n();
  const can = (action: HandAction) => props.actions.includes(action);
  return (
    <div className="t21-ctl" dir={dir}>
      <div className="t21-ctl__row">
        {can("hit") && (
          <Button kind="dark" onClick={() => props.onPlay("hit")}>
            {t("t21_hit")}
          </Button>
        )}
        {can("stand") && (
          <Button kind="dark" onClick={() => props.onPlay("stand")}>
            {t("t21_stand")}
          </Button>
        )}
        {can("double") && (
          <Button onClick={() => props.onPlay("double")}>
            {t("t21_double")}
          </Button>
        )}
        {can("split") && (
          <Button onClick={() => props.onPlay("split")}>
            {t("t21_split")}
          </Button>
        )}
      </div>
    </div>
  );
}
