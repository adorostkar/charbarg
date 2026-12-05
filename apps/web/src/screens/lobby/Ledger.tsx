import type { AccountsResponse } from "@charbarg/protocol";
import { currencyName } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { LinkButton } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";

/**
 * Who owes whom, in short, for the box in the lobby: my total, then one
 * line for each person I am not even with. Owed to me is turquoise,
 * owed by me is red. A link leads to the full page.
 *
 * The amounts are what the server says. With nothing owed, the box says
 * so. `null` means the page does not know yet: the box stays empty.
 */
export function Ledger(props: {
  accounts: AccountsResponse | null;
  onSeeAll?: () => void;
}) {
  const { t, lang, currency, money } = useI18n();
  const { accounts } = props;
  if (!accounts) return null;
  const open = accounts.accounts.filter((account) => account.balance !== 0);
  if (open.length === 0) {
    return (
      <>
        <p className="ledger__net ledger__net--none">
          <b>{t("em_owe")}</b>
          <span>{t("em_oweText")}</span>
        </p>
        <p className="note">
          {t("em_oweWhen")} {t("ledgerNote")}
        </p>
      </>
    );
  }
  return (
    <>
      <p className="ledger__net">
        <b>{money(Math.abs(accounts.net))}</b>
        <span>{t(accounts.net >= 0 ? "netPlus" : "netMinus")}</span>
      </p>
      <ul className="ledger__lines">
        {open.map((account) => {
          const toMe = account.balance > 0;
          return (
            <li key={account.user.id}>
              <span>{t(toMe ? "owesYou" : "youOwe", account.user.name)}</span>
              <b className={cx(toMe ? "is-plus" : "is-minus")}>
                {money(Math.abs(account.balance))}
              </b>
            </li>
          );
        })}
      </ul>
      <p className="note">
        {t("ledgerNote")} {t("curNote", currencyName(lang, currency))}
      </p>
      <LinkButton onClick={props.onSeeAll}>{t("seeAll")}</LinkButton>
    </>
  );
}
