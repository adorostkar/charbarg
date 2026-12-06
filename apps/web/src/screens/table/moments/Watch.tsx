import { useI18n } from "../../../i18n/I18n.tsx";
import { Link } from "react-router";
import { seatKeptWords } from "./Notice.tsx";
import { Button, buttonClass } from "../../../ui/Button.tsx";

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
  /**
   * The name of the person who invited me to this table, if I was
   * invited and have not sat down since.
   */
  invitedBy?: string | null;
}) {
  const { t, dir } = useI18n();
  const { free } = props;
  const seats =
    free === 0 ? t("wt_full") : free === 1 ? t("wt_free1") : t("wt_free", free);
  return (
    <div className="table-brief" dir={dir}>
      <b>{props.invitedBy ? t("wt_invited", props.invitedBy) : t("wt_you")}</b>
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

/**
 * What a person reads in the place of a hand when a bot plays in their
 * seat: they were away too long, or they left the match. The result
 * still counts for them, and they can take the seat back.
 *
 * A person who sits at another table now cannot take it back from
 * here: the brief says so and leads to that table.
 */
export function SeatBackBrief(props: {
  /**
   * Why the bot plays: I was away too long, or I left the match myself.
   * Left out: the page does not know, and says it in words for both.
   */
  why?: "away" | "left";
  /** Take the seat back. `null`: the server does not let me now. */
  onTake: (() => void) | null;
  /** The table where I sit now, if that is why I cannot take it back. */
  otherTable?: { id: string; name: string } | null;
  /** How long a seat is kept, in seconds (`SiteInfo.seatGraceSeconds`). */
  seatGraceSeconds?: number;
}) {
  const { t, dir } = useI18n();
  const { otherTable } = props;
  return (
    <div className="table-brief" dir={dir}>
      <b>{t("sb_T")}</b>
      <p>
        {otherTable
          ? t("ot_brief", otherTable.name)
          : props.why === "away"
            ? t("sb_away", seatKeptWords(t, props.seatGraceSeconds))
            : t(props.why === "left" ? "sb_left" : "sb_any")}
      </p>
      {(otherTable || props.onTake) && (
        <div className="table-brief__acts">
          {otherTable ? (
            <Link className={buttonClass()} to={`/tables/${otherTable.id}`}>
              {t("ot_go", otherTable.name)}
            </Link>
          ) : (
            props.onTake && (
              <Button kind="main" onClick={props.onTake}>
                {t("sb_take")}
              </Button>
            )
          )}
        </div>
      )}
    </div>
  );
}
