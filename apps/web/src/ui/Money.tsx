import { signedMoney } from "../i18n/format.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";

/**
 * An amount won or lost. Money won is turquoise with a plus sign, money
 * lost is red with a minus sign. The sign stays in front of the number in
 * both languages.
 */
export function SignedMoney(props: { amount: number }) {
  const { lang, currency } = useI18n();
  const { tone, number, unit } = signedMoney(lang, currency, props.amount);
  return (
    <b className={cx("money", tone !== "zero" && `money--${tone}`)}>
      {unit === null ? (
        number
      ) : (
        <>
          <bdi dir="ltr">{number}</bdi> {unit}
        </>
      )}
    </b>
  );
}
