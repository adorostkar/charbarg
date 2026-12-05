import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cx } from "./cx.ts";

/**
 * A text box with its label above and an optional hint below.
 * Text boxes are square with a lapis line, so they stand out from the
 * quiet panels. They use 16 px text, so Mobile Safari does not zoom in.
 */
export function TextField(
  props: InputHTMLAttributes<HTMLInputElement> & {
    label: ReactNode;
    hint?: ReactNode;
  },
) {
  const { label, hint, className, ...input } = props;
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className={cx("textbox", className)} {...input} />
      {hint !== undefined && <small className="field__hint">{hint}</small>}
    </label>
  );
}

/**
 * A group of choices with its label above and an optional hint below.
 * The label names the group for screen readers.
 */
export function FieldGroup(props: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <div className="field" role="group" aria-labelledby={labelId}>
      <span className="label" id={labelId}>
        {props.label}
      </span>
      {props.children}
      {props.hint !== undefined && (
        <small className="field__hint">{props.hint}</small>
      )}
    </div>
  );
}

/**
 * The answer of a form, under its button: good news in turquoise, an
 * error in red. Screen readers read it when it changes.
 */
export function FormResult(props: { bad?: boolean; children?: ReactNode }) {
  return (
    <p className={cx("form-result", props.bad && "is-bad")} role="status">
      {props.children}
    </p>
  );
}
