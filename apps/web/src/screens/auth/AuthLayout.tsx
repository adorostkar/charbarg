import type { ReactNode } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/I18n.tsx";
import { LangButton } from "../../ui/Button.tsx";
import { Logo } from "../../ui/Icon.tsx";
import { Medallion } from "../../ui/Medallion.tsx";

/** Where the pages for getting in are. */
export const SIGN_IN_PATH = "/signin";
export const FORGOT_PASSWORD_PATH = "/forgot-password";

/**
 * The frame of every page for getting in: the turquoise art with the
 * site name on one side, the form on the other. On the phone the art is
 * a band at the top.
 */
export function AuthLayout(props: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="auth">
      <div className="auth__art">
        <Medallion className="auth__ornament" />
        <LangButton />
        <div className="auth__brand">
          <Logo />
          <span>{t("brand")}</span>
        </div>
        <p>{t("a_tag")}</p>
      </div>
      <main className="auth__main">{props.children}</main>
    </div>
  );
}

/** The links under a form, such as "Back to sign in". */
export function AuthLinks(props: { children: ReactNode }) {
  return <div className="auth__links">{props.children}</div>;
}

export function BackToSignIn() {
  const { t } = useI18n();
  return (
    <Link className="linkbtn" to={SIGN_IN_PATH}>
      {t("a_back")}
    </Link>
  );
}

export function HaveAccount() {
  const { t } = useI18n();
  return (
    <Link className="linkbtn" to={SIGN_IN_PATH}>
      {t("a_haveAcc")}
    </Link>
  );
}
