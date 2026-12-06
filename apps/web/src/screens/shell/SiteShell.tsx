import type { Me, TableInfo } from "@charbarg/protocol";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button, buttonClass } from "../../ui/Button.tsx";
import { ContextBox, Ltr } from "../../ui/ContextBox.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { TabBar, TopBar } from "../../ui/TopBar.tsx";
import { DEBTS_PATH } from "../debts/DebtsScreen.tsx";
import { ACCOUNT_PATH } from "../account/AccountScreen.tsx";
import { InviteForm, type InviteDraft } from "../lobby/InviteForm.tsx";
import { InvitesList, type MyInvites } from "../lobby/Invites.tsx";
import type { TableMembers } from "../lobby/MemberPicker.tsx";

/** What the pages inside the shell can open. */
interface SiteSheets {
  /** The invite form. `to` is the choice it starts with. */
  openInvite: (to?: InviteDraft["to"]) => void;
  /** Open the list of the invites I sent. */
  openInvites: () => void;
  /** The invites I sent, for the line under an invite form. */
  invites: MyInvites;
  /** The members to choose from for my table, in an invite form. */
  members: TableMembers | null;
}

const SheetsContext = createContext<SiteSheets | null>(null);

export function useSiteSheets(): SiteSheets {
  const sheets = useContext(SheetsContext);
  if (!sheets) throw new Error("useSiteSheets needs a SiteShell above it");
  return sheets;
}

/** What the shell needs to know. The lobby and the stats page share it. */
export interface SiteShellData {
  me: Me;
  /** The table I can invite people to, if I have one. */
  inviteTable: TableInfo | null;
  onSendInvite: (invite: InviteDraft) => void | Promise<void>;
  /** The invites I sent. `null`: not known yet. Left out: not shown. */
  invites?: MyInvites;
  /**
   * The members of the site, to choose from when I invite to my table.
   * Left out: the invite form has the email way only.
   */
  members?: TableMembers | null;
  onSignOut: () => void;
  /**
   * An address from a link: a guest asked me for an invite, and the
   * email about it led here. The invite sheet opens with it filled in.
   */
  inviteEmail?: string | null;
  /** The sheet that opened for `inviteEmail` was closed. */
  onInviteEmailUsed?: () => void;
}

/** Where the admin settings are. Only the admin has the link to it. */
export const ADMIN_PATH = "/admin";

type OpenSheet =
  | { kind: "invite"; to: InviteDraft["to"]; email?: string }
  | { kind: "invites" }
  | { kind: "account" };

/**
 * The frame of the main pages: the top bar, the page, and on the phone the
 * bottom bar. It also owns the sheets that the bars open: invite a
 * friend, the list of my invites, and my account.
 */
export function SiteShell(props: SiteShellData & { children: ReactNode }) {
  const { t } = useI18n();
  const [sheet, setSheet] = useState<OpenSheet | null>(() =>
    props.inviteEmail
      ? { kind: "invite", to: "site", email: props.inviteEmail }
      : null,
  );
  const invites = props.invites ?? null;
  const members = props.members ?? null;
  const sheets = useMemo<SiteSheets>(
    () => ({
      openInvite: (to = "site") => setSheet({ kind: "invite", to }),
      openInvites: () => setSheet({ kind: "invites" }),
      invites,
      members,
    }),
    [invites, members],
  );
  const knownInvites = typeof invites === "object" ? invites : null;
  const { onInviteEmailUsed } = props;
  const close = () => {
    if (sheet?.kind === "invite" && sheet.email) onInviteEmailUsed?.();
    setSheet(null);
  };

  return (
    <SheetsContext.Provider value={sheets}>
      <TopBar
        userName={props.me.name}
        onAccount={() => setSheet({ kind: "account" })}
        nav={[
          { to: "/", label: t("navTables") },
          { to: "/stats", label: t("tabStats") },
          { to: DEBTS_PATH, label: t("tabDebts") },
        ]}
      />
      {props.children}
      <TabBar
        items={[
          { key: "tables", label: t("tabTables"), to: "/" },
          { key: "stats", label: t("tabStats"), to: "/stats" },
          { key: "debts", label: t("tabDebts"), to: DEBTS_PATH },
          {
            key: "invite",
            label: t("tabInvite"),
            onClick: () => sheets.openInvite(),
          },
        ]}
      />
      <Sheet
        open={sheet?.kind === "invite"}
        onClose={close}
        title={t("invite")}
      >
        <InviteForm
          table={props.inviteTable}
          startTo={sheet?.kind === "invite" ? sheet.to : "site"}
          startEmail={sheet?.kind === "invite" ? sheet.email : undefined}
          onSend={props.onSendInvite}
          invites={knownInvites}
          onSeeInvites={sheets.openInvites}
          members={members}
        />
      </Sheet>
      <Sheet open={sheet?.kind === "invites"} onClose={close} title={t("iv_h")}>
        <InvitesList invites={invites} />
      </Sheet>
      <Sheet
        open={sheet?.kind === "account"}
        onClose={close}
        title={t("acc_t")}
      >
        <ContextBox
          mark={<Monogram name={props.me.name} />}
          title={props.me.name}
        >
          <span>
            {props.me.email && (
              <>
                <Ltr>{props.me.email}</Ltr> ·{" "}
              </>
            )}
            {t(`acc_role_${props.me.role}`)}
          </span>
        </ContextBox>
        <div className="sheet-actions">
          {props.me.role !== "guest" && (
            <Link className={buttonClass()} to={ACCOUNT_PATH} onClick={close}>
              {t("acc_my")}
            </Link>
          )}
          {props.me.role === "admin" && (
            <Link className={buttonClass()} to={ADMIN_PATH} onClick={close}>
              {t("acc_admin")}
            </Link>
          )}
          <Button
            onClick={() => {
              close();
              props.onSignOut();
            }}
          >
            {t("acc_out")}
          </Button>
        </div>
      </Sheet>
    </SheetsContext.Provider>
  );
}
