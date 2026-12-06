import type { InviteAllowance, Member } from "@charbarg/protocol";
import { useState } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { dateLocale } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { FieldGroup } from "../../ui/Field.tsx";
import { Segmented } from "../../ui/Pickers.tsx";

/** The server takes 0 to 1000 invites for the site and for one member. */
export const MAX_INVITES = 1000;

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
  const [own, setOwn] = useState(allowance.own ?? siteLimit);
  const save = useSubmit();
  const [saved, setSaved] = useState(false);
  const renew = useSubmit();
  const [renewed, setRenewed] = useState(false);

  /** What "Save" asks for, and the number that would hold then. */
  const wanted = kind === "site" ? null : own;
  const next = wanted ?? siteLimit;

  const choose = (change: () => void) => {
    change();
    setSaved(false);
    save.setError(null);
  };
  const step = (by: number) =>
    choose(() => setOwn(Math.max(0, Math.min(MAX_INVITES, own + by))));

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
          <output>{num(own)}</output>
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
      {next < allowance.used && (
        <p className="note">{t("ad_mLower", name, allowance.used)}</p>
      )}
      <div className="admin__save">
        <Button
          kind="dark"
          busy={save.busy}
          onClick={async () => {
            setSaved(false);
            setSaved(await save.run(() => props.onSetLimit(wanted)));
          }}
        >
          {t("save")}
        </Button>
        <span
          className={cx("form-result", save.error && "is-bad")}
          role="status"
        >
          {save.error ? t(save.error) : saved && t("saved")}
        </span>
      </div>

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
