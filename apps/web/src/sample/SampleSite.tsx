import type { LeaderboardFilter, Me, TableInfo } from "@charbarg/protocol";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { ApiRefusal } from "../api/client.ts";
import type { InviteNote } from "../api/invited.ts";
import { useI18n } from "../i18n/I18n.tsx";
import {
  FORGOT_PASSWORD_PATH,
  SIGN_IN_PATH,
} from "../screens/auth/AuthLayout.tsx";
import {
  ACCOUNT_PATH,
  AccountScreen,
} from "../screens/account/AccountScreen.tsx";
import { BadLinkScreen } from "../screens/auth/BadLinkScreen.tsx";
import {
  ForgotPasswordScreen,
  LinkSentScreen,
} from "../screens/auth/ForgotPasswordScreen.tsx";
import { DEBTS_PATH, DebtsScreen } from "../screens/debts/DebtsScreen.tsx";
import { GoodbyeScreen } from "../screens/auth/GoodbyeScreen.tsx";
import { GuestJoinScreen } from "../screens/auth/GuestJoinScreen.tsx";
import { NewPasswordScreen } from "../screens/auth/NewPasswordScreen.tsx";
import { ElsewhereScreen } from "../screens/auth/ElsewhereScreen.tsx";
import { ServerDownScreen } from "../screens/auth/ServerDownScreen.tsx";
import { SignInScreen } from "../screens/auth/SignInScreen.tsx";
import { SignUpScreen } from "../screens/auth/SignUpScreen.tsx";
import { AdminScreen } from "../screens/admin/AdminScreen.tsx";
import { LobbyScreen } from "../screens/lobby/LobbyScreen.tsx";
import { StatsScreen } from "../screens/stats/StatsScreen.tsx";
import { InviteNotes } from "../screens/shell/InviteNotes.tsx";
import type { SiteShellData } from "../screens/shell/SiteShell.tsx";
import { ADMIN_PATH, SiteShell } from "../screens/shell/SiteShell.tsx";
import { HokmTableScreen } from "../screens/table/HokmTableScreen.tsx";
import { useToast } from "../ui/Toast.tsx";
import {
  NO_ACCOUNTS,
  sampleAccount,
  sampleAccounts,
  sampleTableAccounts,
} from "./accounts.ts";
import {
  SAMPLE_SETTINGS,
  sampleMembers,
  withSampleChange,
  type SampleMemberChange,
} from "./admin.ts";
import {
  NO_INVITES,
  sampleInvites,
  sampleMemberInvites,
  type SampleAllowance,
} from "./invites.ts";
import { MY_TABLE_ID, sampleNewTable, sampleTables } from "./lobby.ts";
import { SampleCharbargRoutes } from "./charbarg/pages.tsx";
import { SampleHandRoutes } from "./hand/pages.tsx";
import { SampleTwentyOneRoutes } from "./twenty-one/pages.tsx";
import { SampleLeftStampPage } from "./leftStamp.tsx";
import { SampleMomentPage } from "./moments.tsx";
import {
  sampleInvitedTable,
  sampleInviteNote,
  withInvited,
} from "./invited.ts";
import { useSampleMembers } from "./members.ts";
import { sampleMe, samplePeople, useSamplePreferences } from "./people.ts";
import { SampleShelemRoutes } from "./shelem/pages.tsx";
import { SamplePokerRoutes } from "./poker/pages.tsx";
import { SampleSpadesRoutes } from "./spades/pages.tsx";
import { sampleStats, type SampleStatsKind } from "./stats.ts";
import { SAMPLE_SITE } from "./site.ts";
import { NEW_TABLE_ID, useSampleTable, useSampleTalk } from "./table.tsx";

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
export function useSampleShell(
  empty = false,
  /** I am a member with a number of invites, not the admin. */
  allowance?: SampleAllowance,
): SiteShellData {
  const { lang } = useI18n();
  const tables = useSampleTables();
  const [now] = useState(() => Date.now());
  const members = useSampleMembers();
  const me = sampleMe(lang);
  return {
    me: allowance ? { ...me, role: "member" } : me,
    // The member with no invites at all has no table either.
    inviteTable:
      empty && allowance
        ? null
        : (tables.find((table) => table.you.canInvite) ?? null),
    // Only the server can send an email. The form then says "sent".
    onSendInvite: () => {},
    members,
    invites: allowance
      ? sampleMemberInvites(now, allowance)
      : empty
        ? NO_INVITES
        : sampleInvites(now),
    onSignOut: () => {},
  };
}

