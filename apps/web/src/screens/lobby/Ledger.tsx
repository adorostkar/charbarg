import { currencyName } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { LinkButton } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import type { Debt } from "./lobby.ts";

/**
 * Who owes whom: my total, then the lines that involve me.
 * Owed to me is turquoise, owed by me is red.
 *
 * `full` also lists the lines between other people. Without it, a link
 * leads to the full list. With no lines at all, it says so in one line.
 */
export function Ledger(props: {
  debts: readonly Debt[];
  meId: string;
  full?: boolean;
  onSeeAll?: () => void;
}) {
  const { t, lang, currency, money } = useI18n();
  const { debts, meId } = props;
  if (debts.length === 0) {
    return <p className="panel__text">{t("ledgerNone")}</p>;
  }
  const mine = debts.filter((d) => d.to.id === meId || d.from.id === meId);
  const rest = debts.filter((d) => d.to.id !== meId && d.from.id !== meId);
  const net = mine.reduce(
    (sum, d) => sum + (d.to.id === meId ? d.amount : -d.amount),
    0,
  );

  const line = (debt: Debt, index: number) => {
    const toMe = debt.to.id === meId;
    const fromMe = debt.from.id === meId;
    const text = toMe
      ? t("owesYou", debt.from.name)
      : fromMe
        ? t("youOwe", debt.to.name)
        : t("owesOther", debt.from.name, debt.to.name);
    return (
      <li key={index}>
        <span>{text}</span>
        <b className={cx(toMe && "is-plus", fromMe && "is-minus")}>
          {money(debt.amount)}
        </b>
      </li>
    );
  };

  return (
    <>
      <p className="ledger__net">
        <b>{money(Math.abs(net))}</b>
        <span>{t(net >= 0 ? "netPlus" : "netMinus")}</span>
      </p>
      <ul className="ledger__lines">{mine.map(line)}</ul>
      {props.full && (
        <>
          <p className="label ledger__sub">{t("everyone")}</p>
          <ul className="ledger__lines">{rest.map(line)}</ul>
        </>
      )}
      <p className="note">
        {t("ledgerNote")} {t("curNote", currencyName(lang, currency))}
      </p>
      {!props.full && (
        <LinkButton onClick={props.onSeeAll}>{t("seeAll")}</LinkButton>
      )}
    </>
  );
}
