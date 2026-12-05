import { Email, type TableInfo } from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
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
 */
export function InviteForm(props: {
  table: TableInfo | null;
  startTo?: InviteDraft["to"];
  onSend: (invite: InviteDraft) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const { table } = props;
  const [to, setTo] = useState<InviteDraft["to"]>(
    table && props.startTo === "table" ? "table" : "site",
  );
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<
    { bad: true } | { bad: false; sentTo: string } | null
  >(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = Email.safeParse(email);
    if (!address.success) {
      setResult({ bad: true });
      return;
    }
    await props.onSend({
      to,
      tableId: to === "table" && table ? table.id : null,
      email: address.data,
    });
    setResult({ bad: false, sentTo: address.data });
    setEmail("");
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
        <Button kind="main" type="submit">
          {t("send")}
        </Button>
        <FormResult bad={result?.bad}>
          {result && (result.bad ? t("badEmail") : t("sent", result.sentTo))}
        </FormResult>
      </form>
    </>
  );
}
