import { I18nProvider, useI18n } from "./i18n/I18n.tsx";
import { LayoutProvider } from "./layout/LayoutMode.tsx";
import { SAMPLE_SITE } from "./sample/site.ts";

function Home() {
  const { t } = useI18n();
  return <h1 className="heading">{t("brand")}</h1>;
}

export function App() {
  return (
    <I18nProvider currency={SAMPLE_SITE.currency}>
      <LayoutProvider>
        <Home />
      </LayoutProvider>
    </I18nProvider>
  );
}
