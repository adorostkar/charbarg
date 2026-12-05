import type { AccountSummary, GameId } from "@charbarg/protocol";
import { Filled } from "../../i18n/Filled.tsx";
import { useI18n } from "../../i18n/I18n.tsx";
import { LinkButton } from "../../ui/Button.tsx";
import { ContextBox, Ltr } from "../../ui/ContextBox.tsx";
import { cx } from "../../ui/cx.ts";
import { Emblem } from "../../ui/Icon.tsx";
import { AuthLayout, AuthLinks } from "./AuthLayout.tsx";

/** How a guest left the table. */
export type GoodbyeKind =
  /** With no match in play. */
  | "left"
  /** In a match at a table with no bots: the match ended there. */
  | "ended"
  /** In a match at a table with bots: a bot plays on in the seat. */
  | "bot";

/**
 * A guest left the table: thanks, what is kept for them, and how to play
 * again. A guest has no lobby, so this is where leaving leads.
 *
 * `accounts` is what the server says the guest owes and is owed, one
 * line per person. `null`: the page could not ask.
 */
export function GoodbyeScreen(props: {
  table: { name: string; game: GameId; host: { name: string }; stake: number };
  kind: GoodbyeKind;
  accounts: readonly AccountSummary[] | null;
  /** The address of the guest invite, when the page knows it. */
  email: string | null;
  /** Go to the sign-in page, as a person with an account. */
  onSignIn: () => void;
}) {
  const { t, money } = useI18n();
  const { table, kind, email } = props;
  const open = props.accounts?.filter((account) => account.balance !== 0);
  return (
    <AuthLayout>
      <h1>{t("by_h")}</h1>
      <ContextBox mark={<Emblem game={table.game} />} title={table.name}>
        <span>{t("host", table.host.name)}</span>
      </ContextBox>
      <p className="panel__text">
        {t(kind === "bot" ? "by_bot" : kind === "ended" ? "by_owe" : "by_left")}
      </p>
      {kind === "bot" && table.stake > 0 && (
        <p className="panel__text">{t("by_botStake", money(table.stake))}</p>
      )}
      {open && open.length === 0 && kind !== "bot" && (
        <p className="panel__text">{t("by_none")}</p>
      )}
      {open && open.length > 0 && (
        <>
          <span className="label">
            {table.stake > 0 ? t("by_res", money(table.stake)) : t("by_resAny")}
          </span>
          <ul className="ledger__lines">
            {open.map((account) => (
              <li key={account.user.id}>
                <span>
                  {t(
                    account.balance > 0 ? "owesYou" : "youOwe",
                    account.user.name,
                  )}
                </span>
                <b className={cx(account.balance > 0 ? "is-plus" : "is-minus")}>
                  {money(Math.abs(account.balance))}
                </b>
              </li>
            ))}
          </ul>
        </>
      )}
      {(kind === "bot" || (open && open.length > 0)) && (
        <p className="note">
          {email ? (
            <Filled text="by_kept" parts={[<Ltr key="email">{email}</Ltr>]} />
          ) : (
            t("by_keptAny")
          )}
        </p>
      )}
      <h2 className="auth__h2">{t("by_joinH")}</h2>
      <p className="panel__text">{t("by_join")}</p>
      <AuthLinks>
        <LinkButton onClick={props.onSignIn}>{t("a_haveAcc")}</LinkButton>
      </AuthLinks>
    </AuthLayout>
  );
}
