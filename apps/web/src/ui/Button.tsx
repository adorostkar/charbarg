import type { ButtonHTMLAttributes } from "react";
import { LANG_NAMES } from "../i18n/format.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { cx } from "./cx.ts";
import { Icon } from "./Icon.tsx";

/**
 * The kinds of buttons on the ivory page:
 * - `main`: the main action. Saffron. One per view.
 * - `dark`: lapis. For "Sit down", "New table", "Send".
 * - `light`: ivory with a lapis edge. For "Watch", "Cancel".
 * - `quiet`: page colour with a hairline. For "Chat" under the cloth.
 */
export type ButtonKind = "main" | "dark" | "light" | "quiet";

/**
 * The class names of a button, for a link that must look like a button.
 */
export function buttonClass(kind: ButtonKind = "light", extra?: string) {
  return cx("cut btn", kind !== "light" && `btn--${kind}`, extra);
}

type NativeButton = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button(
  props: NativeButton & {
    kind?: ButtonKind;
    /**
     * The button cannot be used now: a form waits for the server, or
     * something is still missing. It is dimmed and a click does nothing.
     * It can still take the focus, so keyboard users do not lose their place.
     */
    busy?: boolean;
  },
) {
  const { kind, busy, className, type = "button", onClick, ...rest } = props;
  return (
    <button
      type={type}
      className={buttonClass(kind, className)}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        // This also stops a submit button from sending its form.
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
      {...rest}
    />
  );
}

/**
 * A button on a lapis bar: lapis face, grey-blue edge, ivory text.
 * - `lang`: the language button.
 * - `back`: with the back arrow. The arrow flips in Persian.
 * - `close`: the "Close" button of a sheet.
 */
export function BarButton(
  props: NativeButton & { kind: "lang" | "back" | "close" },
) {
  const { kind, className, type = "button", children, ...rest } = props;
  return (
    <button
      type={type}
      className={cx("cut barbtn", `barbtn--${kind}`, className)}
      {...rest}
    >
      {kind === "back" && <Icon name="back" />}
      {kind === "back" ? <span>{children}</span> : children}
    </button>
  );
}

/** Switches the site to the other language. It shows that language's name. */
export function LangButton() {
  const { lang, setLang } = useI18n();
  const other = lang === "en" ? "fa" : "en";
  return (
    <BarButton kind="lang" lang={other} onClick={() => setLang(other)}>
      {LANG_NAMES[other]}
    </BarButton>
  );
}

/** A plain underlined text button, such as "See all accounts". */
export function LinkButton(props: NativeButton) {
  const { className, type = "button", ...rest } = props;
  return <button type={type} className={cx("linkbtn", className)} {...rest} />;
}
