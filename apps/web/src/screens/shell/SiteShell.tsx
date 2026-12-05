import type { Me, TableInfo } from "@charbarg/protocol";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useI18n } from "../../i18n/I18n.tsx";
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
}

type OpenSheet = { kind: "ledger" } | { kind: "invite"; to: InviteDraft["to"] };

/**
 * The frame of the main pages: the top bar, the page, and on the phone the
 * bottom bar. It also owns the two sheets that the bottom bar opens:
 * who owes whom, and invite a friend.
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
    </SheetsContext.Provider>
  );
}
