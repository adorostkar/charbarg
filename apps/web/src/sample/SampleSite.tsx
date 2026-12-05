import type { TableInfo } from "@charbarg/protocol";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { LobbyScreen } from "../screens/lobby/LobbyScreen.tsx";
import { StatsScreen } from "../screens/stats/StatsScreen.tsx";
import type { SiteShellData } from "../screens/shell/SiteShell.tsx";
import { SiteShell } from "../screens/shell/SiteShell.tsx";
import { useToast } from "../ui/Toast.tsx";
import { sampleDebts, sampleNewTable, sampleTables } from "./lobby.ts";
import { sampleMe } from "./people.ts";
import { sampleStats } from "./stats.ts";
import { SAMPLE_SITE } from "./site.ts";

/*
 * The pages of the site, fed with sample data.
 *
 * The screens in src/screens take all they show as props and send all the
 * person does out through callbacks. Wiring the site to the server means
 * to replace this file: get the same props from the server, and send the
 * callbacks to it. Here the callbacks only change the sample data, or do
 * nothing where only the server can act (sit down, watch, send an email).
 */

interface SampleSite {
  /** Tables opened with the new-table form in this visit. */
  added: readonly TableInfo[];
  addTable: (table: TableInfo) => void;
}

const SampleContext = createContext<SampleSite | null>(null);

/** Keeps the sample data that must live on when the page changes. */
export function SampleSiteProvider(props: { children: ReactNode }) {
  const [added, setAdded] = useState<readonly TableInfo[]>([]);
  const value = useMemo<SampleSite>(
    () => ({ added, addTable: (table) => setAdded((old) => [table, ...old]) }),
    [added],
  );
  return (
    <SampleContext.Provider value={value}>
      {props.children}
    </SampleContext.Provider>
  );
}

function useSampleSite(): SampleSite {
  const site = useContext(SampleContext);
  if (!site) throw new Error("this page needs a SampleSiteProvider above it");
  return site;
}

/** The sample tables: my table first, then the new ones, then the rest. */
export function useSampleTables(): TableInfo[] {
  const { lang } = useI18n();
  const { added } = useSampleSite();
  return useMemo(() => {
    const [mine, ...rest] = sampleTables(lang);
    return mine ? [mine, ...added, ...rest] : [...added];
  }, [lang, added]);
}

/** What the shell of the main pages needs, from the sample data. */
export function useSampleShell(): SiteShellData {
  const { lang } = useI18n();
  const tables = useSampleTables();
  return {
    me: sampleMe(lang),
    debts: sampleDebts(lang),
    inviteTable: tables.find((table) => table.you.canInvite) ?? null,
    // Only the server can send an email. The form then says "sent".
    onSendInvite: () => {},
  };
}

export function SampleLobbyPage() {
  const { t } = useI18n();
  const toast = useToast();
  const { added, addTable } = useSampleSite();
  const shell = useSampleShell();
  const tables = useSampleTables();
  return (
    <SiteShell {...shell}>
      <LobbyScreen
        me={shell.me}
        site={SAMPLE_SITE}
        tables={tables}
        myTurn
        debts={shell.debts}
        // Only the server can seat a person or let them watch.
        onSit={() => {}}
        onWatch={() => {}}
        onCreateTable={(request) => {
          addTable(
            sampleNewTable(request, shell.me, `new-${added.length + 1}`),
          );
          toast(t("created"));
        }}
        onSendInvite={shell.onSendInvite}
      />
    </SiteShell>
  );
}

export function SampleStatsPage() {
  const { lang } = useI18n();
  const shell = useSampleShell();
  const [now] = useState(() => Date.now());
  return (
    <SiteShell {...shell}>
      <StatsScreen
        me={shell.me}
        site={SAMPLE_SITE}
        stats={sampleStats(lang, now)}
        // The page with all games is not designed yet.
        onSeeAllGames={() => {}}
      />
    </SiteShell>
  );
}
