import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";

/**
 * What a person who watches gets in the place of a hand: that they
 * watch, what only players can do, and a seat if one is free.
 */
export function WatchBrief(props: {
  /** How many seats are free. */
  free: number;
  /** The table has voice: a watcher hears it. */
  voice: boolean;
  /** Take a seat. `null`: no seat is free for me. */
  onSit: (() => void) | null;
}) {
  const { t, dir } = useI18n();
  const { free } = props;
  const seats =
    free === 0 ? t("wt_full") : free === 1 ? t("wt_free1") : t("wt_free", free);
  return (
    <div className="table-brief" dir={dir}>
      <b>{t("wt_you")}</b>
      <p>{`${seats} ${t(props.voice ? "wt_can" : "wt_canNoVoice")}`}</p>
      {props.onSit && (
        <div className="table-brief__acts">
          <Button kind="main" onClick={props.onSit}>
            {t("sit")}
          </Button>
        </div>
      )}
    </div>
  );
}
