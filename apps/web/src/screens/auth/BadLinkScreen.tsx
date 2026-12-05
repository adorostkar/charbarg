import { Link } from "react-router";
import type { MessageKey } from "../../i18n/messages.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { buttonClass } from "../../ui/Button.tsx";
import {
  AuthLayout,
  AuthLinks,
  BackToSignIn,
  FORGOT_PASSWORD_PATH,
  HaveAccount,
} from "./AuthLayout.tsx";

/**
 * A link from an email that does not work: it is incomplete, too old, or
 * was used before. The server does not say which, so one line names all
 * three. Then the page says what to do, by the kind of link:
 * - `signup`: ask for a new invite, or sign in.
 * - `reset`: ask for a new link, with a button that leads there.
 * - `guest`: ask the host of the table.
 *
 * `reason` is another first line, such as "too many tries".
 */
export function BadLinkScreen(props: {
  kind: "signup" | "reset" | "guest";
  reason?: MessageKey;
}) {
  const { t } = useI18n();
  const { kind } = props;
  return (
    <AuthLayout>
      <h1>{t("a_badLink")}</h1>
      <p className="panel__text" role="alert">
        {t(props.reason ?? "bl_any")}
      </p>
      {kind === "reset" && (
        <>
          <p className="panel__text">{t("bl_reset")}</p>
          <div className="auth__acts">
            <Link className={buttonClass("main")} to={FORGOT_PASSWORD_PATH}>
              {t("bl_resetGo")}
            </Link>
          </div>
        </>
      )}
      {kind === "guest" && <p className="panel__text">{t("bl_guest")}</p>}
      {kind === "signup" && (
        <p className="panel__text">
          {t("bl_signup")} {t("bl_signupUsed")}
        </p>
      )}
      <AuthLinks>
        {kind === "reset" ? <BackToSignIn /> : <HaveAccount />}
      </AuthLinks>
    </AuthLayout>
  );
}
