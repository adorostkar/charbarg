import {
  INVITE_KEPT_DAYS,
  type InvitesResponse,
  type SentInvite,
} from "@charbarg/protocol";
import { useState } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import type { MessageKey } from "../../i18n/messages.ts";
import { LinkButton } from "../../ui/Button.tsx";
import { Ltr } from "../../ui/ContextBox.tsx";
import { cx } from "../../ui/cx.ts";
import { Monogram } from "../../ui/Monogram.tsx";
import { agoText } from "../stats/stats.ts";

/**
 * The invites I sent, as far as the page knows them.
 * - `null`: not known yet.
 * - `"failed"`: the server could not be asked.
 */
export type MyInvites = InvitesResponse | "failed" | null;

/** What became of an invite, in a word. */
const STATE: Record<SentInvite["status"], MessageKey> = {
  waiting: "iv_open",
  joined: "iv_joined",
  played: "iv_played",
  expired: "iv_expired",
  revoked: "iv_revoked",
};

/**
 * How many invites to the site I used, in one line. The admin has no
 * limit: "4 site invites sent · no limit for the admin". A member has
 * one: "2 of 5 site invites used".
 */
function useCountText(): (invites: InvitesResponse) => string {
  const { t } = useI18n();
  return (invites) => {
    if (invites.limit !== null) {
      return t("iv_used", invites.used, invites.limit);
    }
    const sent = invites.counts.site;
    return `${sent === 1 ? t("iv_sent1") : t("iv_sent", sent)} · ${t("iv_admin")}`;
  };
}

/**
 * One quiet line under the invite form: how many invites I used, and
 * the link to the list. The list itself shows only after a tap.
 */
export function InvitesLine(props: {
  invites: InvitesResponse;
  onSee: () => void;
}) {
  const { t } = useI18n();
  const countText = useCountText();
  return (
    <p className="invites-line">
      <span>{countText(props.invites)}</span>
      <LinkButton onClick={props.onSee}>{t("iv_h")}</LinkButton>
    </p>
  );
}

/**
 * The list of the invites I sent, newest first: the address, where the
 * invite leads, when it was sent, and what became of it. It is short on
 * purpose: an invite that ended leaves it after some days.
 */
export function InvitesList(props: {
  invites: MyInvites;
  /** The time, for "3 days ago". The default is now. */
  now?: number;
}) {
  const { t, lang } = useI18n();
  const countText = useCountText();
  const [now] = useState(() => props.now ?? Date.now());
  const { invites } = props;
  if (invites === null) return <p className="note" />;
  if (invites === "failed") {
    return (
      <p className="note" role="alert">
        {t("iv_fail")}
      </p>
    );
  }
  if (invites.invites.length === 0) {
    return (
      <div className="empty-state">
        <b>{t("iv_none")}</b>
        <span>
          {invites.limit === null
            ? t("iv_noneAdmin")
            : t("iv_noneText", invites.limit)}
        </span>
      </div>
    );
  }
  return (
    <>
      <p className="panel__text">{countText(invites)}</p>
      <ul className="recent invites">
        {invites.invites.map((invite) => (
          <li key={invite.id}>
            <Monogram name={invite.email.toUpperCase()} />
            <div className="recent__text">
              <b>
                <Ltr>{invite.email}</Ltr>
              </b>
              <span>
                {`${t(invite.kind === "site" ? "iv_site" : "iv_table")} · ${agoText(invite.sentAt, now, lang, t)}`}
              </span>
            </div>
            <b
              className={cx(
                "invites__state",
                (invite.status === "joined" || invite.status === "played") &&
                  "is-ok",
              )}
            >
              {t(STATE[invite.status])}
            </b>
          </li>
        ))}
      </ul>
      <p className="note">
        {invites.total > invites.invites.length &&
          `${t("iv_newest", invites.invites.length, invites.total)} `}
        {t("iv_kept", INVITE_KEPT_DAYS)}
      </p>
    </>
  );
}
