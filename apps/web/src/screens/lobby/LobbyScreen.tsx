import type {
  CreateTableRequest,
  Me,
  SiteInfo,
  TableInfo,
} from "@charbarg/protocol";
import { useState } from "react";
import { Link } from "react-router";
import { orderGames } from "../../games.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button, buttonClass } from "../../ui/Button.tsx";
import { Icon, STAR_OUTLINE } from "../../ui/Icon.tsx";
import { Panel, SectionHead } from "../../ui/Panel.tsx";
import { Chips } from "../../ui/Pickers.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { NewTableForm } from "../new-table/NewTableForm.tsx";
import { useSiteSheets } from "../shell/SiteShell.tsx";
import { InviteForm, type InviteDraft } from "./InviteForm.tsx";
import { Ledger } from "./Ledger.tsx";
import {
  freeSeats,
  greetingKey,
  myTable,
  otherTables,
  type Debt,
  type GameFilter,
} from "./lobby.ts";
import { TableRow } from "./TableRow.tsx";

/** The large thin star medallion at the end of the "Your table" banner. */
function Medallion() {
  const star = (transform: string) => (
    <path
      d={STAR_OUTLINE}
      vectorEffect="non-scaling-stroke"
      transform={transform}
    />
  );
  return (
    <svg
      className="your-table__ornament"
      viewBox="-100 -100 100 200"
      aria-hidden="true"
    >
      <g fill="none" stroke="currentColor" strokeWidth="1">
        {star("scale(7.9)")}
        {star("rotate(22.5) scale(7.9)")}
        <circle r="66" vectorEffect="non-scaling-stroke" />
        {star("scale(4.8)")}
        <circle r="38" vectorEffect="non-scaling-stroke" />
        {star("rotate(22.5) scale(2.3)")}
      </g>
    </svg>
  );
}

/** The path of a table page. */
export function tablePath(table: TableInfo): string {
  return `/tables/${encodeURIComponent(table.id)}`;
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
  debts: readonly Debt[];
  /** The time for the greeting. The default is now. */
  now?: Date;
  onSit: (table: TableInfo) => void;
  onWatch: (table: TableInfo) => void;
  onCreateTable: (request: CreateTableRequest) => void;
  onSendInvite: (invite: InviteDraft) => void | Promise<void>;
}) {
  const { t, num } = useI18n();
  const sheets = useSiteSheets();
  const [filter, setFilter] = useState<GameFilter>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [now] = useState(() => props.now ?? new Date());

  const games = orderGames(props.site.games);
  const mine = myTable(props.tables);
  const list = otherTables(props.tables, filter);
  const countOf = (game: GameFilter) => otherTables(props.tables, game).length;
  const filters: GameFilter[] = ["all", ...games];

  return (
    <main className="lobby">
      <div>
        <div className="page-hello">
          <h1>{t(greetingKey(now), props.me.name)}</h1>
          <p>{t(mine ? "helloSub" : "helloSubFree", countOf("all"))}</p>
        </div>

        {mine && (
          <section className="your-table">
            <Medallion />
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
          {list.length === 0 && (
            <p className="table-list__empty">{t("none")}</p>
          )}
        </div>
      </div>

      <aside className="lobby__side">
        <Panel title={t("ledger")}>
          <Ledger
            debts={props.debts}
            meId={props.me.id}
            onSeeAll={sheets.openLedger}
          />
        </Panel>
        <Panel title={t("invite")}>
          <InviteForm
            table={props.tables.find((table) => table.you.canInvite) ?? null}
            onSend={props.onSendInvite}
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
          onCancel={() => setFormOpen(false)}
          onCreate={(request) => {
            setFormOpen(false);
            setFilter("all");
            props.onCreateTable(request);
          }}
        />
      </Sheet>
    </main>
  );
}
