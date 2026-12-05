import { API, type TableInfo } from "@charbarg/protocol";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { call, failureCode } from "../api/client.ts";
import { errorKeyOf } from "../api/errorText.ts";
import { useLoad } from "../api/useLoad.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { sampleDebts } from "../sample/lobby.ts";
import { sampleStats } from "../sample/stats.ts";
import { AdminScreen } from "../screens/admin/AdminScreen.tsx";
import { BadLinkScreen } from "../screens/auth/BadLinkScreen.tsx";
import { ServerDownScreen } from "../screens/auth/ServerDownScreen.tsx";
import type { InviteDraft } from "../screens/lobby/InviteForm.tsx";
import { LobbyScreen, tablePath } from "../screens/lobby/LobbyScreen.tsx";
import { SiteShell } from "../screens/shell/SiteShell.tsx";
import { StatsScreen } from "../screens/stats/StatsScreen.tsx";
import { TableRoomScreen } from "../screens/table/TableRoomScreen.tsx";
import { useMe, useSession } from "../session/Session.tsx";
import { useToast } from "../ui/Toast.tsx";

/*
 * The pages behind the sign-in, wired to the server.
 * Each one gives a screen of src/screens its data and its callbacks.
 */

/** How often a page asks the server again, in milliseconds. */
const REFRESH_MS = 4000;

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
 * What the frame of the main pages needs.
 * Who owes whom has no calls on the server yet, so it shows sample data,
 * with the signed-in person in the place of the sample person.
 */
function useShell(tables: readonly TableInfo[]) {
  const { me } = useMe();
  const { lang } = useI18n();
  const { signOut } = useSession();
  return {
    me,
    debts: sampleDebts(lang, me),
    inviteTable: tables.find((table) => table.you.canInvite) ?? null,
    onSendInvite: useSendInvite(),
    onSignOut: () => void signOut(),
  };
}

/** The tables I may see. The page asks again every few seconds. */
function useTables() {
  return useLoad(
    async () => (await call(API.listTables, null)).tables,
    "tables",
    { everyMs: REFRESH_MS },
  );
}

export function LobbyPage() {
  const { me, site } = useMe();
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const tables = useTables();
  const list = tables.state.status === "ok" ? tables.state.data : [];
  const shell = useShell(list);

  if (tables.state.status === "failed") {
    return <ServerDownScreen onRetry={() => void tables.reload()} />;
  }
  return (
    <SiteShell {...shell}>
      {tables.state.status === "ok" && (
        <LobbyScreen
          me={me}
          site={site}
          tables={list}
          debts={shell.debts}
          onSit={async (table) => {
            try {
              await call(API.sitDown, {}, { tableId: table.id });
              navigate(tablePath(table));
            } catch (error) {
              toast(t(errorKeyOf(error)));
              void tables.reload();
            }
          }}
          onWatch={(table) => navigate(tablePath(table))}
          onCreateTable={async (request) => {
            const { table } = await call(API.createTable, request);
            toast(t("created"));
            navigate(tablePath(table));
          }}
          onSendInvite={shell.onSendInvite}
        />
      )}
    </SiteShell>
  );
}

/** The stats page. The server has no calls for it yet: it shows sample data. */
export function StatsPage() {
  const { me, site } = useMe();
  const { lang } = useI18n();
  const tables = useTables();
  const shell = useShell(tables.state.status === "ok" ? tables.state.data : []);
  const [now] = useState(() => Date.now());
  return (
    <SiteShell {...shell}>
      <StatsScreen
        me={me}
        site={site}
        stats={sampleStats(lang, now, me)}
        // The page with all games is not designed yet.
        onSeeAllGames={() => {}}
      />
    </SiteShell>
  );
}

/** One table, before live play is wired. */
export function TablePage() {
  const { tableId = "" } = useParams();
  const { me } = useMe();
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const sendInvite = useSendInvite();
  const table = useLoad(
    async () => (await call(API.getTable, null, { tableId })).table,
    tableId,
    { everyMs: REFRESH_MS, dropOn: ["not_found", "table_closed"] },
  );
  const guest = me.role === "guest";

  // A table that is gone, or that I may not see: back to the lobby.
  const gone =
    table.state.status === "failed" && table.state.code !== "network";
  useEffect(() => {
    if (!gone || guest) return;
    toast(t("tb_gone"));
    navigate("/", { replace: true });
  }, [gone, guest, navigate, toast, t]);

  if (table.state.status === "loading") return null;
  if (table.state.status === "failed") {
    if (table.state.code === "network") {
      return <ServerDownScreen onRetry={() => void table.reload()} />;
    }
    return guest ? <BadLinkScreen reason="tb_gone" /> : null;
  }
  return (
    <TableRoomScreen
      me={me}
      table={table.state.data}
      onSit={async () => {
        try {
          await call(API.sitDown, {}, { tableId });
        } finally {
          await table.reload();
        }
      }}
      onLeave={async () => {
        try {
          await call(API.leaveTable, null, { tableId });
        } catch (error) {
          // No seat any more counts as left.
          if (failureCode(error) !== "not_seated") throw error;
        }
        if (guest) return table.reload();
        toast(t("tb_left"));
        navigate("/", { replace: true });
      }}
      onSendInvite={sendInvite}
    />
  );
}

/** The admin settings. Only the admin gets here. */
export function AdminPage() {
  const { reload } = useSession();
  const tables = useTables();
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
        />
      )}
    </SiteShell>
  );
}
