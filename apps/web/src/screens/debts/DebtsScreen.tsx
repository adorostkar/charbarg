import type {
  AccountLine,
  AccountResponse,
  AccountsResponse,
  AccountSummary,
  Me,
  Person,
  TableAccountsResponse,
} from "@charbarg/protocol";
import { useEffect, useState } from "react";
import { currencyName } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { Emblem, Icon } from "../../ui/Icon.tsx";
import { SignedMoney } from "../../ui/Money.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { FlatNote, Panel } from "../../ui/Panel.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { useToast } from "../../ui/Toast.tsx";
import { agoText } from "../stats/stats.ts";
import { PayForm } from "./PayForm.tsx";
import { TableSlip } from "./TableSlip.tsx";

/** Where the page of who owes whom is. */
export const DEBTS_PATH = "/debts";

/** The lines behind one amount, as far as the page knows them. */
type Lines =
  | { status: "loading" }
  | { status: "failed" }
  | {
      status: "ok";
      account: AccountResponse;
      /** The summary the lines were asked for: a change asks again. */
      of: string;
    };

/** A line of a poker table that closed. A tap opens the slip of the table. */
type TableLine = Extract<AccountLine, { kind: "table" }>;

/** The slip of the table that is open in the sheet. */
type Slip =
  | { status: "loading"; tableId: string }
  | { status: "failed"; tableId: string }
  | { status: "ok"; tableId: string; slip: TableAccountsResponse };

/** What changes when an account gets a new line. */
const stamp = (account: AccountSummary) =>
  `${account.balance}:${account.games}:${account.lastAt}`;

/**
 * Who owes whom, the full page: my three totals, one account for each
 * person I played with for a stake, the games and payments behind each
 * amount, and who owes whom among the others. A poker table that closed
 * is one line, and a tap on it opens the slip of that table.
 *
 * Every amount is what the server says. The page computes no debts.
 * Only the person who is owed can mark an amount as paid, a part of it
 * too. It goes inside a `SiteShell`.
 */
export function DebtsScreen(props: {
  me: Me;
  /** My accounts. `null`: not known yet. */
  accounts: AccountsResponse | null;
  /** The games and payments behind my account with one person. */
  loadAccount: (userId: string) => Promise<AccountResponse>;
  /** What one closed poker table added: who won or lost what there. */
  loadTable: (tableId: string) => Promise<TableAccountsResponse>;
  /** "This person paid me." A refusal is thrown and shown in the form. */
  onMarkPaid: (userId: string, amount: number) => Promise<void>;
  /** The time, for "3 days ago". The default is now. */
  now?: Date;
}) {
  const { t, lang, currency, money } = useI18n();
  const toast = useToast();
  const { accounts, loadAccount, loadTable } = props;
  const [now] = useState(() => (props.now ?? new Date()).getTime());
  const [openId, setOpenId] = useState<string | null>(null);
  const [lines, setLines] = useState<Record<string, Lines>>({});
  const [payTo, setPayTo] = useState<AccountSummary | null>(null);
  const [slip, setSlip] = useState<Slip | null>(null);
  const openTable = (line: TableLine) => {
    const { tableId } = line;
    setSlip({ status: "loading", tableId });
    // An answer for a table that is no longer the open one is dropped.
    const mine = (old: Slip | null) => old?.tableId === tableId;
    loadTable(tableId).then(
      (table) =>
        setSlip((old) =>
          mine(old) ? { status: "ok", tableId, slip: table } : old,
        ),
      () => setSlip((old) => (mine(old) ? { status: "failed", tableId } : old)),
    );
  };

  // The open account loads its lines, and again when it changed.
  const open = accounts?.accounts.find((one) => one.user.id === openId);
  const openStamp = open ? stamp(open) : null;
  const known = openId === null ? undefined : lines[openId];
  const fresh = known?.status === "ok" && known.of === openStamp;
  useEffect(() => {
    if (openId === null || openStamp === null || fresh) return;
    let stale = false;
    loadAccount(openId).then(
      (account) => {
        if (stale) return;
        setLines((old) => ({
          ...old,
          [openId]: { status: "ok", account, of: openStamp },
        }));
      },
      () => {
        if (!stale)
          setLines((old) => ({ ...old, [openId]: { status: "failed" } }));
      },
    );
    return () => {
      stale = true;
    };
  }, [openId, openStamp, fresh, loadAccount]);

  const howItCounts = (
    <FlatNote label={t("db_how")}>
      {`${t("db_howText")} ${t("db_howPoker")} ${t("curNote", currencyName(lang, currency))}`}
    </FlatNote>
  );
  const hello = (
    <div className="page-hello">
      <h1>{t("ledger")}</h1>
      <p>{t("db_sub")}</p>
    </div>
  );

  if (!accounts || accounts.accounts.length === 0) {
    return (
      <main className="stats">
        <div>
          {hello}
          {accounts && (
            <Panel title={t("db_yours")}>
              <div className="empty-state">
                <b>{t("em_owe")}</b>
                <span>{t("em_dbText")}</span>
              </div>
            </Panel>
          )}
        </div>
        <aside>{howItCounts}</aside>
      </main>
    );
  }

  const name = (person: Person) =>
    person.guest ? `${person.name} ${t("db_guest")}` : person.name;

  return (
    <main className="stats">
      <div>
        {hello}
        <div className="panel stats-summary">
          <div>
            <b className="money--plus">{money(accounts.owedToMe)}</b>
            <span>{t("db_in")}</span>
          </div>
          <div>
            <b className="money--minus">{money(accounts.iOwe)}</b>
            <span>{t("db_out")}</span>
          </div>
          <div>
            <SignedMoney amount={accounts.net} />
            <span>{t("db_net")}</span>
          </div>
        </div>

        <Panel title={t("db_yours")}>
          {accounts.accounts.map((account) => (
            <AccountRow
              key={account.user.id}
              account={account}
              open={account.user.id === openId}
              lines={lines[account.user.id] ?? { status: "loading" }}
              now={now}
              onToggle={() =>
                setOpenId(account.user.id === openId ? null : account.user.id)
              }
              onPay={() => setPayTo(account)}
              onOpenTable={openTable}
            />
          ))}
        </Panel>
      </div>

      <aside>
        {accounts.others.length > 0 && (
          <Panel title={t("db_others")}>
            <ul className="ledger__lines">
              {accounts.others.map((debt, index) => (
                <li key={index}>
                  <span>{t("owesOther", name(debt.from), name(debt.to))}</span>
                  <b>{money(debt.amount)}</b>
                </li>
              ))}
            </ul>
            {accounts.others.some(
              (debt) => debt.from.guest || debt.to.guest,
            ) && <p className="note">{t("db_guestNote")}</p>}
          </Panel>
        )}
        {howItCounts}
      </aside>

      <Sheet
        open={payTo !== null}
        onClose={() => setPayTo(null)}
        title={t("db_mark")}
      >
        {payTo && (
          <PayForm
            key={payTo.user.id}
            name={payTo.user.name}
            owed={payTo.balance}
            onCancel={() => setPayTo(null)}
            onPay={async (amount) => {
              await props.onMarkPaid(payTo.user.id, amount);
              setPayTo(null);
              toast(t("db_done"));
            }}
          />
        )}
      </Sheet>
      <Sheet
        open={slip !== null}
        onClose={() => setSlip(null)}
        title={t("db_tbl")}
      >
        {slip?.status === "loading" && <p className="note" />}
        {slip?.status === "failed" && (
          <p className="note" role="alert">
            {t("db_tblFail")}
          </p>
        )}
        {slip?.status === "ok" && (
          <TableSlip slip={slip.slip} meId={props.me.id} now={now} />
        )}
      </Sheet>
    </main>
  );
}

