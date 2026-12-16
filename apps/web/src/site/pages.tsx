import {
  API,
  GAME_RULES,
  INVITE_ADDRESS_PARAM,
  type AccountSummary,
  type LeaderboardFilter,
  type TableInfo,
} from "@charbarg/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { call, failureCode, holdLoggedOut } from "../api/client.ts";
import { errorKey, errorKeyOf } from "../api/errorText.ts";
import { useLobbyTables } from "../api/useLive.ts";
import { useLoad } from "../api/useLoad.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { AdminScreen } from "../screens/admin/AdminScreen.tsx";
import { SIGN_IN_PATH } from "../screens/auth/AuthLayout.tsx";
import { BadLinkScreen } from "../screens/auth/BadLinkScreen.tsx";
import {
  GoodbyeScreen,
  type GoodbyeKind,
} from "../screens/auth/GoodbyeScreen.tsx";
import { ElsewhereScreen } from "../screens/auth/ElsewhereScreen.tsx";
import { ServerDownScreen } from "../screens/auth/ServerDownScreen.tsx";
import { AccountScreen } from "../screens/account/AccountScreen.tsx";
import { DEBTS_PATH, DebtsScreen } from "../screens/debts/DebtsScreen.tsx";
import type { InviteDraft } from "../screens/lobby/InviteForm.tsx";
import type { TableMembers } from "../screens/lobby/MemberPicker.tsx";
import { LobbyScreen, tablePath } from "../screens/lobby/LobbyScreen.tsx";
import { SiteShell } from "../screens/shell/SiteShell.tsx";
import { StatsScreen } from "../screens/stats/StatsScreen.tsx";
import { TableRoomScreen } from "../screens/table/TableRoomScreen.tsx";
import { guestEmailOf } from "../session/guestEmail.ts";
import { useMe, useSession } from "../session/Session.tsx";
import { useToast } from "../ui/Toast.tsx";
import { Waiting } from "../ui/Waiting.tsx";
import { useHistory, useLeaderboard } from "./statsData.ts";
import { TABLE_SCREENS } from "./tableScreens.tsx";
import { leaveKind } from "../screens/table/moments/Leave.tsx";
import { standInSeat } from "../screens/table/seats.ts";
import { useTableVoice } from "../voice/useTableVoice.ts";
import { useTableSocket } from "./tableSocket.ts";

/*
 * The pages behind the sign-in, wired to the server.
 * Each one gives a screen of src/screens its data and its callbacks.
 */

/** Send an invite: to the site, or to a table. */
function useSendInvite(): (invite: InviteDraft) => Promise<void> {
  const { lang } = useI18n();
  return async (invite) => {
    if (invite.to === "table" && invite.tableId !== null) {
      await call(
        API.inviteToTable,
        { email: invite.email, locale: lang },
        { tableId: invite.tableId },
      );
    } else {
      await call(API.createInvite, { email: invite.email, locale: lang });
    }
  };
}

/**
 * What the lobby tells the page of a table it just opened with "Open
 * and invite": show the invite sheet first.
 */
const INVITE_FIRST = { invite: true };

/**
 * The members of the site, for the invite form of a table: the list by
 * name, and the call that invites the chosen ones. A guest has no such
 * list.
 */
const TABLE_MEMBERS: TableMembers = {
  load: async (tableId) =>
    (await call(API.listTablePeople, null, { tableId })).people,
  invite: (tableId, userIds) =>
    call(API.inviteMembers, { userIds }, { tableId }),
};

/**
 * Who owes whom, as the server says it. The server counts the games
 * that ended before each read, so a page asks when it opens. `null`
 * until the answer is here.
 */
function useAccounts() {
  const accounts = useLoad(() => call(API.getAccounts, null), "accounts");
  return {
    accounts: accounts.state.status === "ok" ? accounts.state.data : null,
    reload: accounts.reload,
  };
}

/** What the frame of the main pages needs. */
function useShell(tables: readonly TableInfo[]) {
  const { me } = useMe();
  const { signOut } = useSession();
  const sendInvite = useSendInvite();
  // The invites I sent, for the quiet line under the invite form and
  // for the list behind it.
  const invites = useLoad(() => call(API.listInvites, null), "invites");
  const { reload } = invites;
  return {
    me,
    inviteTable: tables.find((table) => table.you.canInvite) ?? null,
    onSendInvite: async (invite: InviteDraft) => {
      await sendInvite(invite);
      // The new invite is in the list, and counts.
      void reload();
    },
    invites:
      invites.state.status === "ok"
        ? invites.state.data
        : invites.state.status === "loading"
          ? null
          : ("failed" as const),
    members: me.role === "guest" ? null : TABLE_MEMBERS,
    onSignOut: () => void signOut(),
  };
}

