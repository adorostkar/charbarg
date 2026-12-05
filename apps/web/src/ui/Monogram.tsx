import { cx } from "./cx.ts";

/** The first letter of a name, for the star mark. */
export function initialOf(name: string): string {
  return Array.from(name.trim())[0] ?? "";
}

/**
 * The eight-point star with a player's initial.
 * `small` is the size in the top bar.
 */
export function Monogram(props: { name: string; small?: boolean }) {
  return (
    <span
      className={cx("monogram", props.small && "monogram--sm")}
      aria-hidden="true"
    >
      {initialOf(props.name)}
    </span>
  );
}
