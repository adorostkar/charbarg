import type { Locale, SiteInfo } from "@charbarg/protocol";

/** The two languages of the site. Persian is written right to left. */
export type Lang = Locale;
export type Dir = "ltr" | "rtl";

/** Each language under its own name, for the language button. */
export const LANG_NAMES: Record<Lang, string> = {
  en: "English",
  fa: "فارسی",
};

/**
 * The one currency of the whole site. The admin sets it.
 * An amount of money is a whole number of the smallest unit:
 * with 2 decimals, 2000 means 20.00.
 */
export type Currency = SiteInfo["currency"];

/**
 * The language tag for dates. Persian text shows dates of the Gregorian
 * calendar with Persian month names and digits ("مارس ۲۰۲۶"), as the
 * design does.
 */
export function dateLocale(lang: Lang): string {
  return lang === "fa" ? "fa-u-ca-gregory" : "en";
}

export function dirOf(lang: Lang): Dir {
  return lang === "fa" ? "rtl" : "ltr";
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/**
 * Persian text uses Persian digits. English text keeps the digits.
 * A number below zero gets the true minus sign, not a hyphen. To show it
 * on a page, use the `Num` component: it keeps the sign in front of the
 * digits in Persian too.
 */
export function digits(lang: Lang, value: number | string): string {
  const text =
    typeof value === "number" && value < 0
      ? `−${Math.abs(value)}`
      : String(value);
  if (lang !== "fa") return text;
  return text.replace(/\d/g, (d) => PERSIAN_DIGITS.charAt(Number(d)));
}

/**
 * Puts values into the places `{0}`, `{1}` and so on.
 * A number is written with the digits of the language.
 */
export function fill(
  lang: Lang,
  template: string,
  values: readonly (string | number)[],
): string {
  return template.replace(/\{(\d+)\}/g, (place, index: string) => {
    const value = values[Number(index)];
    if (value === undefined) return place;
    return typeof value === "number" ? digits(lang, value) : value;
  });
}

/** The number of an amount. Decimals show only when the amount has some. */
function fractionDigits(currency: Currency, amount: number) {
  const isWhole = amount % 10 ** currency.decimals === 0;
  return {
    minimumFractionDigits: isWhole ? 0 : currency.decimals,
    maximumFractionDigits: currency.decimals,
  };
}

function inUnits(currency: Currency, amount: number): number {
  return amount / 10 ** currency.decimals;
}

function currencyPart(
  lang: Lang,
  code: string,
  display: "name" | "narrowSymbol",
) {
  const parts = new Intl.NumberFormat(lang, {
    style: "currency",
    currency: code,
    currencyDisplay: display,
    maximumFractionDigits: 0,
  }).formatToParts(1);
  return parts.find((part) => part.type === "currency")?.value ?? code;
}

/** The name of the currency: "euro" in English, "یورو" in Persian. */
export function currencyName(lang: Lang, currency: Currency): string {
  return currencyPart(lang, currency.code, "name");
}

/** How to name the currency in a label: "€" in English, "یورو" in Persian. */
export function currencyLabel(lang: Lang, currency: Currency): string {
  return lang === "fa"
    ? currencyName(lang, currency)
    : currencyPart(lang, currency.code, "narrowSymbol");
}

/**
 * An amount of money, zero or more: "€10" in English, "۱۰ یورو" in Persian.
 * English shows the sign of the currency. Persian shows its name.
 */
export function money(lang: Lang, currency: Currency, amount: number): string {
  const value = inUnits(currency, amount);
  const fraction = fractionDigits(currency, amount);
  if (lang === "fa") {
    const number = new Intl.NumberFormat("fa", fraction).format(value);
    return `${number} ${currencyName(lang, currency)}`;
  }
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: currency.code,
    currencyDisplay: "narrowSymbol",
    ...fraction,
  }).format(value);
}

/**
 * An amount won or lost, in parts.
 * The sign stays in front of the number in both languages, so in Persian
 * `number` must be shown left to right and `unit` comes after it.
 */
export interface SignedMoney {
  tone: "plus" | "minus" | "zero";
  /** The sign and the number: "+€85" in English, "+۸۵" in Persian. */
  number: string;
  /** The currency name in Persian. `null` in English. */
  unit: string | null;
}

export function signedMoney(
  lang: Lang,
  currency: Currency,
  amount: number,
): SignedMoney {
  const tone = amount > 0 ? "plus" : amount < 0 ? "minus" : "zero";
  const sign = amount > 0 ? "+" : amount < 0 ? "−" : "";
  const size = Math.abs(amount);
  if (lang === "fa") {
    const number = new Intl.NumberFormat(
      "fa",
      fractionDigits(currency, size),
    ).format(inUnits(currency, size));
    return { tone, number: sign + number, unit: currencyName(lang, currency) };
  }
  return { tone, number: sign + money(lang, currency, size), unit: null };
}

/**
 * A share as a whole percentage: "59%" in English.
 * Persian shows only the number, because the column head says "percent".
 */
export function percent(lang: Lang, part: number, whole: number): string {
  const value = whole > 0 ? Math.round((100 * part) / whole) : 0;
  return lang === "fa" ? digits(lang, value) : `${value}%`;
}