/** My account with one person: the row, and when open the lines behind it. */
function AccountRow(props: {
  account: AccountSummary;
  open: boolean;
  lines: Lines;
  now: number;
  onToggle: () => void;
  onPay: () => void;
  onOpenTable: (line: TableLine) => void;
}) {
  const { t, money } = useI18n();
  const { account, lines } = props;
  const { balance, user } = account;
  return (
    <div className="account">
      <button
        type="button"
        className="account__head"
        aria-expanded={props.open}
        onClick={props.onToggle}
      >
        <Monogram name={user.name} />
        <span className="account__name">
          <b>{user.name}</b>
          <span>
            {account.games === 1 ? t("db_game1") : t("db_games", account.games)}
          </span>
        </span>
        <span className="account__amount">
          {balance === 0 ? (
            <span className="account__even">{t("db_even")}</span>
          ) : (
            <>
              <span>{t(balance > 0 ? "db_owes" : "db_you")}</span>
              <b className={balance > 0 ? "money--plus" : "money--minus"}>
                {money(Math.abs(balance))}
              </b>
            </>
          )}
        </span>
        <Icon name="down" />
      </button>
      {props.open && (
        <div className="account__body">
          {lines.status === "loading" && <p className="note" />}
          {lines.status === "failed" && (
            <p className="note" role="alert">
              {t("db_linesFail")}
            </p>
          )}
          {lines.status === "ok" && (
            <ul className="account__lines">
              {lines.account.lines.map((line) => (
                <AccountLineRow
                  key={line.id}
                  line={line}
                  name={user.name}
                  now={props.now}
                  onOpenTable={props.onOpenTable}
                />
              ))}
            </ul>
          )}
          <div className="account__foot">
            {balance > 0 ? (
              <Button kind="dark" onClick={props.onPay}>
                {t("db_mark")}
              </Button>
            ) : (
              balance < 0 && <p className="note">{t("db_only", user.name)}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** One line behind an amount: a game, a poker table, or a payment. */
function AccountLineRow(props: {
  line: AccountLine;
  name: string;
  now: number;
  onOpenTable: (line: TableLine) => void;
}) {
  const { t, lang, money } = useI18n();
  const { line } = props;
  const when = agoText(line.at, props.now, lang, t);
  if (line.kind === "payment") {
    // Only the person who was owed marks a payment. Above zero: I paid.
    const iPaid = line.amount > 0;
    return (
      <li>
        <span className="account__paid-mark">
          <Icon name="check" />
        </span>
        <div className="recent__text">
          <b>{t(iPaid ? "db_payOut" : "db_payIn", props.name)}</b>
          <span>
            {`${when} · ${iPaid ? t("db_by", line.markedBy.name) : t("db_byYou")}`}
          </span>
        </div>
        <b className="account__paid">{money(Math.abs(line.amount))}</b>
      </li>
    );
  }
  if (line.kind === "table") {
    // A table has no winner and no loser between two people: the amount
    // says which way it went. The line opens the slip of the table.
    return (
      <li className="account__opens">
        <button
          type="button"
          className="account__open"
          onClick={() => props.onOpenTable(line)}
        >
          <Emblem game={line.game} />
          <span className="recent__text">
            <b>{line.tableName}</b>
            <span>{`${when} · ${t("db_tbl")}`}</span>
          </span>
          <SignedMoney amount={line.amount} />
        </button>
      </li>
    );
  }
  return (
    <li>
      <Emblem game={line.game} />
      <div className="recent__text">
        <b>{line.tableName}</b>
        <span>{`${when} · ${t(line.amount > 0 ? "r_won" : "r_lost")}`}</span>
      </div>
      <SignedMoney amount={line.amount} />
    </li>
  );
}
