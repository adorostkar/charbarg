import { SOCKETS_PER_PERSON } from "@charbarg/protocol";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { AuthLayout } from "./AuthLayout.tsx";

/**
 * The site, or a table, is open in too many other tabs or on too many
 * other devices, and the server closed this page: the oldest one. The
 * page stays quiet and connects only when the person asks for it. Then
 * the server closes the oldest of the other pages.
 *
 * At a table the frame says the same in a layer over the cloth
 * (`ElsewhereLayer`). This page is for the lobby, and for a table that
 * the page knows nothing of yet.
 */
export function ElsewhereScreen(props: {
  what: "site" | "table";
  onTakeBack: () => void;
}) {
  const { t } = useI18n();
  const table = props.what === "table";
  return (
    <AuthLayout>
      <h1>{t(table ? "el_tableT" : "el_siteT")}</h1>
      <p className="panel__text" role="status">
        {table
          ? t("el_tableText", SOCKETS_PER_PERSON.table)
          : t("el_siteText", SOCKETS_PER_PERSON.lobby)}
      </p>
      <div className="auth__acts">
        <Button kind="main" onClick={props.onTakeBack}>
          {t("el_here")}
        </Button>
      </div>
      <p className="note">{t("el_hereNote")}</p>
    </AuthLayout>
  );
}
