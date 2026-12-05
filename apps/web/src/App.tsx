import { BrowserRouter, Route, Routes } from "react-router";
import { GalleryPage } from "./gallery/GalleryPage.tsx";
import { I18nProvider } from "./i18n/I18n.tsx";
import { LayoutProvider } from "./layout/LayoutMode.tsx";
import {
  isPhonePreview,
  PHONE_PREVIEW_BASE,
  PhonePreview,
} from "./preview/PhonePreview.tsx";
import { SAMPLE_SITE } from "./sample/site.ts";
import { ToastProvider } from "./ui/Toast.tsx";

export function App() {
  // An address under /phone shows the same app in the phone preview.
  const preview = isPhonePreview(window.location.pathname);
  const pages = (
    <ToastProvider>
      <BrowserRouter basename={preview ? PHONE_PREVIEW_BASE : undefined}>
        <Routes>
          <Route path="*" element={<GalleryPage />} />
        </Routes>
      </BrowserRouter>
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
