import type { Card } from "@charbarg/engine";
import { GAME_IDS } from "@charbarg/protocol";
import { useState, type CSSProperties } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { Cloth, ClothArt } from "../ui/Cloth.tsx";
import { CardBack, CardBacks, Hand, PlayingCard } from "../ui/PlayingCard.tsx";
import { Section, Specimen, Specimens } from "./parts.tsx";

const FACES: Card[] = ["AS", "KH", "QD", "JC", "TS", "7H", "2D", "9C"];
const HAND: Card[] = ["KS", "9S", "QH", "5H", "AC", "7C", "JD", "6D"];
const FEW: Card[] = ["4C", "7D", "KS", "9H"];

export function CardsAndCloth() {
  const { t } = useI18n();
  const [played, setPlayed] = useState<Card | null>(null);
  const [picked, setPicked] = useState<Card | null>("7D");
  const [chosen, setChosen] = useState<Card[]>(["9S", "JD"]);
  return (
    <Section title="Playing cards and the cloth">
      <Specimens wide>
        <Specimen
          name="PlayingCard: ace, court cards (faint star), number cards. Ranks stay Latin."
          on="cloth"
        >
          {FACES.map((card) => (
            <PlayingCard key={card} card={card} />
          ))}
          <PlayingCard card="QS" style={{ "--w": "104px" } as CSSProperties} />
        </Specimen>
        <Specimen name="Hand, my turn: cards I may play are lifted, the others are tinted. Click a lifted card.">
          <Cloth className="grow">
            <Hand cards={HAND} playable={["AC", "7C"]} onPlay={setPlayed} />
          </Cloth>
          <span className="note" dir="ltr">
            onPlay: {played ?? "–"}
          </span>
        </Specimen>
        <Specimen name="Hand, not my turn: no card is marked">
          <Cloth className="grow">
            <Hand cards={HAND} playable={null} onPlay={() => {}} />
          </Cloth>
        </Specimen>
      </Specimens>
      <Specimens>
        <Specimen name="CardBacks: 7, 13, 1" on="cloth">
          <CardBacks count={7} />
          <CardBacks count={13} />
          <CardBacks count={1} />
        </Specimen>
        <Specimen
          name="CardBack: a card face down, plain and with something on it"
          on="cloth"
        >
          <CardBack />
          <CardBack style={{ "--w": "42px" } as CSSProperties}>
            <b className="gallery-deck-count">28</b>
          </CardBack>
        </Specimen>
      </Specimens>
      <Specimens wide>
        <Specimen name="Hand apart, with a picked card: four cards or fewer never overlap. Click a card to pick it.">
          <Cloth className="grow">
            <Hand
              cards={FEW}
              playable={FEW}
              picked={picked}
              apart
              onPlay={setPicked}
            />
          </Cloth>
        </Specimen>
        <Specimen name="Hand with several picked cards: a card I can tap is not lifted, only the chosen ones are. Click cards to choose them and to put them back.">
          <Cloth className="grow">
            <Hand
              cards={HAND}
              playable={HAND}
              picked={chosen}
              onPlay={(card) =>
                setChosen((old) =>
                  old.includes(card)
                    ? old.filter((one) => one !== card)
                    : [...old, card],
                )
              }
            />
          </Cloth>
        </Specimen>
      </Specimens>
      <Specimens>
        {GAME_IDS.map((game) => (
          <Specimen key={game} name={`Cloth + ClothArt ${game}`}>
            <Cloth className="grow gallery-cloth">
              <div className="gallery-cloth__mid">
                <ClothArt game={game} />
                <b>{t(`g_${game}`)}</b>
              </div>
            </Cloth>
          </Specimen>
        ))}
      </Specimens>
    </Section>
  );
}
