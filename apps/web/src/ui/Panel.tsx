import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx.ts";

/**
 * A quiet panel: a light fill and a hairline, with cut corners.
 * Groups on the ivory page sit in one.
 *
 * To give another element only the look, use the class `panel`.
 */
export function Panel(
  props: HTMLAttributes<HTMLElement> & {
    /** The heading, in ROYALE capitals. */
    title?: ReactNode;
  },
) {
  const { title, className, children, ...rest } = props;
  return (
    <section className={cx("panel panel--pad", className)} {...rest}>
      {title !== undefined && <h2 className="heading panel__title">{title}</h2>}
      {children}
    </section>
  );
}

/** A flat note: a plain tint with cut corners and no line. */
export function FlatNote(props: { label: ReactNode; children: ReactNode }) {
  return (
    <p className="flat-note">
      <span className="label">{props.label}</span>
      {props.children}
    </p>
  );
}

/** A section heading in ROYALE capitals, with room for one button. */
export function SectionHead(props: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="section-head">
      <h2 className="heading">{props.title}</h2>
      {props.children}
    </div>
  );
}
