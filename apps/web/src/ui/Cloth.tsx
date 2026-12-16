import type { GameId } from "@charbarg/protocol";
import type { HTMLAttributes, Ref } from "react";
import { cx } from "./cx.ts";

/**
 * The cloth of a table: turquoise, with a faint weave and the star border.
 * It never mirrors: its content is laid out left to right in every language.
 * Text inside it sets its own direction.
 */
export function Cloth(
  props: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> },
) {
  const { className, ...rest } = props;
  return <div className={cx("cloth", className)} dir="ltr" {...rest} />;
}

/**
 * The line-art medallion of a game, in the middle of the cloth.
 * It is centred in its parent, which must have `position: relative`.
 * It lies under everything else on the cloth, at strength 0.2.
 */
export function ClothArt(props: { game: GameId }) {
  return <div className={`cloth-art cloth-art--${props.game}`} />;
}
