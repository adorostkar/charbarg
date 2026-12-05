import { useState } from "react";
import { HakemTag, SeatMark, TrumpMark } from "../ui/SeatMark.tsx";
import { MicButton, VoiceButton } from "../ui/Voice.tsx";
import { Section, Specimen, Specimens, type SampleNames } from "./parts.tsx";

export function SeatAndVoice(props: { names: SampleNames }) {
  const { names } = props;
  const [muted, setMuted] = useState(false);
  const [mic, setMic] = useState(true);
  return (
    <Section title="Seat mark, trump and voice">
      <Specimens>
        <Specimen name="SeatMark" on="cloth">
          <SeatMark name={names.shirin} />
        </Specimen>
        <Specimen name="SeatMark turn (slow ivory outline)" on="cloth">
          <SeatMark name={names.mina} turn />
        </Specimen>
        <Specimen name="SeatMark hakem (gold) + HakemTag" on="cloth">
          <SeatMark name={names.babak} hakem />
          <HakemTag />
        </Specimen>
        <Specimen name="SeatMark hakem and turn" on="cloth">
          <SeatMark name={names.babak} hakem turn />
        </Specimen>
        <Specimen name="TrumpMark: red suits, lapis suits" on="cloth">
          {(["H", "D", "S", "C"] as const).map((suit) => (
            <div className="trump-host" key={suit}>
              <TrumpMark suit={suit} />
            </div>
          ))}
        </Specimen>
        <Specimen
          name="VoiceButton on the cloth: quiet, talking, muted"
          on="cloth"
        >
          <VoiceButton name={names.shirin} onToggle={() => {}} />
          <VoiceButton name={names.babak} talking onToggle={() => {}} />
          <VoiceButton name={names.mina} muted onToggle={() => {}} />
        </Specimen>
        <Specimen name="VoiceButton on the page: quiet, talking, muted">
          <VoiceButton name={names.shirin} onPage onToggle={() => {}} />
          <VoiceButton name={names.babak} onPage talking onToggle={() => {}} />
          <VoiceButton name={names.mina} onPage muted onToggle={() => {}} />
        </Specimen>
        <Specimen name="VoiceButton: tap to mute and unmute" on="cloth">
          <VoiceButton
            name={names.shirin}
            talking
            muted={muted}
            onToggle={() => setMuted(!muted)}
          />
        </Specimen>
        <Specimen name="MicButton on, off (tap the first)">
          <MicButton on={mic} onToggle={() => setMic(!mic)} />
          <MicButton on={false} onToggle={() => {}} />
        </Specimen>
      </Specimens>
    </Section>
  );
}