export function LobbyPage() {
  const { me, site } = useMe();
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const tables = useLobbyTables();
  const list = tables.state.status === "ok" ? tables.state.data : [];
  const shell = useShell(list);
  const { accounts, reload } = useAccounts();
  // A match that bots finish for me ends without me at the table: when
  // that table is gone from the list, its result may be in my accounts.
  const botTableId =
    list.find((table) => standInSeat(table, me.id) !== null)?.id ?? null;
  const lastBotTable = useRef(botTableId);
  useEffect(() => {
    if (lastBotTable.current !== null && botTableId === null) void reload();
    lastBotTable.current = botTableId;
  }, [botTableId, reload]);

  // The email about a guest who asks for an invite links to the lobby
  // with the address of the guest: the invite form opens with it.
  const [params, setParams] = useSearchParams();
  const inviteEmail =
    params.get(INVITE_ADDRESS_PARAM)?.trim().slice(0, 254) || null;
  const forgetInviteEmail = () =>
    setParams(
      (old) => {
        old.delete(INVITE_ADDRESS_PARAM);
        return old;
      },
      { replace: true },
    );

  if (tables.replaced) {
    // The list would go stale without a word: the page says why.
    return <ElsewhereScreen what="site" onTakeBack={tables.takeBack} />;
  }
  if (tables.state.status === "failed") {
    return <ServerDownScreen onRetry={tables.retry} />;
  }
  return (
    <SiteShell
      {...shell}
      inviteEmail={inviteEmail}
      onInviteEmailUsed={forgetInviteEmail}
    >
      {tables.state.status === "loading" && <Waiting />}
      {tables.state.status === "ok" && (
        <LobbyScreen
          me={me}
          site={site}
          tables={list}
          accounts={accounts}
          onSit={async (table) => {
            try {
              await call(API.sitDown, {}, { tableId: table.id });
              // I took my seat back from the bot that played for me.
              if (standInSeat(table, me.id) !== null) toast(t("sb_done"));
              navigate(tablePath(table));
            } catch (error) {
              toast(t(errorKeyOf(error)));
            }
          }}
          onWatch={(table) => navigate(tablePath(table))}
          onCreateTable={async (request, invite) => {
            const { table } = await call(API.createTable, request);
            toast(t("created"));
            // "Open and invite": the table opens with its invite sheet.
            navigate(tablePath(table), {
              state: invite ? INVITE_FIRST : null,
            });
          }}
          onSendInvite={shell.onSendInvite}
        />
      )}
    </SiteShell>
  );
}

/**
 * My account: my name, my password, my language, and where else I am
 * signed in. A guest has no such page: the guard sends a guest to their
 * table.
 */
export function AccountPage() {
  const { me } = useMe();
  const { enter, setPreferences } = useSession();
  const tables = useLobbyTables();
  const shell = useShell(tables.state.status === "ok" ? tables.state.data : []);
  const logins = useLoad(() => call(API.getOtherLogins, null), "logins");
  const { reload } = logins;
  return (
    <SiteShell {...shell}>
      <AccountScreen
        me={me}
        onRename={async (name) => {
          const { user } = await call(API.updateMe, { name });
          await enter(user);
        }}
        onChangePassword={async (currentPassword, newPassword) => {
          await call(API.changePassword, { currentPassword, newPassword });
          // A new password ends every other login of the account.
          await reload();
        }}
        others={logins.state.status === "ok" ? logins.state.data.others : null}
        onEndOthers={async () => {
          await call(API.endOtherLogins, null);
          await reload();
        }}
        onSetPreferences={setPreferences}
        onSignOut={shell.onSignOut}
      />
    </SiteShell>
  );
}

/** Who owes whom: my accounts, the lines behind each, and mark as paid. */
export function DebtsPage() {
  const { me } = useMe();
  const tables = useLobbyTables();
  const shell = useShell(tables.state.status === "ok" ? tables.state.data : []);
  const { accounts, reload } = useAccounts();
  const loadAccount = useCallback(
    (userId: string) => call(API.getAccount, null, { userId }),
    [],
  );
  const loadTable = useCallback(
    (tableId: string) => call(API.getTableAccounts, null, { tableId }),
    [],
  );
  return (
    <SiteShell {...shell}>
      <DebtsScreen
        me={me}
        accounts={accounts}
        loadAccount={loadAccount}
        loadTable={loadTable}
        onMarkPaid={async (userId, amount) => {
          await call(API.markPaid, { amount }, { userId });
          // The totals and the lines of that account are read again.
          await reload();
        }}
      />
    </SiteShell>
  );
}

