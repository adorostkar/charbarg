import {
  fillPath,
  WEB_PATHS,
  type AccountsResponse,
  type CreateTableRequest,
  type Me,
  type SiteInfo,
  type TableInfo,
} from "@charbarg/protocol";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { orderGames } from "../../games.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button, buttonClass } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Medallion } from "../../ui/Medallion.tsx";
import { Panel, SectionHead } from "../../ui/Panel.tsx";
import { Chips } from "../../ui/Pickers.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { DEBTS_PATH } from "../debts/DebtsScreen.tsx";
import { NewTableForm } from "../new-table/NewTableForm.tsx";
import { useSiteSheets } from "../shell/SiteShell.tsx";
import { InviteForm, type InviteDraft } from "./InviteForm.tsx";
import { Ledger } from "./Ledger.tsx";
import {
  botTable,
  freeSeats,
  greetingKey,
  myTable,
  openTablesKey,
  otherTables,
  type GameFilter,
} from "./lobby.ts";
import { TableRow } from "./TableRow.tsx";

/** The path of a table page. */
export function tablePath(table: { id: string }): string {
  return fillPath(WEB_PATHS.table, { tableId: table.id });
}

/**
 * The lobby: the greeting, my table, the table list with its game filter,
 * and on desktop the side column with who owes whom and invite a friend.
 * It goes inside a `SiteShell`.
 */
export function LobbyScreen(props: {
  me: Me;
  site: SiteInfo;
  /** Every table I may see, as the lobby socket sends them. */
  tables: readonly TableInfo[];
  /** Is it my turn at the table where I sit? The banner says so. */
  myTurn?: boolean;
  /** Who owes whom, as the server says it. `null`: not known yet. */
  accounts: AccountsResponse | null;
  /** The time for the greeting. The default is now. */
  now?: Date;
  onSit: (table: TableInfo) => void;
  onWatch: (table: TableInfo) => void;
  /**
   * Open a new table. `invite`: the person wants to choose who to
   * invite as the next step.
   */
  onCreateTable: (
    request: CreateTableRequest,
    invite: boolean,
  ) => void | Promise<void>;
  onSendInvite: (invite: InviteDraft) => void | Promise<void>;
}) {
  const { t, num } = useI18n();
  const sheets = useSiteSheets();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<GameFilter>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [now] = useState(() => props.now ?? new Date());

  const games = orderGames(props.site.games);
  const mine = myTable(props.tables);
  // A table where a bot plays in my seat is mine too, not one of the list.
  const held = botTable(props.tables, props.me.id);
  const list = otherTables(props.tables, filter, props.me.id);
  const countOf = (game: GameFilter) =>
    otherTables(props.tables, game, props.me.id).length;
  const filters: GameFilter[] = ["all", ...games];

  return (
    <main className="lobby">
      <div>
        <div className="page-hello">
          <h1>{t(greetingKey(now), props.me.name)}</h1>
          <p>
            {t(
              openTablesKey(mine !== null, countOf("all"), held !== null),
              countOf("all"),
            )}
          </p>
        </div>

        {mine && (
          <section className="your-table">
            <Medallion half className="your-table__ornament" />
            <div className="your-table__text">
              <div className="label">{t("yourTable")}</div>
              <h2>{mine.name}</h2>
              <p>
                {mine.status !== "playing"
                  ? t("waitN", freeSeats(mine))
                  : t(props.myTurn ? "yourTableSub" : "yourTableInPlay")}
              </p>
            </div>
            <Link className={buttonClass("main")} to={tablePath(mine)}>
              {t("backToSeat")}
            </Link>
          </section>
        )}
        {!mine && held && (
          // A bot plays in my seat there. I can take the seat back.
          <section className="your-table">
            <Medallion half className="your-table__ornament" />
            <div className="your-table__text">
              <div className="label">{t("yourTable")}</div>
              <h2>{held.name}</h2>
              <p>{t("sb_lobby")}</p>
            </div>
            <Button kind="main" onClick={() => props.onSit(held)}>
              {t("sb_take")}
            </Button>
          </section>
        )}
        {mine && held && (
          // I sit at another table now, so the seat cannot be taken back
          // from here: the strip says why, and offers a look.
          <section className="panel bot-strip">
            <p>
              <span className="label">{t("ot_lbl")}</span>
              {t("ot_text", held.name, mine.name)}
            </p>
            <Button onClick={() => props.onWatch(held)}>{t("watch")}</Button>
          </section>
        )}

        <SectionHead title={t("tables")}>
          <Button kind="dark" onClick={() => setFormOpen(true)}>
            <Icon name="plus" />
            {t("newTable")}
          </Button>
        </SectionHead>
        <Chips
          label={t("nt_game")}
          value={filter}
          onChange={setFilter}
          options={filters.map((game) =>
            game === "all"
              ? { value: game, label: t("all"), count: num(countOf(game)) }
              : {
                  value: game,
                  label: t(`g_${game}`),
                  emblem: game,
                  count: num(countOf(game)),
                },
          )}
        />
        <div className="panel table-list">
          {list.map((table) => (
            <TableRow
              key={table.id}
              table={table}
              onSit={props.onSit}
              onWatch={props.onWatch}
              onInvite={() => sheets.openInvite("table")}
            />
          ))}
          {list.length === 0 &&
            (filter === "all" ? (
              // No table at all: what to do about it.
              <div className="empty-state">
                <b>{t("em_lob")}</b>
                <span>{t("em_lobText")}</span>
              </div>
            ) : (
              <p className="table-list__empty">{t("none")}</p>
            ))}
        </div>
      </div>

      <aside className="lobby__side">
        <Panel title={t("ledger")}>
          <Ledger
            accounts={props.accounts}
            onSeeAll={() => navigate(DEBTS_PATH)}
          />
        </Panel>
        <Panel title={t("invite")}>
          <InviteForm
            table={props.tables.find((table) => table.you.canInvite) ?? null}
            onSend={props.onSendInvite}
            invites={typeof sheets.invites === "object" ? sheets.invites : null}
            onSeeInvites={sheets.openInvites}
            members={sheets.members}
          />
        </Panel>
      </aside>

      <Sheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={t("newTable")}
      >
        <NewTableForm
          games={games}
          ownerName={props.me.name}
          voice={props.site.voice}
          idleTurnSeconds={props.site.idleTurnSeconds}
          onCancel={() => setFormOpen(false)}
          onCreate={async (request, invite) => {
            await props.onCreateTable(request, invite);
            setFormOpen(false);
            setFilter("all");
          }}
        />
      </Sheet>
    </main>
  );
}
