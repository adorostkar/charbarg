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
import { InviteForm, type InviteDraft } from "../lobby/InviteForm.tsx";
import { Ledger } from "../lobby/Ledger.tsx";
import type { Debt } from "../lobby/lobby.ts";

/** What the pages inside the shell can open. */
interface SiteSheets {
  /** The full list of who owes whom. */
  openLedger: () => void;
  /** The invite form. `to` is the choice it starts with. */
  openInvite: (to?: InviteDraft["to"]) => void;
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
  debts: readonly Debt[];
  /** The table I can invite people to, if I have one. */
  inviteTable: TableInfo | null;
  onSendInvite: (invite: InviteDraft) => void | Promise<void>;
  onSignOut: () => void;
}

/** Where the admin settings are. Only the admin has the link to it. */
export const ADMIN_PATH = "/admin";

type OpenSheet =
  | { kind: "ledger" }
  | { kind: "invite"; to: InviteDraft["to"] }
  | { kind: "account" };

/**
 * The frame of the main pages: the top bar, the page, and on the phone the
 * bottom bar. It also owns the sheets that the bars open: who owes whom,
 * invite a friend, and my account.
 */
export function SiteShell(props: SiteShellData & { children: ReactNode }) {
  const { t } = useI18n();
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const sheets = useMemo<SiteSheets>(
    () => ({
      openLedger: () => setSheet({ kind: "ledger" }),
      openInvite: (to = "site") => setSheet({ kind: "invite", to }),
    }),
    [],
  );
  const close = () => setSheet(null);

  return (
    <SheetsContext.Provider value={sheets}>
      <TopBar
        userName={props.me.name}
        onAccount={() => setSheet({ kind: "account" })}
        nav={[
          { to: "/", label: t("navTables") },
          { to: "/stats", label: t("tabStats") },
        ]}
      />
      {props.children}
      <TabBar
        items={[
          { key: "tables", label: t("tabTables"), to: "/" },
          { key: "stats", label: t("tabStats"), to: "/stats" },
          { key: "debts", label: t("tabDebts"), onClick: sheets.openLedger },
          {
            key: "invite",
            label: t("tabInvite"),
            onClick: () => sheets.openInvite(),
          },
        ]}
      />
      <Sheet
        open={sheet?.kind === "ledger"}
        onClose={close}
        title={t("ledger")}
      >
        <Ledger debts={props.debts} meId={props.me.id} full />
      </Sheet>
      <Sheet
        open={sheet?.kind === "invite"}
        onClose={close}
        title={t("invite")}
      >
        <InviteForm
          table={props.inviteTable}
          startTo={sheet?.kind === "invite" ? sheet.to : "site"}
          onSend={props.onSendInvite}
        />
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