/**
 * The stats page: my numbers, the leaderboard of the members, and my
 * games that are over.
 */
export function StatsPage() {
  const { me, site } = useMe();
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const tables = useLobbyTables();
  const shell = useShell(tables.state.status === "ok" ? tables.state.data : []);
  const stats = useLoad(() => call(API.getStats, null), "stats");
  const history = useHistory();
  const [filter, setFilter] = useState<LeaderboardFilter>("all");
  // The leaderboard is for members: the server refuses a guest.
  const member = me.role !== "guest";
  const { board, failed, retry } = useLeaderboard(filter, member);

  const noAnswer =
    stats.state.status === "failed" ||
    history.state.status === "failed" ||
    (board === null && failed !== null);
  if (noAnswer) {
    return (
      <ServerDownScreen
        onRetry={async () => {
          retry();
          await Promise.all([stats.reload(), history.reload()]);
        }}
      />
    );
  }
  const ready =
    stats.state.status === "ok" &&
    history.state.status === "ok" &&
    (board !== null || !member);
  return (
    <SiteShell {...shell}>
      {ready && stats.state.status === "ok" && (
        <StatsScreen
          me={me}
          site={site}
          stats={stats.state.data}
          board={board}
          // Until the board of a new filter is here, the one before shows.
          filter={failed === null ? filter : (board?.game ?? filter)}
          onFilter={(game) => {
            setFilter(game);
            // The same filter again, after no answer: ask again.
            if (failed !== null) retry();
          }}
          history={history.games}
          hasOlder={history.hasOlder}
          onOlder={async () => {
            try {
              await history.older();
            } catch (error) {
              toast(t(errorKeyOf(error)));
            }
          }}
          onSeeTables={() => void navigate("/")}
        />
      )}
    </SiteShell>
  );
}

/**
 * One table, live over its socket: before the game, the game, its end.
 * Sit down, leave, start and invite are calls. Playing, chat and
 * reactions go over the socket.
 */
