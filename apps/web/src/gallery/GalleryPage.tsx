import { useEffect } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import {
  isPhonePreview,
  PHONE_PREVIEW_BASE,
} from "../preview/PhonePreview.tsx";
import { LangButton } from "../ui/Button.tsx";
import {
  Buttons,
  ColoursAndType,
  EmblemsAndIcons,
  OptionPickers,
  Panels,
  TextBoxes,
} from "./Basics.tsx";
import { CardsAndCloth } from "./Cards.tsx";
import { BarsAndSheets } from "./Chrome.tsx";
import "./gallery.css";
import { SAMPLE_NAMES } from "./parts.tsx";
import { SeatAndVoice } from "./Seats.tsx";
import { Score } from "./Scores.tsx";
import { Reactions } from "./Shouts.tsx";
import { TableStates } from "./TableStates.tsx";

/**
 * Every component of the design system in every state.
 * It is a tool for review, to compare with design/tilework/index.html.
 * The names above the specimens are for developers and stay in English.
 */
export function GalleryPage() {
  const { lang } = useI18n();
  const names = SAMPLE_NAMES[lang];

  // An address such as /gallery#buttons opens the page at that part.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  return (
    <main className="gallery">
      <div className="specimen__box specimen__box--bar">
        <h1 className="heading" style={{ flex: 1, fontSize: 24 }}>
          Design system
        </h1>
        <LangButton />
      </div>
      <p className="gallery__intro" dir="ltr">
        Every component in every state. Hover, press and keyboard focus show
        when you use them. Switch the language with the button above.{" "}
        {isPhonePreview(window.location.pathname) ? (
          <a href="/gallery">Show this page in the whole window.</a>
        ) : (
          <a href={`${PHONE_PREVIEW_BASE}/gallery`}>
            Show this page in the phone preview.
          </a>
        )}
      </p>
      <ColoursAndType />
      <Buttons />
      <Panels />
      <TextBoxes />
      <OptionPickers />
      <EmblemsAndIcons />
      <BarsAndSheets userName={names.ali} />
      <CardsAndCloth />
      <SeatAndVoice names={names} />
      <Score names={names} />
      <Reactions names={names} />
      <TableStates names={names} />
    </main>
  );
}
