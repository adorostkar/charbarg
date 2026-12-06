import {
  CurrencyCode,
  type AdminSettings,
  type Member,
} from "@charbarg/protocol";
import { useRef, useState, type FormEvent } from "react";
import { errorKeyOf } from "../../api/errorText.ts";
import { useSubmit } from "../../api/useSubmit.ts";
import { dateLocale } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import type { MessageKey } from "../../i18n/messages.ts";
import { Button, LinkButton } from "../../ui/Button.tsx";
import { Ltr } from "../../ui/ContextBox.tsx";
import { cx } from "../../ui/cx.ts";
import { FieldGroup, TextField } from "../../ui/Field.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { Panel } from "../../ui/Panel.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { allowanceWith, MAX_INVITES, MemberInvites } from "./MemberInvites.tsx";

/** The currencies with their own tile: code, sign, and the key of the name. */
const CURRENCIES: readonly [code: string, sign: string, name: MessageKey][] = [
  ["EUR", "€", "c_eur"],
  ["USD", "$", "c_usd"],
  ["GBP", "£", "c_gbp"],
];
const OTHER = "other";

/** How many members show before "See all members". */
const MEMBERS_SHOWN = 8;

/**
 * The admin settings: the one currency of the site, how many people a
 * member may invite, and the list of members. In the list, the invites
 * of a member open a sheet where the admin gives that member a number
 * of their own or renews their invites.
 * It goes inside a `SiteShell`.
 */
