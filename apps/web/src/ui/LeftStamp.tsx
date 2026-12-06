import { useI18n } from "../i18n/I18n.tsx";

/*
 * The stamp on a player who left the table: a small plate in the look
 * of a rubber stamp, across the star of the seat. The name beside the
 * star stays as it is. It goes inside the mark of a seat.
 *
 * The seat says "left" with the stamp alone, not also in words. A seat
 * that a bot took over has no stamp: the bot plays there. The score
 * sheets say it with a small mark under the name.
 */
export function LeftStamp() {
  const { t } = useI18n();
  return <span className="left-stamp">{t("leftStamp")}</span>;
}
