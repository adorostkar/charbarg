import type { Person, TableAccountsResponse } from "@charbarg/protocol";
import { useI18n } from "../../i18n/I18n.tsx";
import { cx } from "../../ui/cx.ts";
import { Emblem } from "../../ui/Icon.tsx";
import { SignedMoney } from "../../ui/Money.tsx";
import { agoText } from "../stats/stats.ts";

/**
 * The slip of a poker table that closed: what each person bought in
 * for, what they left with, and who owes whom from it.
 *
 * A poker table is settled once, when it closes. Bots are not in it. So
 * when bots won or lost, a person is owed less than they won, or owes
 * less than they lost: a note says so.
 */
export function TableSlip(props: {
  slip: TableAccountsResponse;
  meId: string;
  now: number;
}) {
  const { t, lang, money } = useI18n();
  const { slip, meId } = props;
  const name = (person: Person) =>
    person.guest ? `${person.name} ${t("db_guest")}` : person.name;
  const bots = slip.players.some((player) => player.settled !== player.net);
  return (
    <div className="table-slip">
      <div className="table-slip__head">
        <Emblem game={slip.game} />
        <div className="recent__text">
          <b>{slip.tableName}</b>
          <span>
            {`${t("db_tblClosed")} · ${agoText(slip.closedAt, props.now, lang, t)}`}
          </span>
        </div>
      </div>
      <table className="stats-table">
        <thead>
          <tr>
            <th className="label" scope="col">
              {t("c_player")}
            </th>
            <th className="label is-num" scope="col">
              {t("db_cIn")}
            </th>
            <th className="label is-num" scope="col">
              {t("db_cOut")}
            </th>
            <th className="label is-num" scope="col">
              {t("db_cNet")}
            </th>
          </tr>
        </thead>
        <tbody>
          {slip.players.map((player) => {
            const self = player.user.id === meId;
            return (
              <tr key={player.user.id} className={cx(self && "is-self")}>
                <td className="table-slip__name">
                  {name(player.user)}
                  {self && <i> {t("youTag")}</i>}
                </td>
                <td className="is-num">{money(player.boughtIn)}</td>
                <td className="is-num">{money(player.leftWith)}</td>
                <td className="is-num">
                  <SignedMoney amount={player.net} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <span className="label">{t("db_tblOwes")}</span>
      {slip.lines.length === 0 ? (
        <p className="note">{t("db_tblNone")}</p>
      ) : (
        <ul className="ledger__lines">
          {slip.lines.map((debt, index) => {
            const toMe = debt.to.id === meId;
            const fromMe = debt.from.id === meId;
            return (
              <li key={index}>
                <span>
                  {toMe
                    ? t("owesYou", name(debt.from))
                    : fromMe
                      ? t("youOwe", name(debt.to))
                      : t("owesOther", name(debt.from), name(debt.to))}
                </span>
                <b className={cx(toMe && "is-plus", fromMe && "is-minus")}>
                  {money(debt.amount)}
                </b>
              </li>
            );
          })}
        </ul>
      )}
      {bots && <p className="note">{t("db_tblBots")}</p>}
    </div>
  );
}
