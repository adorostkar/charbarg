import { useEffect } from "react";
import { BrowserRouter, useLocation } from "react-router";
import { I18nProvider } from "./i18n/I18n.tsx";
import { LayoutProvider } from "./layout/LayoutMode.tsx";
import { scrollPageToTop } from "./layout/scroll.ts";
import {
  isPhonePreview,
  PHONE_PREVIEW_BASE,
  PhonePreview,
} from "./preview/PhonePreview.tsx";
import { SAMPLE_BASE, SampleRoutes } from "./sample/SampleSite.tsx";
import { SAMPLE_SITE } from "./sample/site.ts";
import { SiteRoutes } from "./site/SiteRoutes.tsx";
import { ToastProvider } from "./ui/Toast.tsx";

/** A new page starts at its top. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    scrollPageToTop();
  }, [pathname]);
  return null;
}

/** Is `path` the address `base`, or an address under it? */
function isUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

export function App() {
  // An address under /phone shows the same app in the phone preview.
  // An address under /sample shows the pages with sample data, with no
  // server. Both can be used together: /phone/sample/stats.
  const path = window.location.pathname;
  const preview = isPhonePreview(path);
  const rest = preview ? path.slice(PHONE_PREVIEW_BASE.length) : path;
  const sample = isUnder(rest, SAMPLE_BASE);
  const basename =
    (preview ? PHONE_PREVIEW_BASE : "") + (sample ? SAMPLE_BASE : "");

  const pages = (
    <ToastProvider>
      <BrowserRouter basename={basename || undefined}>
        <ScrollToTop />
        {sample ? <SampleRoutes /> : <SiteRoutes />}
      </BrowserRouter>
    </ToastProvider>
  );
  return (
    // Before sign-in the currency is not known. No page shows money then.
    <I18nProvider currency={SAMPLE_SITE.currency}>
      {preview ? (
        <PhonePreview>{pages}</PhonePreview>
      ) : (
        <LayoutProvider>{pages}</LayoutProvider>
      )}
    </I18nProvider>
  );
}