/**
 * The sample tables with a bot that plays in my seat at "Quick Hokm".
 * `seated`: I sit at my own table too. Without it I sit nowhere.
 */
function withMyBot(
  tables: readonly TableInfo[],
  me: Me,
  seated: boolean,
): TableInfo[] {
  return tables
    .filter((table) => seated || table.you.seat === null)
    .map((table) =>
      table.id === "t2"
        ? {
            ...table,
            status: "playing",
            seats: table.seats.map((seat, at) =>
              at === 3
                ? {
                    kind: "bot",
                    standsInFor: { id: me.id, name: me.name },
                    chips: null,
                  }
                : seat,
            ),
            you: { ...table.you, canSit: !seated },
          }
        : table,
    );
}

/**
 * The sample lobby. `bot` shows a table where a bot plays in my seat:
 * `seat` when I sit nowhere, `busy` when I sit at another table.
 */
export function SampleLobbyPage(props: {
  bot?: "seat" | "busy";
  /** Nothing is owed yet. */
  empty?: boolean;
  /** I am a member with this many invites to the site, not the admin. */
  allowance?: SampleAllowance;
  /**
   * Someone invited me to a table just now. `one`: I sit nowhere, and
   * can sit down there. `two`: I sit at my table, and two people
   * invited me to two tables.
   */
  invited?: "one" | "two";
}) {
  const { t, lang } = useI18n();
  const [now] = useState(() => Date.now());
  const toast = useToast();
  const navigate = useNavigate();
  const { added, addTable } = useSampleSite();
  const shell = useSampleShell(props.empty, props.allowance);
  const all = useSampleTables();
  // The tables I am invited to, and the notes about them that are
  // still open. Only the server can seat a person: a note just closes.
  const invitedTables =
    props.invited === "one"
      ? [sampleInvitedTable(lang, now, "t2", "omid", true)]
      : props.invited === "two"
        ? [
            sampleInvitedTable(lang, now, "t2", "omid", false),
            sampleInvitedTable(lang, now - 20_000, "t4", "nasrin", false),
          ]
        : [];
  const [closed, setClosed] = useState<readonly string[]>([]);
  const close = (note: InviteNote) =>
    setClosed((old) => [...old, note.table.id]);
  const tables = props.empty
    ? []
    : props.bot
      ? withMyBot(all, shell.me, props.bot === "busy")
      : withInvited(all, invitedTables).filter(
          // With one invite I sit nowhere.
          (table) => props.invited !== "one" || table.you.seat === null,
        );
  return (
    <SiteShell
      {...shell}
      inviteTable={props.invited === "one" ? null : shell.inviteTable}
    >
      <InviteNotes
        notes={invitedTables
          .filter((table) => !closed.includes(table.id))
          .map(sampleInviteNote)}
        seatedAt={tables.find((table) => table.you.seat !== null)?.id ?? null}
        hereId={null}
        onSit={close}
        onSee={close}
        onClose={close}
      />
      <LobbyScreen
        me={shell.me}
        site={SAMPLE_SITE}
        tables={tables}
        myTurn
        accounts={props.empty ? NO_ACCOUNTS : sampleAccounts(lang, now)}
        // Only the server can seat a person or let them watch.
        onSit={() => {}}
        onWatch={() => {}}
        onCreateTable={(request, invite) => {
          addTable(
            sampleNewTable(request, shell.me, `new-${added.length + 1}`),
          );
          toast(t("created"));
          // "Open and invite": my sample table, with its invite sheet.
          if (invite) {
            void navigate(`/tables/${NEW_TABLE_ID}`, {
              state: { invite: true },
            });
          }
        }}
        onSendInvite={shell.onSendInvite}
      />
    </SiteShell>
  );
}

/** The sample page of who owes whom. `empty`: nothing is owed yet. */
export function SampleDebtsPage(props: { empty?: boolean }) {
  const { lang } = useI18n();
  const toast = useToast();
  const shell = useSampleShell(props.empty);
  const [now] = useState(() => Date.now());
  return (
    <SiteShell {...shell}>
      <DebtsScreen
        me={shell.me}
        accounts={props.empty ? NO_ACCOUNTS : sampleAccounts(lang, now)}
        loadAccount={async (userId) => sampleAccount(lang, userId, now)}
        loadTable={async () => sampleTableAccounts(lang, now)}
        // Only the server can mark an amount as paid.
        onMarkPaid={async () => toast("—")}
      />
    </SiteShell>
  );
}

