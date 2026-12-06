import type { PokerAction, PokerView } from "@charbarg/engine";
import { useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { clampAmount, quickAmounts, type BetChoice } from "./pokerTable.ts";

/**
 * The line above my buttons: what happens now in bold, a few more words
 * beside it, and the last seconds of my turn as a number.
 */
export function NowLine(props: {
  main: ReactNode;
  hint?: ReactNode;
  /** The seconds of the countdown, or `null` when it does not show. */
  seconds?: number | null;
}) {
  const { num, dir } = useI18n();
  return (
    <div className="pk-now" dir={dir} role="status">
      <b>{props.main}</b>
      <i>{props.hint}</i>
      {props.seconds !== null && props.seconds !== undefined && (
        <span className="pk-now__seconds">{num(props.seconds)}</span>
      )}
    </div>
  );
}

/** A box of buttons under the line of what happens now. */
export function Controls(props: { children: ReactNode }) {
  const { dir } = useI18n();
  return (
    <div className="pk-ctl" dir={dir}>
      {props.children}
    </div>
  );
}

/**
 * My buttons in a betting round: fold, check or call, and bet or raise.
 * The amount of a bet or a raise is chosen first: with a quick button,
 * with the slider, or one big blind at a time. It always stays inside
 * the limits that the server gave.
 *
 * The three buttons of the row look the same: none is marked as the
 * one to press.
 *
 * Give it a new `key` for each turn, so it starts at the least amount.
 */
export function BetControls(props: {
  view: PokerView;
  choice: BetChoice;
  onAction: (action: PokerAction) => void;
}) {
  const { t, num } = useI18n();
  const { view, choice } = props;
  const { raise } = choice;
  const [chosen, setChosen] = useState(raise?.min ?? 0);
  const quick = quickAmounts(view, choice);
  const amount = raise ? clampAmount(chosen, raise) : 0;
  const set = (value: number) => {
    if (raise) setChosen(clampAmount(value, raise));
  };

  const pick = (label: string, value: number) => (
    <Button aria-pressed={amount === value} onClick={() => set(value)}>
      {label}
    </Button>
  );
  const call = choice.call ?? 0;
  return (
    <Controls>
      {raise && quick && raise.min < raise.max && (
        <>
          <div className="pk-quick">
            {pick(t("pk_min"), quick.min)}
            {pick(t("pk_half"), quick.half)}
            {pick(t("pk_potBtn"), quick.pot)}
            {pick(t(raise.allIn ? "pk_allin" : "pk_max"), quick.max)}
          </div>
          <div className="pk-amount">
            <Button
              className="pk-step"
              aria-label={t("pk_less")}
              onClick={() => set(amount - view.bigBlind)}
            >
              −
            </Button>
            <input
              type="range"
              min={raise.min}
              max={raise.max}
              step={1}
              value={amount}
              aria-label={t("pk_amount")}
              aria-valuetext={num(amount)}
              onChange={(event) => set(Number(event.target.value))}
            />
            <Button
              className="pk-step"
              aria-label={t("pk_more")}
              onClick={() => set(amount + view.bigBlind)}
            >
              +
            </Button>
          </div>
        </>
      )}
      <div className="pk-ctl__row">
        <Button kind="dark" onClick={() => props.onAction({ type: "fold" })}>
          {t("pk_fold")}
        </Button>
        {choice.canCheck ? (
          <Button kind="dark" onClick={() => props.onAction({ type: "check" })}>
            {t("pk_check")}
          </Button>
        ) : (
          choice.call !== null && (
            <Button
              kind="dark"
              onClick={() => props.onAction({ type: "call" })}
            >
              {t(choice.callAllIn ? "pk_callAll" : "pk_call", call)}
            </Button>
          )
        )}
        {raise && (
          <Button
            kind="dark"
            onClick={() => props.onAction({ type: raise.kind, amount })}
          >
            {amount === raise.max && raise.allIn
              ? t("pk_allinN", amount)
              : t(raise.kind === "bet" ? "pk_bet" : "pk_raise", amount)}
          </Button>
        )}
      </div>
    </Controls>
  );
}

/**
 * My buttons in the draw: keep all cards, or change the ones I tapped.
 * `count` is how many cards are marked to change.
 */
export function DrawControls(props: {
  count: number;
  onKeep: () => void;
  onChange: () => void;
}) {
  const { t } = useI18n();
  const { count } = props;
  return (
    <Controls>
      <div className="pk-ctl__row">
        {/* With nothing marked, "Keep all 5" is not gold: the page does
            not say that keeping all is the thing to do. */}
        <Button kind={count === 0 ? "dark" : "light"} onClick={props.onKeep}>
          {t("pk_keep")}
        </Button>
        {count > 0 && (
          <Button kind="main" onClick={props.onChange}>
            {count === 1 ? t("pk_change1") : t("pk_change", count)}
          </Button>
        )}
      </div>
    </Controls>
  );
}