export function TablePage() {
  const { tableId = "" } = useParams();
  const { me, site } = useMe();
  const { signOut, enter, setPreferences } = useSession();
  // A guest who left the table: the goodbye page, with what is kept.
  const [bye, setBye] = useState<{
    kind: GoodbyeKind;
    table: TableInfo;
    accounts: AccountSummary[] | null;
  } | null>(null);
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  // I came from "Open and invite": the invite sheet opens by itself,
  // once. The address forgets it, so a page that is loaded again, or
  // the Back button, does not open the sheet a second time.
  const location = useLocation();
  const cameToInvite =
    (location.state as { invite?: boolean } | null)?.invite === true;
  const [inviteFirst] = useState(cameToInvite);
  const address = location.pathname + location.search;
  useEffect(() => {
    if (cameToInvite) void navigate(address, { replace: true, state: null });
  }, [cameToInvite, navigate, address]);
  const sendInviteNow = useSendInvite();
  // My invites to the site, for the invite sheet of the table: a member
  // with none left reads that there. A guest cannot invite at all.
  const myInvites = useLoad(
    async () => (me.role === "guest" ? null : call(API.listInvites, null)),
    `invites:${me.id}`,
  );
  const reloadInvites = myInvites.reload;
  const sendInvite = async (invite: InviteDraft) => {
    await sendInviteNow(invite);
    // An invite to the site counts against what is left.
    void reloadInvites();
  };
  const invites = myInvites.state.status === "ok" ? myInvites.state.data : null;
  // A guest who left reads the goodbye page. The table may close a
  // moment later, and the login of the guest ends with it: the page
  // must not hear that, or it would go to the sign-in.
  const { live, act, sendChat, react, forgetGame, retry, takeBack } =
    useTableSocket(tableId, bye === null);
  // The same holds for every call from that page: "not logged in" is
  // no reason to leave it.
  const saidBye = bye !== null;
  useEffect(() => (saidBye ? holdLoggedOut() : undefined), [saidBye]);
  const voice = useTableVoice(me, live.table);
  // A guest changes their name at the table: they have no account page.
  const rename = async (name: string) => {
    const { user } = await call(API.updateMe, { name });
    await enter(user);
  };
  const guest = me.role === "guest";

  // When a match is over, the server says what it added to who owes
  // whom. A hand at a table of hands (poker, 21) adds nothing by itself.
  const matches =
    live.table !== null && GAME_RULES[live.table.game].stake === "match";
  const overId = matches ? (live.over?.gameId ?? null) : null;
  const accounts = useLoad(
    async () =>
      overId === null
        ? null
        : call(API.getGameAccounts, null, { gameId: overId }),
    overId ?? "",
  );

  // A bot plays in my seat here, and I cannot take it back: I sit at
  // another table now. The page asks which one, to lead there.
  const seatHeld =
    live.table !== null &&
    live.table.you.seat === null &&
    standInSeat(live.table, me.id) !== null;
  const busy = seatHeld && !live.table?.you.canSit;
  const mine = useLoad(
    async () => (busy ? call(API.listTables, null) : null),
    busy ? "busy" : "",
  );
  const otherTable =
    busy && mine.state.status === "ok"
      ? (mine.state.data?.tables.find((one) => one.you.seat !== null) ?? null)
      : null;

  // I was away too long and my match ended there (a table with no
  // bots). When I come back, the page asks the server how it ended.
  const left = live.table?.you.left ?? null;
  const missedId =
    live.table !== null &&
    live.table.you.seat === null &&
    live.game === null &&
    left?.why === "away"
      ? left.gameId
      : null;
  const missed = useLoad(
    async () =>
      missedId === null
        ? null
        : call(API.getGameAccounts, null, { gameId: missedId }),
    missedId ?? "",
  );
  // The layer about it shows until it is put away.
  const [closedMissed, setClosedMissed] = useState<string | null>(null);
  const missedGame =
    missedId !== null &&
    missedId !== closedMissed &&
    missed.state.status === "ok" &&
    missed.state.data?.reason === "player_left" &&
    missed.state.data.leftBy?.id === me.id
      ? missed.state.data
      : null;

  // The table is open in too many other tabs, and the server closed this
  // page. It stays as it is and does not connect by itself.
  const replaced = live.status === "closed" && live.reason === "replaced";
  // A table that is gone, or that I may not see: back to the lobby.
  // A login that ended is not that: the session leads to the sign-in.
  const gone =
    live.status === "closed" && !replaced && live.reason !== "unauthorized";
  useEffect(() => {
    if (!gone || guest) return;
    toast(t("tb_gone"));
    navigate("/", { replace: true });
  }, [gone, guest, navigate, toast, t]);

  // The server refused something I sent over the socket.
  const { refusal } = live;
  useEffect(() => {
    if (refusal) toast(t(errorKey(refusal.code)));
  }, [refusal, toast, t]);

  if (bye) {
    return (
      <GoodbyeScreen
        table={bye.table}
        kind={bye.kind}
        accounts={bye.accounts}
        email={guestEmailOf(me.id)}
        onAsk={async () => (await call(API.askHostForInvite, null)).sent}
        onSignIn={() => {
          // A guest is logged in as a guest: that ends first.
          void signOut().then(() => navigate(SIGN_IN_PATH));
        }}
      />
    );
  }
  if (gone)
    return guest ? <BadLinkScreen kind="guest" reason="tb_gone" /> : null;
  const { table } = live;
  const slip = accounts.state.status === "ok" ? accounts.state.data : null;
  if (!table) {
    if (replaced) return <ElsewhereScreen what="table" onTakeBack={takeBack} />;
    // The first word of the table has not come: the page says that it
    // waits, and after a while that the site cannot be reached.
    return live.status === "lost" ? (
      <ServerDownScreen onRetry={retry} />
    ) : (
      <Waiting page />
    );
  }

  /** Make a call. A refusal shows as a short note. */
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      toast(t(errorKeyOf(error)));
    }
  };
  /** What I send over the socket is lost when there is no connection. */
  const sent = (ok: boolean) => {
    if (!ok) toast(t("err_network"));
  };
  const sit = () =>
    run(async () => {
      await call(API.sitDown, {}, { tableId });
      // I took my seat back from the bot that played for me.
      if (seatHeld) toast(t("sb_done"));
    });
  const leave = async () => {
    try {
      await call(API.leaveTable, null, { tableId });
    } catch (error) {
      // No seat any more counts as left.
      if (failureCode(error) !== "not_seated") throw error;
    }
    if (guest) {
      // A guest has no lobby: leaving leads to the goodbye page. In a
      // match, a bot plays on, or the match ended there.
      const inMatch = table.status === "playing" && table.you.seat !== null;
      let accounts: AccountSummary[] | null = null;
      try {
        accounts = (await call(API.getAccounts, null)).accounts;
      } catch {
        // The page says goodbye without the amounts.
      }
      // The last person at a table where every other seat was a bot from
      // the start: the table closed at once, with no result.
      const kind = leaveKind(table, inMatch, me.id);
      setBye({
        kind:
          kind === "end"
            ? "ended"
            : kind === "bot" || kind === "bots"
              ? "bot"
              : "left",
        table,
        accounts,
      });
      return;
    }
    toast(t("tb_left"));
    navigate("/", { replace: true });
  };

  // A game with no table screen yet shows the plain page of the table.
  const Screen = TABLE_SCREENS[table.game];
  if (!Screen) {
    return (
      <TableRoomScreen
        me={me}
        table={table}
        onSit={async () => {
          await call(API.sitDown, {}, { tableId });
        }}
        onLeave={leave}
        onSendInvite={sendInvite}
        invites={invites}
        members={guest ? null : TABLE_MEMBERS}
        inviteAtStart={inviteFirst}
      />
    );
  }
  return (
    <Screen
      me={me}
      table={table}
      game={live.game}
      connected={live.status === "open"}
      end={
        live.over && {
          reason: live.over.reason,
          // What the game added to who owes whom, once the server said it.
          debts: slip?.lines ?? null,
          leftBy: slip?.leftBy?.name ?? null,
        }
      }
      chat={live.chat.map((message) => ({ kind: "message", message }))}
      reaction={live.reaction}
      voice={voice.voice}
      onToggleMic={voice.onToggleMic}
      onToggleSound={voice.onToggleSound}
      onToggleMute={voice.onToggleMute}
      onAction={(action) => sent(act(action))}
      onSendChat={(text) => sent(sendChat(text))}
      onReact={(reaction) => sent(react(reaction))}
      onSendInvite={sendInvite}
      invites={invites}
      members={guest ? null : TABLE_MEMBERS}
      inviteAtStart={inviteFirst}
      // The host arranges the seats before a match. A refusal shows
      // in the sheet.
      arrange={{
        swap: async (a, b) =>
          (await call(API.swapSeats, { a, b }, { tableId })).table,
        mix: async () =>
          (await call(API.shuffleSeats, null, { tableId })).table,
      }}
      onStart={() => void run(() => call(API.startGame, null, { tableId }))}
      // The server puts bots in the empty seats when the game starts.
      onFillBots={null}
      onSit={table.you.canSit ? () => void sit() : null}
      otherTable={otherTable}
      onRetry={retry}
      elsewhere={replaced ? takeBack : null}
      seatGraceSeconds={site.seatGraceSeconds}
      idleTurnSeconds={site.idleTurnSeconds}
      awayEnd={
        missedGame && {
          stake: missedGame.stake,
          debts: missedGame.lines,
          onClose: () => setClosedMissed(missedGame.gameId),
          onSeeAccounts: () => navigate(DEBTS_PATH),
        }
      }
      guestEmail={guest ? guestEmailOf(me.id) : null}
      onRename={guest ? rename : undefined}
      onSetPreferences={setPreferences}
      onPlayAgain={forgetGame}
      // The page of who owes whom is not built yet.
      onSeeAccounts={() => navigate(DEBTS_PATH)}
      onLeave={() => void run(leave)}
    />
  );
}

