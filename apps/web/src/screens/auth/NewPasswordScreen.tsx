import { PASSWORD_MIN_LENGTH } from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { Ltr } from "../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { AuthLayout } from "./AuthLayout.tsx";

/** Set a new password, from the link in a reset email. */
export function NewPasswordScreen(props: {
  /** The address of the account the link is for. */
  email: string;
  onSave: (password: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, setError, run } = useSubmit();
  // The address stays left to right inside the Persian sentence.
  const [before, after] = t("a_for", "\u0000").split("\u0000");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (password.length < PASSWORD_MIN_LENGTH) return setError("a_short");
    if (password !== again) return setError("a_diff");
    void run(() => props.onSave(password));
  };

  return (
    <AuthLayout>
      <h1>{t("a_reset")}</h1>
      <p className="panel__text">
        {before}
        <Ltr>{props.email}</Ltr>
        {after}
      </p>
      <form onSubmit={submit} noValidate>
        <TextField
          label={t("a_newPass")}
          type="password"
          name="password"
          dir="ltr"
          autoComplete="new-password"
          hint={t("a_passHint", PASSWORD_MIN_LENGTH)}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <TextField
          label={t("a_again")}
          type="password"
          name="again"
          dir="ltr"
          autoComplete="new-password"
          value={again}
          onChange={(event) => setAgain(event.target.value)}
        />
        <Button kind="main" type="submit" busy={busy}>
          {t("a_save")}
        </Button>
        <FormResult bad>{error && t(error, PASSWORD_MIN_LENGTH)}</FormResult>
      </form>
    </AuthLayout>
  );
}
