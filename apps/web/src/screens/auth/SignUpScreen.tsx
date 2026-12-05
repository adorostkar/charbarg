import {
  DisplayName,
  PASSWORD_MIN_LENGTH,
  type InviteCheckResponse,
} from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { ContextBox, Ltr } from "../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { AuthLayout, AuthLinks, HaveAccount } from "./AuthLayout.tsx";

/** Make an account, from the link in an invite email. */
export function SignUpScreen(props: {
  /** Who sent the invite, and the email it was sent to. */
  invite: InviteCheckResponse;
  onCreate: (account: { name: string; password: string }) => Promise<void>;
}) {
  const { t } = useI18n();
  const { invite } = props;
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, setError, run } = useSubmit();
  // The server gives a name to one person only. That refusal is about
  // the name box, so it stands there and not under the button.
  const nameTaken = error === "err_name_taken";
  const [beforeEmail, afterEmail] = t("a_invFor", "\u0000").split("\u0000");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const shown = DisplayName.safeParse(name);
    if (!shown.success) return setError("a_nameNeed");
    if (password.length < PASSWORD_MIN_LENGTH) return setError("a_short");
    void run(() => props.onCreate({ name: shown.data, password }));
  };

  return (
    <AuthLayout>
      <h1>{t("a_signup")}</h1>
      <ContextBox
        mark={<Monogram name={invite.invitedBy} />}
        title={t("a_invBy", invite.invitedBy)}
      >
        <span>
          {beforeEmail}
          <Ltr>{invite.email}</Ltr>
          {afterEmail}
        </span>
      </ContextBox>
      <form onSubmit={submit} noValidate>
        <TextField
          label={t("a_name")}
          name="name"
          autoComplete="name"
          maxLength={40}
          hint={t("a_nameHint")}
          error={nameTaken ? t("err_name_taken") : undefined}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label={t("email")}
          type="email"
          name="email"
          dir="ltr"
          readOnly
          autoComplete="username"
          value={invite.email}
        />
        <TextField
          label={t("a_pass")}
          type="password"
          name="password"
          dir="ltr"
          autoComplete="new-password"
          hint={t("a_passHint", PASSWORD_MIN_LENGTH)}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button kind="main" type="submit" busy={busy}>
          {t("a_create")}
        </Button>
        <FormResult bad>
          {error && !nameTaken && t(error, PASSWORD_MIN_LENGTH)}
        </FormResult>
      </form>
      <AuthLinks>
        <HaveAccount />
      </AuthLinks>
    </AuthLayout>
  );
}
