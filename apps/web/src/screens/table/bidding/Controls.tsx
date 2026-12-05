import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";

/**
 * The controls on the cloth, between my name and my cards: rows of
 * buttons, and a small line of help under them.
 */
export function ClothControls(props: { children: ReactNode }) {
  const { dir } = useI18n();
  return (
    <div className="cloth-controls" dir={dir}>
      {props.children}
    </div>
  );
}

/** One row of controls. The buttons in it share the width. */
export function ControlRow(props: { children: ReactNode }) {
  return <div className="cloth-controls__row">{props.children}</div>;
}

/**
 * A number with a button on each side, to make it lower or higher.
 * The buttons are dimmed at the ends of the range.
 */
export function Stepper(props: {
  /** What the number is, for screen readers. */
  label: string;
  value: number;
  /** The value one step lower and one step higher, or `null` at an end. */
  lower: number | null;
  higher: number | null;
  lowerLabel: string;
  higherLabel: string;
  onChange: (value: number) => void;
}) {
  const { num } = useI18n();
  const { lower, higher, onChange } = props;
  return (
    <div className="stepper" role="group" aria-label={props.label}>
      <button
        type="button"
        className="cut icon-btn"
        aria-label={props.lowerLabel}
        aria-disabled={lower === null}
        onClick={() => lower !== null && onChange(lower)}
      >
        −
      </button>
      <output>{num(props.value)}</output>
      <button
        type="button"
        className="cut icon-btn"
        aria-label={props.higherLabel}
        aria-disabled={higher === null}
        onClick={() => higher !== null && onChange(higher)}
      >
        +
      </button>
    </div>
  );
}
