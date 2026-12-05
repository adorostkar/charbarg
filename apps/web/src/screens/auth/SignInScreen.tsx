import { Email } from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { ContextBox } from "../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { AuthLayout, AuthLinks, FORGOT_PASSWORD_PATH } from "./AuthLayout.tsx";

/** The sign-in page. */
export function SignInScreen(props: {
  /** A new password was just saved: a box says so above the form. */
  saved?: boolean;
  /** Sign in. A failure is thrown and its text is shown under the button. */
  onSignIn: (email: string, password: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = Email.safeParse(email);
    if (!address.success) return setError("badEmail");
    if (!password) return setError("err_invalid_credentials");
    void run(() => props.onSignIn(address.data, password));
  };

  return (
    <AuthLayout>
      <h1>{t("a_signin")}</h1>
      {props.saved ? (
        <ContextBox
          role="status"
          mark={
            <span className="monogram" aria-hidden="true">
              <Icon name="check" />
            </span>
          }
          title={t("a_savedT")}
        >
          <span>{t("a_savedS")}</span>
        </ContextBox>
      ) : (
        <p className="panel__text">{t("a_inviteOnly")}</p>
      )}
      <form onSubmit={submit} noValidate>
        <TextField
          label={t("email")}
          type="email"
          name="email"
          dir="ltr"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField
          label={t("a_pass")}
          type="password"
          name="password"
          dir="ltr"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button kind="main" type="submit" busy={busy}>
          {t("a_signin")}
        </Button>
        <FormResult bad={error !== null}>{error && t(error)}</FormResult>
      </form>
      <AuthLinks>
        {/* The address typed here goes along, so it is not typed twice. */}
        <Link className="linkbtn" to={FORGOT_PASSWORD_PATH} state={{ email }}>
          {t("a_forgotQ")}
        </Link>
      </AuthLinks>
    </AuthLayout>
  );
}
