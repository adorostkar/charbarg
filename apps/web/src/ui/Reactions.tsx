import { REACTIONS, type Reaction } from "@charbarg/protocol";
import { useI18n } from "../i18n/I18n.tsx";

/**
 * The six short, bold shouts. On desktop they are always visible in a side
 * box. On the phone they sit in the `ReactionTray`.
 */
export function ReactionButtons(props: {
  onSend: (reaction: Reaction) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="shouts" role="group" aria-label={t("react")}>
      {REACTIONS.map((reaction) => (
        <button
          key={reaction}
          type="button"
          className="cut shout-btn"
          onClick={() => props.onSend(reaction)}
        >
          {t(`rx_${reaction}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * The lapis tray of the phone layout, with the six shouts in two rows of
 * three. It sits right above its parent, which must have
 * `position: relative`.
 */
export function ReactionTray(props: { onSend: (reaction: Reaction) => void }) {
  return (
    <div className="shout-tray">
      <ReactionButtons onSend={props.onSend} />
    </div>
  );
}

/**
 * A sent shout, as it lands on the cloth: a stamp with the sender's name
 * on a small saffron tag. Its owner takes it away after `STAMP_MS`.
 */
export function Stamp(props: { from: string; reaction: Reaction }) {
  const { t, dir } = useI18n();
  return (
    <div className="stamp" dir={dir}>
      <small>{props.from}</small>
      {t(`rx_${props.reaction}`)}
    </div>
  );
}

/** How long a stamp stays on the cloth, in milliseconds. */
export const STAMP_MS = 2000;
