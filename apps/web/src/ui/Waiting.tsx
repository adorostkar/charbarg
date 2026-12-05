import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";

/**
 * A page waits for its first data: one quiet line, so it is never
 * blank. The line comes in after a moment, so a page that loads fast
 * does not flicker. Screen readers hear it at once.
 *
 * `page`: the line is alone on the page, in its middle. Without it the
 * line stands in the place of the content, under the bars of the site.
 */
export function Waiting(props: { page?: boolean }) {
  const { t } = useI18n();
  return (
    <main className={cx("waiting", props.page && "waiting--page")}>
      <p role="status">{t("wait")}</p>
    </main>
  );
}
