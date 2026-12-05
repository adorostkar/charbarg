import { BrowserRouter, Route, Routes } from "react-router";
import { GalleryPage } from "./gallery/GalleryPage.tsx";
import { I18nProvider } from "./i18n/I18n.tsx";
import { LayoutProvider } from "./layout/LayoutMode.tsx";
import { SAMPLE_SITE } from "./sample/site.ts";
import { ToastProvider } from "./ui/Toast.tsx";

export function App() {
  return (
    <I18nProvider currency={SAMPLE_SITE.currency}>
      <LayoutProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              <Route path="*" element={<GalleryPage />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}
