import type { ReactNode } from "react";
import { Section, Specimen, Specimens } from "../gallery/parts.tsx";
import { useI18n } from "../i18n/I18n.tsx";
import { Seat } from "../screens/table/Seat.tsx";
import { personFace, type SeatFace } from "../screens/table/seats.ts";
import { LangButton } from "../ui/Button.tsx";
import { LeftStampPreview } from "../ui/LeftStamp.tsx";
import { samplePeople } from "./people.ts";

/*
 * The stamp on a player who left the table, for review. It is a new
 * look that waits for a yes: the real tables do not show it yet.
 *
 * This page has the seat of a trick game with the stamp and, beside it,
 * the same seat as it is today. The seats of poker and 21 are on their
 * sample tables, at their real size:
 *
 *   /sample/left-stamp/poker/moments/left        with the stamp
 *   /sample/poker/moments/left                   as it is today
 *   /sample/left-stamp/twenty-one/moments/left   with the stamp
 *   /sample/twenty-one/moments/left              as it is today
 */
export function SampleLeftStampPage() {
  const { lang } = useI18n();
  const p = samplePeople(lang);
  const seat = (side: "n" | "e", face: Partial<SeatFace>) => (
    <Seat
      side={side}
      face={{ ...personFace(p.mina.name), ...face }}
      cards={5}
      turn={false}
      hakem={false}
      partner={false}
    />
  );
  const stamped = (children: ReactNode) => (
    <LeftStampPreview>{children}</LeftStampPreview>
  );
  const bot = { kind: "bot", name: "Bot", standsInFor: p.mina.name } as const;
  return (
    <main className="gallery">
      <div className="specimen__box specimen__box--bar">
        <h1 className="heading" style={{ flex: 1, fontSize: 24 }}>
          A player who left
        </h1>
        <LangButton />
      </div>
      <p className="gallery__intro" dir="ltr">
        A new look for review: a stamp on the player who left the table. The
        real tables do not show it yet. The seats of poker and 21 are on their
        sample tables: <a href="/sample/left-stamp/poker/moments/left">poker</a>
        , <a href="/sample/left-stamp/twenty-one/moments/left">21</a>. The same
        tables as they are today: <a href="/sample/poker/moments/left">poker</a>
        , <a href="/sample/twenty-one/moments/left">21</a>.
      </p>
      <Section title="A seat of Hokm, Shelem, Spades and Charbarg">
        <Specimens>
          <Specimen name="A player who left: with the stamp" on="cloth">
            {stamped(seat("e", { left: true }))}
          </Specimen>
          <Specimen name="A player who left: today, in words" on="cloth">
            {seat("e", { left: true })}
          </Specimen>
          <Specimen name="At the top of the cloth: with the stamp" on="cloth">
            {stamped(seat("n", { left: true }))}
          </Specimen>
          <Specimen name="At the top of the cloth: today" on="cloth">
            {seat("n", { left: true })}
          </Specimen>
          <Specimen
            name="A bot that plays for a player who left: no stamp, as today"
            on="cloth"
          >
            {stamped(seat("e", bot))}
          </Specimen>
          <Specimen
            name="A player who lost the connection: no stamp"
            on="cloth"
          >
            {stamped(seat("e", { away: true }))}
          </Specimen>
        </Specimens>
      </Section>
    </main>
  );
}
