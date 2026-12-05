import type { ReactNode } from "react";
import { cx } from "../ui/cx.ts";

/** One part of the gallery, with a heading. */
export function Section(props: { title: string; children: ReactNode }) {
  // The id lets an address point at one part: /gallery#buttons
  const id = props.title
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-|-$/g, "");
  return (
    <section className="gallery__section" id={id}>
      <h2 className="heading">{props.title}</h2>
      {props.children}
    </section>
  );
}

/** A grid of specimens. */
export function Specimens(props: { wide?: boolean; children: ReactNode }) {
  return (
    <div className={cx("specimens", props.wide && "specimens--wide")}>
      {props.children}
    </div>
  );
}

/**
 * One component in one state, with its name above.
 * `on` is the ground it is shown on: the ivory page, a lapis bar, or the
 * turquoise cloth.
 */
export function Specimen(props: {
  name: string;
  on?: "page" | "bar" | "cloth";
  /** On the phone, let the box run from edge to edge, as a bar does. */
  bleed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cx("specimen", props.bleed && "specimen--bleed")}>
      <span className="specimen__name" dir="ltr">
        {props.name}
      </span>
      <div
        className={cx(
          "specimen__box",
          props.on && `specimen__box--${props.on}`,
        )}
      >
        {props.children}
      </div>
    </div>
  );
}

/** The sample players of the design. Their names follow the language. */
export interface SampleNames {
  ali: string;
  shirin: string;
  babak: string;
  mina: string;
}

export const SAMPLE_NAMES: Record<"en" | "fa", SampleNames> = {
  en: { ali: "Ali", shirin: "Shirin", babak: "Babak", mina: "Mina" },
  fa: { ali: "علی", shirin: "شیرین", babak: "بابک", mina: "مینا" },
};
