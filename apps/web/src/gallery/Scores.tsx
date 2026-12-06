import { ScoreLine, ScoreSheet, type SheetHand } from "../ui/Score.tsx";
import { Section, Specimen, Specimens, type SampleNames } from "./parts.tsx";

function sampleHands(names: SampleNames): SheetHand[] {
  const past: [
    hakem: string,
    trump: SheetHand["trump"],
    we: number,
    they: number,
  ][] = [
    [names.shirin, "S", 7, 4],
    [names.shirin, "D", 5, 7],
    [names.mina, "C", 2, 7],
    [names.mina, "H", 6, 7],
    [names.mina, "S", 7, 5],
    [names.ali, "D", 7, 3],
    [names.ali, "H", 7, 6],
    [names.ali, "C", 4, 7],
    [names.babak, "S", 5, 7],
  ];
  const hands: SheetHand[] = past.map(([hakem, trump, we, they], i) => ({
    number: i + 1,
    hakem,
    trump,
    tricks: [we, they],
  }));
  hands.push({
    number: past.length + 1,
    hakem: names.babak,
    trump: "H",
    tricks: [3, 2],
    current: true,
  });
  return hands.reverse();
}

export function Score(props: { names: SampleNames }) {
  const { names } = props;
  const hands = sampleHands(names);
  return (
    <Section title="Score line and score sheet">
      <Specimens wide>
        <Specimen name="ScoreLine: 3 and 2 tricks, 4 – 5 points">
          <div className="grow">
            <ScoreLine tricks={[3, 2]} points={[4, 5]} />
          </div>
        </Specimen>
        <Specimen name="ScoreLine: no tricks yet">
          <div className="grow">
            <ScoreLine tricks={[0, 0]} points={[0, 0]} />
          </div>
        </Specimen>
        <Specimen name="ScoreLine: seven filled diamonds, the hand is won (7 and 6 tricks)">
          <div className="grow">
            <ScoreLine tricks={[7, 6]} points={[6, 6]} />
          </div>
        </Specimen>
      </Specimens>
      <Specimens>
        <Specimen name="ScoreSheet (desktop side box)">
          <div className="panel grow gallery-box">
            <ScoreSheet target={7} stake={2000} hands={hands} />
          </div>
        </Specimen>
        <Specimen name="ScoreSheet with teams (phone panel)">
          <div className="grow">
            <ScoreSheet
              target={7}
              stake={2000}
              hands={hands.slice(0, 4)}
              teams={{
                we: [names.ali, names.shirin],
                they: [names.babak, names.mina],
                tricks: [3, 2],
                points: [4, 5],
              }}
            />
          </div>
        </Specimen>
      </Specimens>
    </Section>
  );
}
