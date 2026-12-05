import { DisplayName } from "@charbarg/protocol";
import {
  createContext,
  useContext,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSubmit } from "../../../api/useSubmit.ts";
import { Filled } from "../../../i18n/Filled.tsx";
import { useI18n } from "../../../i18n/I18n.tsx";
import { Button } from "../../../ui/Button.tsx";
import { Ltr } from "../../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../../ui/Field.tsx";

/**
 * What the layers at the end of a game need to know of a guest. A guest
 * has only this table: no lobby and no page with the accounts.
 */
export interface TableGuest {
  /** The address the result is kept under, when the page knows it. */
  email: string | null;
  /** Leave the table. After a game there is nothing to ask first. */
  onLeave: () => void;
}

const GuestContext = createContext<TableGuest | null>(null);

/** The frame of the table says here that the person is a guest. */
export function TableGuestProvider(props: {
  guest: TableGuest | null;
  children: ReactNode;
}) {
  return <GuestContext value={props.guest}>{props.children}</GuestContext>;
}

/** The guest at this table, or `null` for a member. */
export function useTableGuest(): TableGuest | null {
  return useContext(GuestContext);
}

/** For a guest: the way out, in the place of "Back to the lobby". */
export function GuestLeaveButton(props: { main?: boolean }) {
  const { t } = useI18n();
  const guest = useTableGuest();
  if (!guest) return null;
  return (
    <Button kind={props.main ? "main" : undefined} onClick={guest.onLeave}>
      {t("tb_leave")}
    </Button>
  );
}

/** For a guest: where the result is kept, in the place of "See all accounts". */
export function GuestKept() {
  const guest = useTableGuest();
  if (!guest?.email) return null;
  return (
    <p className="result__small">
      <Filled text="gs_kept" parts={[<Ltr key="email">{guest.email}</Ltr>]} />
    </p>
  );
}

/**
 * For a guest: change the name the others see at the table. A guest has
 * no account page, so this small form stands in a sheet at the table.
 * A name another person has is said at the name box.
 */
export function GuestRenameForm(props: {
  name: string;
  onRename: (name: string) => Promise<void>;
  /** The name is changed: the sheet can close. */
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(props.name);
  const { busy, error, setError, run } = useSubmit();
  const nameTaken = error === "err_name_taken";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const shown = DisplayName.safeParse(name);
    if (!shown.success) return setError("a_nameNeed");
    if (shown.data === props.name) return props.onDone();
    if (await run(() => props.onRename(shown.data))) props.onDone();
  };

  return (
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
      <Button kind="main" type="submit" busy={busy}>
        {t("acc_nameSave")}
      </Button>
      <FormResult bad>{error && !nameTaken && t(error)}</FormResult>
    </form>
  );
}
