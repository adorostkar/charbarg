import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  digits,
  dirOf,
  fill,
  money,
  type Currency,
  type Dir,
  type Lang,
} from "./format.ts";
import { en, fa, type MessageKey } from "./messages.ts";

const MESSAGES: Record<Lang, Record<MessageKey, string>> = { en, fa };
const STORAGE_KEY = "charbarg.lang";

export interface I18n {
  lang: Lang;
  dir: Dir;
  currency: Currency;
  /** The text for a key, with values put into `{0}`, `{1}` and so on. */
  t: (key: MessageKey, ...values: (string | number)[]) => string;
  /** A number with the digits of the language. */
  num: (value: number | string) => string;
  /** An amount of money in the site currency. */
  money: (amount: number) => string;
  setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18n | null>(null);

function isLang(value: unknown): value is Lang {
  return value === "en" || value === "fa";
}

/** The language asked for in the address (`?lang=fa`), if any. */
function askedLang(): Lang | null {
  const asked = new URLSearchParams(window.location.search).get("lang");
  return isLang(asked) ? asked : null;
}

/** The language chosen in this browser before, if any. */
function savedLang(): Lang | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return isLang(saved) ? saved : null;
  } catch {
    // No storage, for example in private mode. Go on without it.
    return null;
  }
}

function saveLang(lang: Lang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // No storage. The choice then lasts until the page is closed.
  }
}

/**
 * Did the person choose a language in this browser: with the language
 * button, or with `?lang=` in the address? If not, the language is only
 * a guess from the browser, and the language of the account is better.
 */
export function hasChosenLang(): boolean {
  return askedLang() !== null || savedLang() !== null;
}

/**
 * The language to start with:
 * `?lang=fa` in the address, then the last choice, then the browser.
 * A language asked for in the address is a choice: it is kept.
 */
export function startLang(): Lang {
  const asked = askedLang();
  if (asked) saveLang(asked);
  return (
    asked ??
    savedLang() ??
    (window.navigator.language.toLowerCase().startsWith("fa") ? "fa" : "en")
  );
}

/**
 * Gives the language to everything inside it.
 * It also sets `lang` and `dir` on the page, so the whole page turns
 * right to left for Persian.
 */
export function I18nProvider(props: {
  currency: Currency;
  /** The language to start with. Without it, `startLang()` decides. */
  lang?: Lang;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(() => props.lang ?? startLang());
  const { currency } = props;

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    saveLang(next);
  }, []);

  // Before the first paint, so Persian never shows left to right.
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dirOf(lang);
    document.title = MESSAGES[lang].title;
  }, [lang]);

  const value = useMemo<I18n>(
    () => ({
      lang,
      dir: dirOf(lang),
      currency,
      t: (key, ...values) => fill(lang, MESSAGES[lang][key], values),
      num: (n) => digits(lang, n),
      money: (amount) => money(lang, currency, amount),
      setLang,
    }),
    [lang, currency, setLang],
  );

  return (
    <I18nContext.Provider value={value}>{props.children}</I18nContext.Provider>
  );
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n needs an I18nProvider above it");
  return value;
}

/**
 * Gives another currency to everything inside it. The site currency
 * comes from the server after sign-in, so it is set here, below the
 * language.
 */
export function CurrencyScope(props: {
  currency: Currency;
  children: ReactNode;
}) {
  const outer = useI18n();
  const { currency } = props;
  const value = useMemo<I18n>(
    () => ({
      ...outer,
      currency,
      money: (amount) => money(outer.lang, currency, amount),
    }),
    [outer, currency],
  );
  return (
    <I18nContext.Provider value={value}>{props.children}</I18nContext.Provider>
  );
}
