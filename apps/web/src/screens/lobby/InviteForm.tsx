import { Email, type TableInfo } from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { FieldGroup, FormResult, TextField } from "../../ui/Field.tsx";
import { Segmented } from "../../ui/Pickers.tsx";

/** An invite as the form sends it. */
export interface InviteDraft {
  /** `site`: join Charbarg. `table`: come to my table. */
  to: "site" | "table";
  /** The table, when `to` is "table". */
  tableId: string | null;
  /** The address, trimmed and in lower case. */
  email: string;
}

/**
 * Invite a friend by email: to the site, or to my table.
 * The choice "My table" shows only when I have a table to invite to.
 * If `onSend` throws, the form shows the text of the refusal.
 */
export function InviteForm(props: {
  table: TableInfo | null;
  startTo?: InviteDraft["to"];
  /** An address to start with: a person asked for an invite by email. */
  startEmail?: string;
  onSend: (invite: InviteDraft) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const { table } = props;
  const [to, setTo] = useState<InviteDraft["to"]>(
    table && props.startTo === "table" ? "table" : "site",
  );
  const [email, setEmail] = useState(props.startEmail ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { busy, error, setError, run } = useSubmit();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSentTo(null);
    const address = Email.safeParse(email);
    if (!address.success) return setError("badEmail");
    const sent = await run(async () => {
      await props.onSend({
        to,
        tableId: to === "table" && table ? table.id : null,
        email: address.data,
      });
    });
    if (!sent) return;
    setSentTo(address.data);
    // If the person typed another address meanwhile, it stays.
    setEmail((now) => (now === email ? "" : now));
  };

  return (
    <>
      <p className="panel__text">{t("inviteText")}</p>
      <form onSubmit={submit} noValidate>
        {table && (
          <FieldGroup label={t("inviteTo")}>
            <Segmented
              value={to}
              onChange={setTo}
              options={[
                { value: "site", label: t("toSite") },
                { value: "table", label: t("toTable", t(`g_${table.game}`)) },
              ]}
            />
          </FieldGroup>
        )}
        <TextField
          label={t("email")}
          type="email"
          name="email"
          dir="ltr"
          placeholder="name@example.com"
          autoComplete="off"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button kind="main" type="submit" busy={busy}>
          {t("send")}
        </Button>
        <FormResult bad={error !== null}>
          {error ? t(error) : sentTo !== null && t("sent", sentTo)}
        </FormResult>
      </form>
    </>
  );
}
