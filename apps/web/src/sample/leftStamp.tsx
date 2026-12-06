import { Section, Specimen, Specimens } from "../gallery/parts.tsx";
import { useI18n } from "../i18n/I18n.tsx";
import { Seat } from "../screens/table/Seat.tsx";
import { personFace, type SeatFace } from "../screens/table/seats.ts";
import { LangButton } from "../ui/Button.tsx";
import { samplePeople } from "./people.ts";

/*
 * The stamp on a player who left the table.
 *
 * This page has the seat of a trick game. The seats of poker and 21 are
 * on their sample tables, at their real size:
 *
 *   /sample/poker/moments/left
 *   /sample/twenty-one/moments/left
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
        A player who left the table has a stamp on the star of the seat. The
        seats of poker and 21 are on their sample tables:{" "}
        <a href="/sample/poker/moments/left">poker</a>,{" "}
        <a href="/sample/twenty-one/moments/left">21</a>.
      </p>
      <Section title="A seat of Hokm, Shelem, Spades and Charbarg">
        <Specimens>
          <Specimen name="A player who left" on="cloth">
            {seat("e", { left: true })}
          </Specimen>
          <Specimen name="At the top of the cloth" on="cloth">
            {seat("n", { left: true })}
          </Specimen>
          <Specimen
            name="A bot that plays for a player who left: no stamp"
            on="cloth"
          >
            {seat("e", bot)}
          </Specimen>
          <Specimen
            name="A player who lost the connection: no stamp"
            on="cloth"
          >
            {seat("e", { away: true })}
          </Specimen>
        </Specimens>
      </Section>
    </main>
  );
}