/**
 * The sample page of my account. It has no server, so it plays one:
 * the name of another sample person is taken, the current password is
 * "charbarg", and two other devices are signed in.
 */
export function SampleAccountPage() {
  const { lang } = useI18n();
  const shell = useSampleShell();
  const [name, setName] = useState<string | null>(null);
  const [others, setOthers] = useState(2);
  const savePreferences = useSamplePreferences();
  const me = { ...shell.me, name: name ?? shell.me.name };
  const taken = Object.values(samplePeople(lang)).map((one) => one.name);
  return (
    <SiteShell {...shell} me={me}>
      <AccountScreen
        me={me}
        onRename={async (next) => {
          if (next !== shell.me.name && taken.includes(next)) {
            throw new ApiRefusal("name_taken");
          }
          setName(next);
        }}
        onChangePassword={async (current) => {
          if (current !== "charbarg") throw new ApiRefusal("wrong_password");
          setOthers(0);
        }}
        others={others}
        onEndOthers={async () => setOthers(0)}
        onSetPreferences={savePreferences}
        onSignOut={() => {}}
      />
    </SiteShell>
  );
}

export function SampleStatsPage(props: { kind?: SampleStatsKind }) {
  const { lang } = useI18n();
  const shell = useSampleShell();
  const navigate = useNavigate();
  const [now] = useState(() => Date.now());
  const [filter, setFilter] = useState<LeaderboardFilter>("all");
  const sample = sampleStats(lang, now, props.kind);
  return (
    <SiteShell {...shell}>
      <StatsScreen
        me={shell.me}
        site={SAMPLE_SITE}
        stats={sample.stats}
        board={sample.board(filter)}
        filter={filter}
        onFilter={setFilter}
        history={sample.history}
        hasOlder={false}
        onOlder={async () => {}}
        onSeeTables={() => void navigate("/")}
      />
    </SiteShell>
  );
}

/**
 * A table of the sample: the Hokm table of the design in the middle of a
 * hand (`t1`), or my own table before the game (`new`).
 */
export function SampleTablePage() {
  const { t, lang } = useI18n();
  const { tableId = MY_TABLE_ID } = useParams();
  const [search] = useSearchParams();
  const table = useSampleTable(
    lang,
    tableId,
    search.get("seed"),
    search.get("people") === "4",
  );
  const talk = useSampleTalk(lang, table.table);
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <HokmTableScreen
      me={sampleMe(lang)}
      {...table}
      inviteAtStart={
        (location.state as { invite?: boolean } | null)?.invite === true
      }
      {...talk}
      connected
      // The page of who owes whom is not built yet.
      onSeeAccounts={() => {}}
      onLeave={() => {
        toast(t("tb_left"));
        void navigate("/");
      }}
    />
  );
}

function KeyedTablePage() {
  const { tableId } = useParams();
  return <SampleTablePage key={tableId} />;
}

export function SampleAdminPage() {
  const { lang } = useI18n();
  const shell = useSampleShell();
  // What the admin did for single members on this page. There is no
  // server here, so the page keeps it until it is loaded again.
  const [changes, setChanges] = useState<Record<string, SampleMemberChange>>(
    {},
  );
  const change = (id: string, more: SampleMemberChange) =>
    setChanges((old) => ({ ...old, [id]: { ...old[id], ...more } }));
  return (
    <SiteShell {...shell}>
      <AdminScreen
        settings={SAMPLE_SETTINGS}
        members={sampleMembers(lang).map((member) =>
          withSampleChange(member, changes[member.id]),
        )}
        // Only the server can save these.
        onSaveCurrency={async () => {}}
        onSetInviteLimit={async () => {}}
        onSetMemberLimit={async (id, own) => change(id, { own })}
        onRenewInvites={async (id) => change(id, { renewedAt: Date.now() })}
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
        element={<NewPasswordScreen email="ali@example.com" onSave={nothing} />}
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
              table: sampleTables(lang)[0]!,
              invitedBy: p.shirin.name,
            }}
            onJoin={nothing}
          />
        }
      />
      <Route
        path="/signin-saved"
        element={<SignInScreen saved onSignIn={nothing} />}
      />
      <Route
        path="/goodbye"
        element={
          <GoodbyeScreen
            table={sampleTables(lang)[0]!}
            kind="ended"
            accounts={[p.babak, p.mina].map((user) => ({
              user: { ...user, guest: false },
              balance: -2000,
              games: 1,
              lastAt: 0,
            }))}
            email="sina@example.com"
            onAsk={async () => true}
            onSignIn={() => {}}
          />
        }
      />
      <Route
        path="/goodbye-bot"
        element={
          <GoodbyeScreen
            table={sampleTables(lang)[0]!}
            kind="bot"
            accounts={[]}
            email="sina@example.com"
            onAsk={async () => false}
            onSignIn={() => {}}
          />
        }
      />
      <Route path="/bad-link" element={<BadLinkScreen kind="signup" />} />
      <Route path="/bad-link-reset" element={<BadLinkScreen kind="reset" />} />
      <Route path="/bad-link-guest" element={<BadLinkScreen kind="guest" />} />
      <Route
        path="/elsewhere"
        element={<ElsewhereScreen what="site" onTakeBack={() => {}} />}
      />
      <Route
        path="/server-down"
        element={<ServerDownScreen onRetry={() => {}} />}
      />
    </>
  );
}

