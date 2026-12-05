import { useState } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { Button } from "../ui/Button.tsx";
import { TextField } from "../ui/Field.tsx";
import { Monogram } from "../ui/Monogram.tsx";
import { Sheet } from "../ui/Sheet.tsx";
import { useToast } from "../ui/Toast.tsx";
import { StarStrip, TabBar, TopBar } from "../ui/TopBar.tsx";
import { Section, Specimen, Specimens } from "./parts.tsx";

export function BarsAndSheets(props: { userName: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const [sheetOpen, setSheetOpen] = useState(false);
  const tabs = [
    { key: "tables", label: t("tabTables"), to: "/gallery" },
    { key: "stats", label: t("tabStats"), to: "/gallery/stats" },
    { key: "debts", label: t("tabDebts"), onClick: () => {} },
    { key: "invite", label: t("tabInvite"), onClick: () => {} },
  ];
  return (
    <Section title="Bars, sheets and the toast">
      <Specimens wide>
        <Specimen
          bleed
          name="TopBar with the star strip (links show on desktop; the current one is saffron)"
        >
          <div className="grow">
            <TopBar
              userName={props.userName}
              nav={[
                { to: "/gallery", label: t("navTables") },
                { to: "/gallery/stats", label: t("tabStats") },
              ]}
            />
          </div>
        </Specimen>
        <Specimen bleed name="StarStrip">
          <div className="grow">
            <StarStrip />
          </div>
        </Specimen>
        <Specimen bleed name="TabBar (phone only; the current tab is saffron)">
          <div className="grow fixed-host">
            <TabBar items={tabs} />
          </div>
        </Specimen>
      </Specimens>
      <Specimens>
        <Specimen name="Monogram, Monogram small" on="bar">
          <Monogram name={props.userName} />
          <Monogram name={props.userName} small />
        </Specimen>
        <Specimen name="Sheet (opens over the page)">
          <Button kind="dark" onClick={() => setSheetOpen(true)}>
            {t("newTable")}
          </Button>
          <Sheet
            open={sheetOpen}
            onClose={() => setSheetOpen(false)}
            title={t("newTable")}
          >
            <TextField
              label={t("nt_name")}
              defaultValue={t("nt_nameDefault", props.userName)}
              autoComplete="off"
            />
            <p className="note">{t("nt_voiceHint")}</p>
            <div className="form-actions">
              <Button onClick={() => setSheetOpen(false)}>{t("cancel")}</Button>
              <Button kind="main" onClick={() => setSheetOpen(false)}>
                {t("nt_go")}
              </Button>
            </div>
          </Sheet>
        </Specimen>
        <Specimen name="Toast (shows for 2.6 s at the bottom)">
          <Button onClick={() => toast(t("created"))}>{t("nt_go")}</Button>
          <div className="toast is-on toast--still">{t("created")}</div>
        </Specimen>
      </Specimens>
    </Section>
  );
}
