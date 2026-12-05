import { hokm, hokmBot, createRng, type HokmState } from "@charbarg/engine";
import type { TableInfo } from "@charbarg/protocol";
import { useMemo } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import {
  sampleFirstHand,
  sampleHokmState,
  sampleMessage,
} from "../sample/hokm.ts";
import { sampleTableWaiting, withBots } from "../sample/table.tsx";
import { HokmCloth } from "../screens/table/HokmCloth.tsx";
import {
  framesFor,
  type HokmGameMessage,
  type TableFrame,
} from "../screens/table/hokmTable.ts";
import { BeforeGameCloth } from "../screens/table/moments/BeforeGame.tsx";
import { Seat } from "../screens/table/Seat.tsx";
import { personFace, seatFace, type SeatFace } from "../screens/table/seats.ts";
import { useTeamWords } from "../screens/table/teams.ts";
import { Section, Specimen, Specimens, type SampleNames } from "./parts.tsx";

/** The message my seat gets for a state of the game. */
const messageOf = (state: HokmState): HokmGameMessage =>
  sampleMessage({ id: "gallery", state, seq: 0, events: [], now: 0 }, 20);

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
      nextHakem: 2,
      holdMs: 4000,
    };
    // The first hand: I choose the trump, or I wait for the Hakem.
    const five = ["AS", "KS", "9S", "QH", "7D"] as const;
    const iChoose = framesFor(null, messageOf(sampleFirstHand(0, five)))[0]!;
    const iWait = framesFor(null, messageOf(sampleFirstHand(1, five)))[0]!;
    // The search for the first Hakem, at the ace.
    const draws = (["9D", "4C", "KS", "7H", "AS"] as const).map(
      (card, index) => ({ seat: index % 4, card }),
    );
    const found = framesFor(null, {
      ...messageOf(sampleFirstHand(0, five)),
      events: [{ type: "hakemChosen", hakem: 0, draws }],
    })[draws.length]!;
    return { now, held: held!, newHand, result, iChoose, iWait, found };
  }, []);
}

/** The seats of the cloth in their kinds. */
function SeatKinds(props: { names: SampleNames }) {
  const { names } = props;
  const seat = (face: Partial<SeatFace>, onInvite?: () => void) => (
    <Seat
      side="e"
      face={{ ...personFace(names.mina), ...face }}
      cards={5}
      turn={false}
      hakem={false}
      partner={false}
      onInvite={onInvite}
    />
  );
  return (
    <Specimens>
      <Specimen name="Seat: a bot" on="cloth">
        {seat({ kind: "bot", name: "Bot" })}
      </Specimen>
      <Specimen name="Seat: a bot that plays for a player who left" on="cloth">
        {seat({ kind: "bot", name: "Bot", standsInFor: names.mina })}
      </Specimen>
      <Specimen name="Seat: a player who lost the connection" on="cloth">
        {seat({ away: true })}
      </Specimen>
      <Specimen
        name="Seat: empty, a button for a person who may invite"
        on="cloth"
      >
        {seat({ kind: "empty", name: "Empty seat" }, () => {})}
      </Specimen>
      <Specimen name="Seat: empty, only a mark for everyone else" on="cloth">
        {seat({ kind: "empty", name: "Empty seat" })}
      </Specimen>
    </Specimens>
  );
}

/** The cloth of the Hokm table in its states. */
export function TableStates(props: { names: SampleNames }) {
  const { names } = props;
  const { t, lang } = useI18n();
  const frames = useFrames();
  const words = useTeamWords(false, [[], []]);
  const faceOf = (seat: number) =>
    personFace([names.ali, names.babak, names.shirin, names.mina][seat] ?? "");
  const cloth = (frame: TableFrame, secondsLeft: number | null) => (
    <div className="grow gallery-table">
      <HokmCloth
        frame={frame}
        faceOf={faceOf}
        secondsLeft={secondsLeft}
        words={words}
        onPlay={() => {}}
        onChooseTrump={() => {}}
      />
    </div>
  );
  const waiting = sampleTableWaiting(lang);
  const before = (table: TableInfo) => (
    <div className="grow gallery-table">
      <BeforeGameCloth
        table={table}
        target={7}
        faceOf={(seat) =>
          seatFace(table, seat, { bot: t("bot"), empty: t("emptySeat") })
        }
        onInvite={() => {}}
        onFillBots={() => {}}
        onStart={() => {}}
        onSit={null}
      />
    </div>
  );
  return (
    <Section title="The Hokm cloth in its states">
      <SeatKinds names={names} />
      <Specimens wide>
        <Specimen name="Before the game: two seats are empty, the start button is dimmed">
          {before(waiting)}
        </Specimen>
        <Specimen name="Before the game: bots took the seats, the game can start">
          {before(withBots(waiting))}
        </Specimen>
        <Specimen name="Finding the first Hakem: the ace has a saffron outline">
          {cloth(frames.found!, null)}
        </Specimen>
        <Specimen name="The trump choice: I am the Hakem (tap a star, then the button)">
          {cloth(frames.iChoose!, null)}
        </Specimen>
        <Specimen name="The trump choice: another player is the Hakem">
          {cloth(frames.iWait!, null)}
        </Specimen>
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
