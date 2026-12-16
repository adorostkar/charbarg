import {
  HAND_LAYOUTS,
  type HandLayout,
  type PreferenceChanges,
  type Preferences,
} from "@charbarg/protocol";
import { useId, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { useLayoutMode } from "../layout/LayoutMode.tsx";
import { Segmented } from "./Pickers.tsx";

/** Where the seven small cards of a drawing lie: x, y and a turn. */
const DRAWN: Record<HandLayout, readonly [number, number, number][]> = {
  // One flat row.
  big: [0, 1, 2, 3, 4, 5, 6].map((at) => [3 + at * 7.4, 10, 0]),
  // An arc: each card turned round a point far below the hand.
  fan: [-24, -16, -8, 0, 8, 16, 24].map((turn) => [25, 6, turn]),
  // Four cards at the back, three in front of them.
  rows: [
    ...[0, 1, 2, 3].map((at): [number, number, number] => [5 + at * 12, 3, 0]),
    ...[0, 1, 2].map((at): [number, number, number] => [11 + at * 12, 16, 0]),
  ],
};

/** A small drawing of one layout of my hand, so it needs no words. */
function LayoutDrawing(props: { layout: HandLayout }) {
  return (
    <svg className="layout-drawing" viewBox="0 0 64 40" aria-hidden="true">
      {DRAWN[props.layout].map(([x, y, turn], at) => (
        <rect
          key={at}
          x={x}
          y={y}
          width="14"
          height="20"
          rx="1.6"
          transform={turn ? `rotate(${turn} 32 62)` : undefined}
        />
      ))}
    </svg>
  );
}

/** The layout of my hand: three tiles, each with its drawing. */
function HandLayoutChoice(props: {
  value: HandLayout;
  onChange: (layout: HandLayout) => void;
}) {
  const { t } = useI18n();
  const desktop = useLayoutMode() === "desktop";
  const labelId = useId();
  return (
    <div className="play-settings__hand" role="group" aria-labelledby={labelId}>
      <b id={labelId}>{t("set_hand")}</b>
      <div className="play-settings__layouts">
        {HAND_LAYOUTS.map((layout) => (
          <button
            key={layout}
            type="button"
            className="cut tile"
            aria-pressed={layout === props.value}
            onClick={() => {
              if (layout !== props.value) props.onChange(layout);
            }}
          >
            <LayoutDrawing layout={layout} />
            <span>{t(`set_hand_${layout}`)}</span>
          </button>
        ))}
      </div>
      {desktop && <small>{t("set_handWide")}</small>}
    </div>
  );
}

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
 * My settings for play: the sounds of the game, auto-play, and the
 * layout of my hand. They belong to the person, not to a table. The
 * same part stands in the panel of a table and on the page of my
 * account.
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
      <HandLayoutChoice
        value={props.preferences.handLayout}
        onChange={(handLayout) => change({ handLayout })}
      />
      <p className="form-result is-bad" role="status">
        {failed && t("set_failed")}
      </p>
    </div>
  );
}
