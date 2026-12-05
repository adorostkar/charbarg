import { Fragment, type ReactNode } from "react";
import { useI18n } from "./I18n.tsx";
import type { MessageKey } from "./messages.ts";

/**
 * A text of the messages with parts of the page in its places: the text
 * for `text`, where `{0}`, `{1}` and so on are filled with `parts`, such
 * as the name of a card with its suit mark.
 */
export function Filled(props: { text: MessageKey; parts: ReactNode[] }) {
  const { t } = useI18n();
  // Marks that no text holds stand in for the places, then the text is
  // cut at them.
  const marks = props.parts.map((_, index) => `\uE000${index}\uE001`);
  const pieces = t(props.text, ...marks).split(/\uE000(\d+)\uE001/);
  return (
    <>
      {pieces.map((piece, index) => (
        <Fragment key={index}>
          {index % 2 === 1 ? props.parts[Number(piece)] : piece}
        </Fragment>
      ))}
    </>
  );
}
