import type { MessageKey } from "../../i18n/messages.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { AuthLayout, AuthLinks, BackToSignIn } from "./AuthLayout.tsx";

/**
 * A link from an email that does not work: it is wrong, too old, or was
 * used before. `reason` is the text to show. The default says just that.
 */
export function BadLinkScreen(props: { reason?: MessageKey }) {
  const { t } = useI18n();
  return (
    <AuthLayout>
      <h1>{t("a_badLink")}</h1>
      <p className="panel__text" role="alert">
        {t(props.reason ?? "err_invalid_token")}
      </p>
      <AuthLinks>
        <BackToSignIn />
      </AuthLinks>
    </AuthLayout>
  );
}
