import { Email } from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { Ltr } from "../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { AuthLayout, AuthLinks, BackToSignIn } from "./AuthLayout.tsx";

/** Ask for a link to set a new password. */
export function ForgotPasswordScreen(props: {
  /** The address to start with: what was typed on the sign-in page. */
  email?: string;
  /** Ask the server for the link. The reply is the same for every email. */
  onSend: (email: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [email, setEmail] = useState(props.email ?? "");
  const { busy, error, setError, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = Email.safeParse(email);
    if (!address.success) return setError("badEmail");
    void run(() => props.onSend(address.data));
  };

  return (
    <AuthLayout>
      <h1>{t("a_forgot")}</h1>
      <p className="panel__text">{t("a_forgotText")}</p>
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
        <Button kind="main" type="submit" busy={busy}>
          {t("a_sendLink")}
        </Button>
        <FormResult bad>{error && t(error)}</FormResult>
      </form>
      <AuthLinks>
        <BackToSignIn />
      </AuthLinks>
    </AuthLayout>
  );
}

/** "Check your email": what shows after the link was asked for. */
export function LinkSentScreen(props: { email: string }) {
  const { t } = useI18n();
  // The address stays left to right inside the Persian sentence.
  const [before, after] = t("a_sentText", "\u0000").split("\u0000");
  return (
    <AuthLayout>
      <h1>{t("a_sent")}</h1>
      <p className="panel__text">
        {before}
        <Ltr>{props.email}</Ltr>
        {after}
      </p>
      <AuthLinks>
        <BackToSignIn />
      </AuthLinks>
    </AuthLayout>
  );
}