/** The admin settings. Only the admin gets here. */
export function AdminPage() {
  const { reload } = useSession();
  const tables = useLobbyTables();
  const shell = useShell(tables.state.status === "ok" ? tables.state.data : []);
  const admin = useLoad(async () => {
    const [settings, { members }] = await Promise.all([
      call(API.getAdminSettings, null),
      call(API.listMembers, null),
    ]);
    return { settings, members };
  }, "admin");

  if (admin.state.status === "failed") {
    return <ServerDownScreen onRetry={() => void admin.reload()} />;
  }
  return (
    <SiteShell {...shell}>
      {admin.state.status === "ok" && (
        <AdminScreen
          settings={admin.state.data.settings}
          members={admin.state.data.members}
          onSaveCurrency={async (currency) => {
            await call(API.updateAdminSettings, { currency });
            // The whole site shows money in the new currency from now on.
            await Promise.all([admin.reload(), reload()]);
          }}
          onSetInviteLimit={async (inviteLimit) => {
            await call(API.updateAdminSettings, { inviteLimit });
            await admin.reload();
          }}
          onSetMemberLimit={async (userId, inviteLimit) => {
            await call(API.updateMember, { inviteLimit }, { userId });
            await admin.reload();
          }}
          onRenewInvites={async (userId) => {
            await call(API.renewMemberInvites, null, { userId });
            await admin.reload();
          }}
        />
      )}
    </SiteShell>
  );
}