/** The sample tables: every address that shows a table of a trick game. */
function sampleTableRoutes() {
  return (
    <>
      {/* The key gives each table its own game. */}
      <Route path="/tables/:tableId" element={<KeyedTablePage />} />
      <Route path="/moments/:moment" element={<SampleMomentPage />} />
      <Route path="/shelem/*" element={<SampleShelemRoutes />} />
      <Route path="/spades/*" element={<SampleSpadesRoutes />} />
      {/* Samples of a larger hand, for review. */}
      <Route path="/hand/*" element={<SampleHandRoutes />} />
    </>
  );
}

/** The sizes of the samples of larger cards in the middle. */
const MIDDLE_SIZES = ["1", "2", "3"];

/**
 * Samples of larger cards in the middle, for review, at
 * /sample/middle/<size>/<a sample table>: the same sample tables in a
 * box that asks for a size (`TrickSizes.css`). `today` is the size of
 * the site. Example: /sample/middle/2/moments/trick-four.
 */
function SampleMiddlePage() {
  const { size = "" } = useParams();
  if (size !== "today" && !MIDDLE_SIZES.includes(size)) {
    return <Navigate to="/" replace />;
  }
  return (
    <div className={size === "today" ? undefined : `middle-${size}`}>
      <Routes>
        {sampleTableRoutes()}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

export function SampleRoutes() {
  return (
    <SampleSiteProvider>
      <Routes>
        <Route path="/" element={<SampleLobbyPage />} />
        <Route path="/bot-seat" element={<SampleLobbyPage bot="seat" />} />
        <Route path="/bot-busy" element={<SampleLobbyPage bot="busy" />} />
        <Route path="/empty" element={<SampleLobbyPage empty />} />
        {/* Someone invited me to a table: the note, and the table that
            stands first in the list with its mark. */}
        <Route path="/invited" element={<SampleLobbyPage invited="one" />} />
        <Route
          path="/invited-two"
          element={<SampleLobbyPage invited="two" />}
        />
        {/* A member and their invites to the site: some left, none left
            (with a table to invite to), and a number of 0 (with none). */}
        <Route
          path="/invites-some"
          element={<SampleLobbyPage allowance="some" />}
        />
        <Route
          path="/invites-none"
          element={<SampleLobbyPage allowance="none" />}
        />
        <Route
          path="/invites-zero"
          element={<SampleLobbyPage empty allowance="zero" />}
        />
        <Route path="/stats" element={<SampleStatsPage />} />
        <Route path="/stats-empty" element={<SampleStatsPage kind="site" />} />
        <Route path="/stats-empty-me" element={<SampleStatsPage kind="me" />} />
        <Route path={DEBTS_PATH} element={<SampleDebtsPage />} />
        <Route path="/debts-empty" element={<SampleDebtsPage empty />} />
        {sampleTableRoutes()}
        <Route path="/middle/:size/*" element={<SampleMiddlePage />} />
        <Route path="/charbarg/*" element={<SampleCharbargRoutes />} />
        <Route path="/twenty-one/*" element={<SampleTwentyOneRoutes />} />
        <Route path="/poker/*" element={<SamplePokerRoutes />} />
        <Route path={ADMIN_PATH} element={<SampleAdminPage />} />
        <Route path="/left-stamp" element={<SampleLeftStampPage />} />
        <Route path={ACCOUNT_PATH} element={<SampleAccountPage />} />
        {SampleAuthRoutes()}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </SampleSiteProvider>
  );
}
