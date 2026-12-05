import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { useI18n } from "../i18n/I18n.tsx";
import { scrollPageToTop } from "../layout/scroll.ts";
import { LangButton } from "./Button.tsx";
import { Logo } from "./Icon.tsx";
import { Monogram } from "./Monogram.tsx";

/** A link to one main page. */
export interface NavItem {
  to: string;
  label: ReactNode;
}

/**
 * The lapis top bar of the lobby and the stats page, with the star strip
 * under it. It holds the site name, the language button and my name.
 * On desktop it also shows the links to the main pages.
 */
export function TopBar(props: {
  nav: readonly NavItem[];
  userName: string;
  /** Open my account. With it, my name is a button. */
  onAccount?: () => void;
}) {
  const { t } = useI18n();
  const me = (
    <>
      <Monogram name={props.userName} small />
      <span>{props.userName}</span>
    </>
  );
  return (
    <>
      <header className="topbar">
        <Link className="brand heading" to="/">
          <Logo />
          <span>{t("brand")}</span>
        </Link>
        <nav className="topbar__nav">
          {props.nav.map((item) => (
            <NavLink key={item.to} to={item.to} end>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <span className="topbar__gap" />
        <LangButton />
        {props.onAccount ? (
          <button
            type="button"
            className="topbar__me"
            aria-label={`${t("acc_t")}: ${props.userName}`}
            onClick={props.onAccount}
          >
            {me}
          </button>
        ) : (
          <span className="topbar__me">{me}</span>
        )}
      </header>
      <StarStrip />
    </>
  );
}

/** A row of saffron star outlines on dark lapis. Pattern only frames content. */
export function StarStrip() {
  return <div className="star-strip" />;
}

/** One entry of the phone bottom bar: a link to a page, or a button. */
export type TabItem =
  | { key: string; label: ReactNode; to: string }
  | { key: string; label: ReactNode; onClick: () => void };

/**
 * The bottom bar of the phone layout. It is not shown on desktop.
 * A tap on the tab of the page you are on goes back to its top.
 */
export function TabBar(props: { items: readonly TabItem[] }) {
  return (
    <nav className="tabbar">
      {props.items.map((item) =>
        "to" in item ? (
          <NavLink
            key={item.key}
            to={item.to}
            end
            onClick={(event) => {
              const link = event.currentTarget;
              if (link.getAttribute("aria-current") !== "page") return;
              event.preventDefault();
              scrollPageToTop();
            }}
          >
            {item.label}
          </NavLink>
        ) : (
          <button key={item.key} type="button" onClick={item.onClick}>
            {item.label}
          </button>
        ),
      )}
    </nav>
  );
}
