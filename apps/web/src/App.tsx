import { BrowserRouter, Route, Routes } from "react-router";
import { GalleryPage } from "./gallery/GalleryPage.tsx";
import { I18nProvider } from "./i18n/I18n.tsx";
import { LayoutProvider } from "./layout/LayoutMode.tsx";
import { SAMPLE_SITE } from "./sample/site.ts";

export function App() {
  return (
    <I18nProvider currency={SAMPLE_SITE.currency}>
      <LayoutProvider>
        <BrowserRouter>
          <Routes>
            <Route path="*" element={<GalleryPage />} />
          </Routes>
        </BrowserRouter>
      </LayoutProvider>
    </I18nProvider>
  );
}
