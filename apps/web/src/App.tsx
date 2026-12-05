import { useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router";
import { GalleryPage } from "./gallery/GalleryPage.tsx";
import { I18nProvider } from "./i18n/I18n.tsx";
import { LayoutProvider } from "./layout/LayoutMode.tsx";
import { scrollPageToTop } from "./layout/scroll.ts";
import {
  isPhonePreview,
  PHONE_PREVIEW_BASE,
  PhonePreview,
} from "./preview/PhonePreview.tsx";
import {
  SampleLobbyPage,
  SampleSiteProvider,
  SampleStatsPage,
  SampleTablePage,
} from "./sample/SampleSite.tsx";
import { SAMPLE_SITE } from "./sample/site.ts";
import { ToastProvider } from "./ui/Toast.tsx";

/** A new page starts at its top. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    scrollPageToTop();
  }, [pathname]);
  return null;
}

export function App() {
  // An address under /phone shows the same app in the phone preview.
  const preview = isPhonePreview(window.location.pathname);
  const pages = (
    <ToastProvider>
      <SampleSiteProvider>
        <BrowserRouter basename={preview ? PHONE_PREVIEW_BASE : undefined}>
          <ScrollToTop />
          <Routes>
            <Route path="/" element={<SampleLobbyPage />} />
            <Route path="/stats" element={<SampleStatsPage />} />
            <Route path="/tables/:tableId" element={<SampleTablePage />} />
            <Route path="/gallery" element={<GalleryPage />} />
          </Routes>
        </BrowserRouter>
      </SampleSiteProvider>
    </ToastProvider>
  );
  return (
    <I18nProvider currency={SAMPLE_SITE.currency}>
      {preview ? (
        <PhonePreview>{pages}</PhonePreview>
      ) : (
        <LayoutProvider>{pages}</LayoutProvider>
      )}
    </I18nProvider>
  );
}
