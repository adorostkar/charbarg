import type { InviteAllowance, Member } from "@charbarg/protocol";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { dateLocale } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { FieldGroup } from "../../ui/Field.tsx";
import { Segmented } from "../../ui/Pickers.tsx";
import { latinDigits } from "../new-table/newTable.ts";

/** The server takes 0 to 1000 invites for the site and for one member. */
export const MAX_INVITES = 1000;

/**
 * The number of invites as typed: a whole number from 0 to the most,
 * in Latin, Persian or Arabic digits. `null` for anything else.
 */
export function inviteNumberFrom(text: string): number | null {
  const clean = latinDigits(text).trim();
  if (!/^\d{1,4}$/.test(clean)) return null;
  const value = Number(clean);
  return value <= MAX_INVITES ? value : null;
}

/**
 * The invites of one member as the list shows them. A member with no
 * number of their own follows the number of the site, also in the
 * moment the admin changes it on this page.
 */
export function allowanceWith(
  member: Member,
  siteLimit: number,
): InviteAllowance {
  const { allowance } = member;
  if (member.role === "admin" || allowance.own !== null) return allowance;
  return {
    ...allowance,
    limit: siteLimit,
    left: Math.max(0, siteLimit - allowance.used),
  };
}

/**
 * The invites of one member, for the admin: what holds for them now,
 * their own number (set it, or take it away again), and "Renew
 * invites". It goes inside a sheet.
 *
 * Their own number is a box to type in, with a step down and a step up
 * beside it: a step for one more or less, the box for a number that is
 * far away.
 *
 * Each of the two actions has its own button and its own answer, so a
 * refusal of the server stands beside what was asked.
 */
export function MemberInvites(props: {
  member: Member;
  /** The invites of the member now: see `allowanceWith`. */
  allowance: InviteAllowance;
  /** The number of the site, for a member with none of their own. */
  siteLimit: number;
  /** `null`: the number of the site holds again. */
  onSetLimit: (limit: number | null) => Promise<void>;
  onRenew: () => Promise<void>;
}) {
  const { t, num, lang } = useI18n();
  const { member, allowance, siteLimit } = props;
  const { name } = member;
  const limit = allowance.limit ?? siteLimit;

  const [kind, setKind] = useState<"site" | "own">(
    allowance.own === null ? "site" : "own",
  );
  // Their own number, as it stands in the box.
  const start = allowance.own ?? siteLimit;
  const [ownText, setOwnText] = useState(() => num(start));
  const own = inviteNumberFrom(ownText);
  const box = useRef<HTMLInputElement>(null);
  const save = useSubmit();
  const [saved, setSaved] = useState(false);
  const renew = useSubmit();
  const [renewed, setRenewed] = useState(false);

  /** The number that would hold after "Save". `null`: no number yet. */
  const next = kind === "site" ? siteLimit : own;
  // The box does not hold a number that can be saved.
  const badNumber = save.error === "ad_mBad";
  useEffect(() => {
    if (badNumber) box.current?.focus();
  }, [badNumber]);

  const choose = (change: () => void) => {
    change();
    setSaved(false);
    save.setError(null);
  };
  /** One more or one less. With no number in the box: from the old one. */
  const step = (by: number) => {
    const from =
      own ?? (/^\d+$/.test(latinDigits(ownText).trim()) ? MAX_INVITES : start);
    choose(() =>
      setOwnText(num(Math.max(0, Math.min(MAX_INVITES, from + by)))),
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    if (kind === "own" && own === null) return save.setError("ad_mBad");
    const wanted = kind === "site" ? null : own;
    setSaved(await save.run(() => props.onSetLimit(wanted)));
  };

  const day = new Intl.DateTimeFormat(dateLocale(lang), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="member-invites">
      <dl className="facts">
        <dt>{t("ad_mNum")}</dt>
        <dd>
          {t(allowance.own === null ? "ad_mSite" : "ad_mOwn", num(limit))}
        </dd>
        <dt>{t("ad_mUsed")}</dt>
        <dd>{num(allowance.used)}</dd>
        <dt>{t("ad_mLeft")}</dt>
        <dd>{num(allowance.left ?? 0)}</dd>
        <dt>{t("ad_mRenewed")}</dt>
        <dd>
          {allowance.renewedAt === null
            ? t("ad_mNever")
            : day.format(allowance.renewedAt)}
        </dd>
      </dl>

      <form onSubmit={submit} noValidate>
        <FieldGroup label={t("ad_mSet", name)}>
          <Segmented
            value={kind}
            onChange={(value) => choose(() => setKind(value))}
            options={[
              { value: "site", label: t("ad_mUseSite", num(siteLimit)) },
              { value: "own", label: t("ad_mUseOwn") },
            ]}
          />
        </FieldGroup>
        {kind === "own" && (
          <div className="stepper member-invites__stepper">
            <button
              type="button"
              className="cut icon-btn"
              aria-label={t("ad_less")}
              onClick={() => step(-1)}
            >
              −
            </button>
            <input
              ref={box}
              className="textbox stepper__box"
              type="text"
              inputMode="numeric"
              dir="ltr"
              maxLength={4}
              autoComplete="off"
              aria-label={t("ad_mUseOwn")}
              aria-invalid={badNumber || undefined}
              value={ownText}
              onChange={(event) => choose(() => setOwnText(event.target.value))}
              // A tap on the box marks the number, so typing takes its place.
              onFocus={(event) => event.target.select()}
            />
            <button
              type="button"
              className="cut icon-btn"
              aria-label={t("ad_more")}
              onClick={() => step(1)}
            >
              +
            </button>
          </div>
        )}
        {/* What the number would mean, before it is saved. */}
        {next === 0 && <p className="note">{t("ad_mZero", name)}</p>}
        {next !== null && next < allowance.used && (
          <p className="note">{t("ad_mLower", name, allowance.used)}</p>
        )}
        <div className="admin__save">
          <Button kind="dark" type="submit" busy={save.busy}>
            {t("save")}
          </Button>
          <span
            className={cx("form-result", save.error && "is-bad")}
            role="status"
          >
            {save.error ? t(save.error, MAX_INVITES) : saved && t("saved")}
          </span>
        </div>
      </form>

      <div className="member-invites__renew">
        <span className="label">{t("ad_mRenew")}</span>
        <p className="panel__text">{t("ad_mRenewText")}</p>
        <div className="admin__save">
          <Button
            busy={renew.busy}
            onClick={async () => {
              setRenewed(false);
              setRenewed(await renew.run(props.onRenew));
            }}
          >
            {t("ad_mRenew")}
          </Button>
          <span
            className={cx("form-result", renew.error && "is-bad")}
            role="status"
          >
            {renew.error
              ? t(renew.error)
              : renewed && t("ad_mRenewDone", name, allowance.left ?? 0)}
          </span>
        </div>
      </div>
    </div>
  );
}
