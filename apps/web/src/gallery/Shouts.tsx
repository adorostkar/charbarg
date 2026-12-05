import type { Reaction } from "@charbarg/protocol";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { Button } from "../ui/Button.tsx";
import { Cloth } from "../ui/Cloth.tsx";
import {
  ReactionButtons,
  ReactionTray,
  Stamp,
  STAMP_MS,
} from "../ui/Reactions.tsx";
import { Section, Specimen, Specimens, type SampleNames } from "./parts.tsx";

export function Reactions(props: { names: SampleNames }) {
  const { t } = useI18n();
  const [sent, setSent] = useState<{ reaction: Reaction; key: number } | null>(
    null,
  );
  const [trayOpen, setTrayOpen] = useState(true);
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(null), STAMP_MS);
    return () => clearTimeout(timer);
  }, [sent]);
  const send = (reaction: Reaction) => setSent({ reaction, key: Date.now() });

  return (
    <Section title="Reactions and the stamp">
      <Specimens>
        <Specimen name="ReactionButtons (desktop side box). Click one to send.">
          <div className="panel grow gallery-box">
            <ReactionButtons onSend={send} />
          </div>
        </Specimen>
        <Specimen name="React button and ReactionTray (phone)">
          <div className="grow tray-host">
            {trayOpen && <ReactionTray onSend={send} />}
            <Button
              className="btn--react"
              aria-expanded={trayOpen}
              onClick={() => setTrayOpen(!trayOpen)}
            >
              {t("react")}
            </Button>
          </div>
        </Specimen>
        <Specimen name="React button, tray closed">
          <Button className="btn--react" aria-expanded={false}>
            {t("react")}
          </Button>
        </Specimen>
      </Specimens>
      <Specimens>
        <Specimen name="Stamp (held still here)">
          <Cloth className="grow gallery-cloth gallery-cloth--stamp">
            <div className="stamp-still">
              <Stamp from={props.names.shirin} reaction="well-played" />
            </div>
          </Cloth>
        </Specimen>
        <Specimen name="Stamp as sent: lands, stays 2 s, fades">
          <Cloth className="grow gallery-cloth gallery-cloth--stamp">
            {sent ? (
              <Stamp
                key={sent.key}
                from={props.names.ali}
                reaction={sent.reaction}
              />
            ) : (
              <Button kind="quiet" onClick={() => send("nice-one")}>
                {t("rx_nice-one")}
              </Button>
            )}
          </Cloth>
        </Specimen>
      </Specimens>
    </Section>
  );
}
