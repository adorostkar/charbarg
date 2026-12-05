import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/I18n.tsx";
import { cx } from "../../../ui/cx.ts";
import type { Debt } from "../../lobby/lobby.ts";

/** A slip: a small ivory note on the cloth. */
export function Slip(props: { children: ReactNode; status?: boolean }) {
  const { dir } = useI18n();
  return (
    <div className="slip" dir={dir} role={props.status ? "status" : undefined}>
      {props.children}
    </div>
  );
}

/**
 * Lines of who owes whom on a slip. Owed to me is turquoise, owed by me
 * is red.
 */
export function DebtLines(props: { debts: readonly Debt[]; meId: string }) {
  const { t, money } = useI18n();
  return (
    <ul>
      {props.debts.map((debt, index) => {
        const toMe = debt.to.id === props.meId;
        const fromMe = debt.from.id === props.meId;
        return (
          <li key={index}>
            <span>
              {toMe
                ? t("owesYou", debt.from.name)
                : fromMe
                  ? t("youOwe", debt.to.name)
                  : t("owesOther", debt.from.name, debt.to.name)}
            </span>
            <b className={cx(toMe && "is-plus", fromMe && "is-minus")}>
              {money(debt.amount)}
            </b>
          </li>
        );
      })}
    </ul>
  );
}
