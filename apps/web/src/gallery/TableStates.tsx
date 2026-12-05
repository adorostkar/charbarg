import { hokm, hokmBot, createRng, type HokmState } from "@charbarg/engine";
import { useMemo } from "react";
import { sampleHokmState, sampleMessage } from "../sample/hokm.ts";
import { HokmCloth } from "../screens/table/HokmCloth.tsx";
import {
  framesFor,
  type HokmGameMessage,
  type TableFrame,
} from "../screens/table/hokmTable.ts";
import { Section, Specimen, Specimens, type SampleNames } from "./parts.tsx";

/** The message my seat gets for a state of the game. */
const messageOf = (state: HokmState): HokmGameMessage =>
  sampleMessage({ state, seq: 0, events: [], now: 0 }, 20);

/** The pictures of the Hokm cloth, made with the real rules. */
function useFrames(): Record<string, TableFrame> {
  return useMemo(() => {
    const start = sampleHokmState();
    const now = framesFor(null, messageOf(start))[0]!;

    // I play the ace of clubs and take the trick.
    const taken = hokm.apply(start, 0, { type: "playCard", card: "AC" });
    const [held] = framesFor(now.view, {
      ...messageOf(taken.state),
      seq: 1,
      events: taken.events,
    });

    // A new hand: every seat has 13 cards. With this seed the Hakem sits
    // at the top. The Hakem picks trump and leads.
    let fresh = hokm.create({ seatCount: 4, options: {}, seed: "gallery-2" });
    for (let step = 0; step < 2; step++) {
      const [seat] = hokm.seatsToAct(fresh.state);
      const action = hokmBot(
        hokm.view(fresh.state, seat!),
        createRng(fresh.state.rng),
      );
      fresh = hokm.apply(fresh.state, seat!, action);
    }
    const newHand = framesFor(null, messageOf(fresh.state))[0]!;

    const result: TableFrame = {
      ...held!,
      wonBy: null,
      fresh: false,
      view: { ...held!.view, trick: [], tricksWon: [7, 4] },
      handEnded: {
        handNumber: 10,
        hakem: 1,
        trump: "H",
        tricksWon: [7, 4],
        winner: 0,
        kot: "none",
        points: 1,
        score: [5, 5],
      },
    };
    return { now, held: held!, newHand, result };
  }, []);
}

/** The cloth of the Hokm table in its states. */
export function TableStates(props: { names: SampleNames }) {
  const { names } = props;
  const frames = useFrames();
  const nameOf = (seat: number) =>
    [names.ali, names.babak, names.shirin, names.mina][seat] ?? "";
  const cloth = (frame: TableFrame, secondsLeft: number | null) => (
    <div className="grow gallery-table">
      <HokmCloth
        frame={frame}
        nameOf={nameOf}
        secondsLeft={secondsLeft}
        onPlay={() => {}}
      />
    </div>
  );
  return (
    <Section title="The Hokm cloth in its states">
      <Specimens wide>
        <Specimen name="My turn, with the countdown of the last 8 seconds (here 6)">
          {cloth(frames.now!, 6)}
        </Specimen>
        <Specimen name="A trick is won: the winning card has an ivory outline, nobody can play">
          {cloth(frames.held!, null)}
        </Specimen>
        <Specimen name="A new hand: 13 cards, the Hakem at the top, another player's turn">
          {cloth(frames.newHand!, null)}
        </Specimen>
        <Specimen name="The end of a hand: the result covers the cloth">
          {cloth(frames.result!, null)}
        </Specimen>
      </Specimens>
    </Section>
  );
}
