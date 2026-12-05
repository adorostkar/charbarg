import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { currencyLabel } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { latinDigits } from "../new-table/newTable.ts";

/**
 * "How much did Kaveh pay you?" The box starts with all that is owed. A
 * part of it is fine: the rest stays open. Amounts are whole units of
 * the currency, as everywhere on the site.
 */
export function PayForm(props: {
  /** The person who paid. */
  name: string;
  /** What they owe me, in the smallest unit of the currency. */
  owed: number;
  /** Mark it as paid. If it throws, the form shows the text of the refusal. */
  onPay: (amount: number) => Promise<void>;
  onCancel: () => void;
}) {
  const { t, num, lang, currency } = useI18n();
  const unit = 10 ** currency.decimals;
  // The most that can be typed: what is owed, in whole units.
  const most = Math.floor(props.owed / unit);
  const [text, setText] = useState(String(Math.max(1, most)));
  const { busy, error, setError, run } = useSubmit();
  const [bad, setBad] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = latinDigits(text).trim();
    const units = /^\d+$/.test(clean) ? Number(clean) : 0;
    // What is owed may have a part of a unit: then all of it is paid.
    const amount = units === most ? props.owed : units * unit;
    if (units < 1 || amount > props.owed) {
      setError(null);
      return setBad(true);
    }
    setBad(false);
    void run(() => props.onPay(amount));
  };

  return (
    <form onSubmit={submit} noValidate>
      <p className="panel__text">{t("db_q", props.name)}</p>
      <TextField
        label={t("db_amount", currencyLabel(lang, currency))}
        name="amount"
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        hint={t("db_part")}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <FormResult bad>
        {bad ? t("db_bad", num(Math.max(1, most))) : error && t(error)}
      </FormResult>
      <div className="form-actions">
        <Button onClick={props.onCancel}>{t("cancel")}</Button>
        <Button kind="main" type="submit" busy={busy}>
          {t("db_mark")}
        </Button>
      </div>
    </form>
  );
}
