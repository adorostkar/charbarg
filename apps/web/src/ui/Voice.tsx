import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";
import { Icon } from "./Icon.tsx";

/**
 * The speaker mark of another player. A tap mutes or unmutes that player
 * for me only.
 *
 * - quiet: dark and see-through.
 * - `talking`: ivory, with three small moving bars.
 * - `muted`: red, with a crossed speaker. It wins over `talking`.
 *
 * `onPage` is the look on the ivory page, in the voice box on desktop.
 * It is the only round control of the site.
 */
export function VoiceButton(props: {
  /** The name of the player, for screen readers. */
  name: string;
  talking?: boolean;
  muted?: boolean;
  onPage?: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const muted = props.muted === true;
  return (
    <button
      type="button"
      className={cx(
        "voice-btn",
        props.onPage && "voice-btn--page",
        muted ? "is-muted" : props.talking && "is-talking",
      )}
      aria-pressed={muted}
      aria-label={t(muted ? "unmuteX" : "muteX", props.name)}
      onClick={props.onToggle}
    >
      <Icon name="speaker" />
      <Icon name="speakerOff" />
      <span className="voice-btn__bars" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </button>
  );
}

/**
 * My own microphone: "Mic on" (turquoise) or "Mic off" (light).
 * `dim` is the look while voice cannot be used. The button still takes
 * a tap, so that the page can say why.
 */
export function MicButton(props: {
  on: boolean;
  dim?: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const text = t(props.on ? "micOn" : "micOff");
  return (
    <button
      type="button"
      className={cx(
        "cut btn btn--mic",
        props.on && "is-on",
        props.dim && "is-dim",
      )}
      aria-pressed={props.on}
      aria-label={`${t("micLabel")}: ${text}`}
      onClick={props.onToggle}
    >
      <Icon name={props.on ? "mic" : "micOff"} />
      <span>{text}</span>
    </button>
  );
}

/**
 * A person who watches hears the table: one switch for its sound,
 * "Sound on" (turquoise) or "Sound off" (light). `dim` as for the mic.
 */
export function SoundButton(props: {
  on: boolean;
  dim?: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const text = t(props.on ? "wt_sndOn" : "wt_sndOff");
  return (
    <button
      type="button"
      className={cx(
        "cut btn btn--mic",
        props.on && "is-on",
        props.dim && "is-dim",
      )}
      aria-pressed={props.on}
      aria-label={`${t("wt_snd")}: ${text}`}
      onClick={props.onToggle}
    >
      <Icon name={props.on ? "speaker" : "speakerOff"} />
      <span>{text}</span>
    </button>
  );
}
