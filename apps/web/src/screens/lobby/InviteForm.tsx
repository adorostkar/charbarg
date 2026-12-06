import {
  Email,
  type InviteAllowance,
  type InvitesResponse,
  type TableInfo,
} from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { FieldGroup, FormResult, TextField } from "../../ui/Field.tsx";
import { Segmented } from "../../ui/Pickers.tsx";
import { InvitesLine, useNoSiteInvites } from "./Invites.tsx";
import { MemberPicker, type TableMembers } from "./MemberPicker.tsx";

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
 *
 * With `invites`, one quiet line stands under the form: how many
 * invites to the site I have left, and the link to the list of my
 * invites.
 *
 * A person with no invite to the site left, or with none at all, reads
 * that in place of the form. They can still invite to their table, so
 * with a table the form stays, for the table only.
 *
 * With `members`, an invite to my table has two ways: choose from the
 * members of the site by name, or type an email address. The list of
 * members comes first: most people I play with are members.
 */
export function InviteForm(props: {
  table: TableInfo | null;
  startTo?: InviteDraft["to"];
  /** An address to start with: a person asked for an invite by email. */
  startEmail?: string;
  onSend: (invite: InviteDraft) => void | Promise<void>;
  /** The invites I sent. Left out or not known yet: no line. */
  invites?: InvitesResponse | null;
  /** Open the list of my invites. */
  onSeeInvites?: () => void;
  /**
   * The members of the site, to choose from for my table. Left out or
   * `null`: only the email way. A guest has no such list.
   */
  members?: TableMembers | null;
}) {
  const { t } = useI18n();
  const { table } = props;
  const blocked = useNoSiteInvites()(
    props.invites ? props.invites.allowance : NO_LIMIT,
  );
  const [chosen, setTo] = useState<InviteDraft["to"]>(
    table && props.startTo === "table" ? "table" : "site",
  );
  const to = blocked ? "table" : chosen;
  // To my table: from the list of members, or by email. An address that
  // came with the form asks for the email way.
  const [how, setHow] = useState<"members" | "email">(
    props.startEmail ? "email" : "members",
  );
  const members = to === "table" && table ? (props.members ?? null) : null;
  const byList = members !== null && how === "members";
  const [email, setEmail] = useState(props.startEmail ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { busy, error, setError, run } = useSubmit();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // The list of members has its own button.
    if (byList) return;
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

  const line = props.invites && props.onSeeInvites && (
    <InvitesLine invites={props.invites} onSee={props.onSeeInvites} />
  );
  const tableChoice = table && {
    value: "table" as const,
    label: t("toTable", t(`g_${table.game}`)),
  };
  if (blocked && !tableChoice) {
    return (
      <>
        {/* The invite that used up the last one: it was sent. */}
        {sentTo !== null && <FormResult>{t("sent", sentTo)}</FormResult>}
        <NoSiteInvites {...blocked} />
        {line}
      </>
    );
  }

  return (
    <>
      {blocked ? (
        <NoSiteInvites {...blocked} />
      ) : (
        !byList && <p className="panel__text">{t("inviteText")}</p>
      )}
      <form onSubmit={submit} noValidate>
        {tableChoice && (
          <FieldGroup label={t("inviteTo")}>
            <Segmented
              value={to}
              onChange={setTo}
              options={
                blocked
                  ? [tableChoice]
                  : [{ value: "site", label: t("toSite") }, tableChoice]
              }
            />
          </FieldGroup>
        )}
        {members && (
          <FieldGroup label={t("im_who")}>
            <Segmented
              value={how}
              onChange={setHow}
              options={[
                { value: "members", label: t("im_members") },
                { value: "email", label: t("im_email") },
              ]}
            />
          </FieldGroup>
        )}
        {byList && table ? (
          <MemberPicker tableId={table.id} members={members} />
        ) : (
          <>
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
          </>
        )}
      </form>
      {line}
    </>
  );
}

/** While the invites of a person are not known, nothing is held back. */
const NO_LIMIT: InviteAllowance = {
  limit: null,
  own: null,
  used: 0,
  left: null,
  renewedAt: null,
};

/** The words in place of the invite form to the site. */
function NoSiteInvites(props: { why: string; still: string }) {
  return (
    <div className="empty-state invite-none" role="note">
      <b>{props.why}</b>
      <span>{props.still}</span>
    </div>
  );
}
