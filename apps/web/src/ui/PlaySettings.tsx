import type { PreferenceChanges, Preferences } from "@charbarg/protocol";
import { useId, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { Segmented } from "./Pickers.tsx";

/** One switch: what it is, a line about it, and "On" and "Off". */
function Switch(props: {
  label: string;
  hint?: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const labelId = useId();
  return (
    <div className="play-settings__row" role="group" aria-labelledby={labelId}>
      <span className="play-settings__what">
        <b id={labelId}>{props.label}</b>
        {props.hint && <small>{props.hint}</small>}
      </span>
      <Segmented<"on" | "off">
        value={props.on ? "on" : "off"}
        onChange={(value) => {
          if ((value === "on") !== props.on) props.onChange(value === "on");
        }}
        options={[
          { value: "on", label: t("nt_voiceOn") },
          { value: "off", label: t("nt_voiceOff") },
        ]}
      />
    </div>
  );
}

/**
 * My two switches for play: the sounds of the game, and auto-play. They
 * belong to the person, not to a table. The same part stands in the
 * panel of a table and on the page of my account.
 *
 * `preferences` is what shows. A change goes out with `onChange` and
 * shows at once, because the page that holds the account takes it at
 * once. When the save fails, that page puts the old value back, and
 * this part says so in one line.
 */
export function PlaySettings(props: {
  preferences: Preferences;
  /** Save a change. A refusal or a failure is thrown. */
  onChange: (changes: PreferenceChanges) => Promise<void>;
  /** Say what the sounds are too. Without it only auto-play has a line. */
  full?: boolean;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const change = (changes: PreferenceChanges) => {
    setFailed(false);
    props.onChange(changes).catch(() => setFailed(true));
  };
  return (
    <div className="play-settings">
      <Switch
        label={t("set_sounds")}
        hint={props.full && t("set_soundsHint")}
        on={props.preferences.sounds}
        onChange={(sounds) => change({ sounds })}
      />
      <Switch
        label={t("set_auto")}
        hint={t("set_autoHint")}
        on={props.preferences.autoPlay}
        onChange={(autoPlay) => change({ autoPlay })}
      />
      <p className="form-result is-bad" role="status">
        {failed && t("set_failed")}
      </p>
    </div>
  );
}