export function AdminScreen(props: {
  settings: AdminSettings;
  /** In the order they joined. */
  members: readonly Member[];
  /** Set the currency: a code of three capital letters. */
  onSaveCurrency: (code: string) => Promise<void>;
  onSetInviteLimit: (limit: number) => Promise<void>;
  /**
   * Give one member a number of invites of their own. `null` takes it
   * away again: the number of the site holds for them.
   */
  onSetMemberLimit: (memberId: string, limit: number | null) => Promise<void>;
  /** The count of used invites of one member starts again from zero. */
  onRenewInvites: (memberId: string) => Promise<void>;
}) {
  const { t, num, lang } = useI18n();
  const { settings, members } = props;

  // ---- currency
  const known = CURRENCIES.some(([code]) => code === settings.currency);
  const [choice, setChoice] = useState(known ? settings.currency : OTHER);
  const [otherCode, setOtherCode] = useState(known ? "" : settings.currency);
  const currency = useSubmit();
  const [saved, setSaved] = useState(false);

  const saveCurrency = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const code = CurrencyCode.safeParse(
      choice === OTHER ? otherCode.trim().toUpperCase() : choice,
    );
    if (!code.success) return currency.setError("ad_codeBad");
    setSaved(await currency.run(() => props.onSaveCurrency(code.data)));
  };

  // ---- invites per member: each step is saved at once
  const [limit, setLimit] = useState(settings.inviteLimit);
  const [limitError, setLimitError] = useState<MessageKey | null>(null);
  const wanted = useRef(limit);
  const saving = useRef(false);

  /** Send the number until the server has the newest one. */
  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      let sent: number;
      do {
        sent = wanted.current;
        await props.onSetInviteLimit(sent);
        // Steps made while this was on its way go out as one more save.
      } while (wanted.current !== sent);
    } catch (error) {
      // The server said no: show what it still has.
      wanted.current = settings.inviteLimit;
      setLimit(settings.inviteLimit);
      setLimitError(errorKeyOf(error));
    } finally {
      saving.current = false;
    }
  };

  const step = (by: number) => {
    const next = Math.max(0, Math.min(MAX_INVITES, limit + by));
    if (next === limit) return;
    setLimit(next);
    setLimitError(null);
    wanted.current = next;
    void save();
  };

  // ---- members
  const [all, setAll] = useState(false);
  const shown = all ? members : members.slice(0, MEMBERS_SHOWN);
  // The member whose invites are open in the sheet.
  const [openId, setOpenId] = useState<string | null>(null);
  const open = members.find((member) => member.id === openId) ?? null;
  const month = new Intl.DateTimeFormat(dateLocale(lang), {
    month: "short",
    year: "numeric",
  });

  return (
    <main className="admin">
      <div className="page-hello">
        <h1>{t("ad_h")}</h1>
        <p>{t("ad_sub")}</p>
      </div>

      <div className="admin__settings">
        <Panel title={t("ad_cur")}>
          <p className="panel__text">{t("ad_curText")}</p>
          <form onSubmit={saveCurrency} noValidate>
            <FieldGroup label={<span className="sr-only">{t("ad_cur")}</span>}>
              <div className="tiles tiles--currency">
                {[...CURRENCIES, [OTHER, "…", "ad_other"] as const].map(
                  ([code, sign, name]) => (
                    <button
                      key={code}
                      type="button"
                      className="cut tile"
                      aria-pressed={choice === code}
                      onClick={() => {
                        setChoice(code);
                        setSaved(false);
                      }}
                    >
                      <b aria-hidden="true">{sign}</b>
                      <span>{t(name)}</span>
                    </button>
                  ),
                )}
              </div>
            </FieldGroup>
            {choice === OTHER && (
              <TextField
                label={t("ad_ccode")}
                name="code"
                dir="ltr"
                maxLength={3}
                autoComplete="off"
                autoCapitalize="characters"
                hint={t("ad_ccodeHint")}
                value={otherCode}
                onChange={(event) => setOtherCode(event.target.value)}
              />
            )}
            <p className="note">{t("ad_curNote")}</p>
            <div className="admin__save">
              <Button kind="dark" type="submit" busy={currency.busy}>
                {t("save")}
              </Button>
              <span
                className={cx("form-result", currency.error && "is-bad")}
                role="status"
              >
                {currency.error ? t(currency.error) : saved && t("saved")}
              </span>
            </div>
          </form>
        </Panel>

        <Panel title={t("ad_inv")}>
          <FieldGroup label={t("ad_invL")}>
            <div className="stepper">
              <button
                type="button"
                className="cut icon-btn"
                aria-label={t("ad_less")}
                onClick={() => step(-1)}
              >
                −
              </button>
              <output>{num(limit)}</output>
              <button
                type="button"
                className="cut icon-btn"
                aria-label={t("ad_more")}
                onClick={() => step(1)}
              >
                +
              </button>
            </div>
          </FieldGroup>
          <p className="note">{t("ad_invText")}</p>
          <p className="note">{t("ad_invOwn")}</p>
          {limitError && (
            <p className="form-result is-bad" role="alert">
              {t(limitError)}
            </p>
          )}
        </Panel>
      </div>

      <Panel title={t("ad_mem")}>
        <p className="panel__text">
          {t(members.length === 1 ? "ad_memN1" : "ad_memN", members.length)}
        </p>
        {members.length > 1 && <p className="note">{t("ad_memHint")}</p>}
        <table className="stats-table stats-table--members">
          <thead>
            <tr>
              <th className="label" scope="col">
                {t("c_member")}
              </th>
              <th className="label is-wide" scope="col">
                {t("c_joined")}
              </th>
              <th className="label is-wide" scope="col">
                {t("c_by")}
              </th>
              <th className="label is-num" scope="col">
                {t("c_left")}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((member) => {
              const admin = member.role === "admin";
              const mine = allowanceWith(member, limit);
              // "3 of 5": what is left of the number that holds.
              const count =
                mine.limit === 0
                  ? t("ad_cannot")
                  : t("ad_of", mine.left ?? 0, mine.limit ?? 0);
              return (
                <tr key={member.id}>
                  <td>
                    <span className="stats-name">
                      <Monogram name={member.name} />
                      <span className="member-name">
                        <b>
                          {member.name}
                          {admin && (
                            <>
                              {" "}
                              <i>{t("ad_adminTag")}</i>
                            </>
                          )}
                        </b>
                        <small>
                          <Ltr>{member.email}</Ltr>
                        </small>
                      </span>
                    </span>
                  </td>
                  <td className="is-wide">{month.format(member.joinedAt)}</td>
                  <td className="is-wide">
                    {member.invitedBy ? member.invitedBy.name : t("ad_first")}
                  </td>
                  <td className="is-num">
                    {admin ? (
                      t("ad_nolimit")
                    ) : (
                      <span className="member-count">
                        <LinkButton
                          aria-label={t("ad_mOpen", member.name, count)}
                          onClick={() => setOpenId(member.id)}
                        >
                          {count}
                        </LinkButton>
                        {mine.own !== null && mine.limit !== 0 && (
                          <small>{t("ad_own")}</small>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!all && members.length > MEMBERS_SHOWN && (
          <p className="note">
            <LinkButton onClick={() => setAll(true)}>
              {t("ad_all", members.length)}
            </LinkButton>
          </p>
        )}
      </Panel>

      <Sheet
        open={open !== null}
        onClose={() => setOpenId(null)}
        title={open && t("ad_mT", open.name)}
      >
        {open && (
          <MemberInvites
            member={open}
            allowance={allowanceWith(open, limit)}
            siteLimit={limit}
            onSetLimit={(own) => props.onSetMemberLimit(open.id, own)}
            onRenew={() => props.onRenewInvites(open.id)}
          />
        )}
      </Sheet>
    </main>
  );
}
