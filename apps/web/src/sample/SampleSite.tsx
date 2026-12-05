import type { ReactionServerMessage, TableInfo } from "@charbarg/protocol";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Navigate, Route, Routes } from "react-router";
import { useI18n } from "../i18n/I18n.tsx";
import {
  FORGOT_PASSWORD_PATH,
  SIGN_IN_PATH,
} from "../screens/auth/AuthLayout.tsx";
import { BadLinkScreen } from "../screens/auth/BadLinkScreen.tsx";
import {
  ForgotPasswordScreen,
  LinkSentScreen,
} from "../screens/auth/ForgotPasswordScreen.tsx";
import { GuestJoinScreen } from "../screens/auth/GuestJoinScreen.tsx";
import { NewPasswordScreen } from "../screens/auth/NewPasswordScreen.tsx";
import { SignInScreen } from "../screens/auth/SignInScreen.tsx";
import { SignUpScreen } from "../screens/auth/SignUpScreen.tsx";
import { AdminScreen } from "../screens/admin/AdminScreen.tsx";
import { LobbyScreen } from "../screens/lobby/LobbyScreen.tsx";
import { StatsScreen } from "../screens/stats/StatsScreen.tsx";
import type { SiteShellData } from "../screens/shell/SiteShell.tsx";
import { ADMIN_PATH, SiteShell } from "../screens/shell/SiteShell.tsx";
import type { ChatLine } from "../screens/table/Chat.tsx";
import {
  HokmTableScreen,
  type TableVoice,
} from "../screens/table/HokmTableScreen.tsx";
import { useToast } from "../ui/Toast.tsx";
import { SAMPLE_SETTINGS, sampleMembers } from "./admin.ts";
import { sampleChat, sampleReaction, useSampleHokm } from "./hokm.ts";
import {
  MY_TABLE_ID,
  sampleDebts,
  sampleNewTable,
  sampleTables,
} from "./lobby.ts";
import { sampleMe, samplePeople } from "./people.ts";
import { sampleStats } from "./stats.ts";
import { SAMPLE_SITE } from "./site.ts";

/*
 * The pages of the site, fed with sample data, under the address /sample.
 * They need no server. They are for review: every screen with enough
 * data to look at, and the Hokm table in the middle of a hand.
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
function SampleSiteProvider(props: { children: ReactNode }) {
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
    onSignOut: () => {},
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

/** The table where I sit in the sample: the Hokm table of the design. */
export function SampleTablePage() {
  const { lang } = useI18n();
  const me = sampleMe(lang);
  const table = sampleTables(lang).find((one) => one.id === MY_TABLE_ID)!;
  const mySeat = table.you.seat ?? 0;
  const game = useSampleHokm(table);

  // What I wrote in this visit, after the sample lines.
  const [sent, setSent] = useState<readonly ChatLine[]>([]);
  const [reaction, setReaction] = useState<ReactionServerMessage | null>(null);
  // There is no audio in the sample. Shirin (seat 2) shows as talking.
  const [voice, setVoice] = useState<TableVoice>({
    micOn: true,
    talking: [2],
    muted: [],
  });

  return (
    <HokmTableScreen
      me={me}
      table={table}
      game={game.message}
      chat={[...sampleChat(lang), ...sent]}
      reaction={reaction}
      voice={table.voice ? voice : null}
      onAction={game.act}
      onSendChat={(text) =>
        setSent((old) => [
          ...old,
          {
            kind: "message",
            message: {
              id: `mine-${old.length}`,
              from: me,
              text,
              at: Date.now(),
            },
          },
        ])
      }
      onReact={(kind) => setReaction(sampleReaction(me, mySeat, kind))}
      onToggleMic={() => setVoice((old) => ({ ...old, micOn: !old.micOn }))}
      onToggleMute={(seat) =>
        setVoice((old) => ({
          ...old,
          muted: old.muted.includes(seat)
            ? old.muted.filter((one) => one !== seat)
            : [...old.muted, seat],
        }))
      }
    />
  );
}

export function SampleAdminPage() {
  const { lang } = useI18n();
  const shell = useSampleShell();
  return (
    <SiteShell {...shell}>
      <AdminScreen
        settings={SAMPLE_SETTINGS}
        members={sampleMembers(lang)}
        // Only the server can save these.
        onSaveCurrency={async () => {}}
        onSetInviteLimit={async () => {}}
      />
    </SiteShell>
  );
}

/** The address under which the sample pages are. */
export const SAMPLE_BASE = "/sample";

/** The getting-in pages with sample data. Their buttons lead nowhere. */
function SampleAuthRoutes() {
  const { lang } = useI18n();
  const p = samplePeople(lang);
  const nothing = async () => {};
  return (
    <>
      <Route
        path={SIGN_IN_PATH}
        element={<SignInScreen onSignIn={nothing} />}
      />
      <Route
        path={FORGOT_PASSWORD_PATH}
        element={<ForgotPasswordScreen onSend={nothing} />}
      />
      <Route
        path="/link-sent"
        element={<LinkSentScreen email="ali@example.com" />}
      />
      <Route
        path="/reset-password"
        element={<NewPasswordScreen onSave={nothing} />}
      />
      <Route
        path="/join"
        element={
          <SignUpScreen
            invite={{ email: "sina@example.com", invitedBy: p.shirin.name }}
            onCreate={nothing}
          />
        }
      />
      <Route
        path="/guest"
        element={
          <GuestJoinScreen
            invite={{
              email: "sina@example.com",
              table: {
                id: MY_TABLE_ID,
                name: sampleTables(lang)[0]!.name,
                game: "hokm",
              },
              invitedBy: p.shirin.name,
            }}
            onJoin={nothing}
          />
        }
      />
      <Route path="/bad-link" element={<BadLinkScreen />} />
    </>
  );
}

export function SampleRoutes() {
  return (
    <SampleSiteProvider>
      <Routes>
        <Route path="/" element={<SampleLobbyPage />} />
        <Route path="/stats" element={<SampleStatsPage />} />
        <Route path="/tables/:tableId" element={<SampleTablePage />} />
        <Route path={ADMIN_PATH} element={<SampleAdminPage />} />
        {SampleAuthRoutes()}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </SampleSiteProvider>
  );
}
