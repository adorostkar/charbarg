import { DisplayName, type GuestCheckResponse } from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { ContextBox } from "../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { Emblem } from "../../ui/Icon.tsx";
import { AuthLayout, AuthLinks, HaveAccount } from "./AuthLayout.tsx";

/** Come in as a guest of one table, from the link in a table invite. */
export function GuestJoinScreen(props: {
  /** The table of the invite, and who sent it. */
  invite: GuestCheckResponse;
  onJoin: (name: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const { table, invitedBy } = props.invite;
  const [name, setName] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const shown = DisplayName.safeParse(name);
    if (!shown.success) return setError("a_nameNeed");
    void run(() => props.onJoin(shown.data));
  };

  return (
    <AuthLayout>
      <h1>{t("a_guest")}</h1>
      <ContextBox
        mark={<Emblem game={table.game} />}
        title={t("a_gBy", invitedBy, t(`g_${table.game}`))}
      >
        <span>{table.name}</span>
      </ContextBox>
      <form onSubmit={submit} noValidate>
        <TextField
          label={t("a_name")}
          name="name"
          autoComplete="name"
          maxLength={40}
          hint={t("a_nameHint")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label={t("email")}
          type="email"
          name="email"
          dir="ltr"
          readOnly
          hint={t("a_gDebt")}
          value={props.invite.email}
        />
        <p className="note">{t("a_gText")}</p>
        <Button kind="main" type="submit" busy={busy}>
          {t("a_gJoin")}
        </Button>
        <FormResult bad>{error && t(error)}</FormResult>
      </form>
      <AuthLinks>
        <HaveAccount />
      </AuthLinks>
    </AuthLayout>
  );
}
