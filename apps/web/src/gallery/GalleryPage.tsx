import { LangButton } from "../ui/Button.tsx";
import {
  Buttons,
  ColoursAndType,
  EmblemsAndIcons,
  OptionPickers,
  Panels,
  TextBoxes,
} from "./Basics.tsx";
import "./gallery.css";

/**
 * Every component of the design system in every state.
 * It is a tool for review, to compare with design/tilework/index.html.
 * The names above the specimens are for developers and stay in English.
 */
export function GalleryPage() {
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
        when you use them. Switch the language with the button above.
      </p>
      <ColoursAndType />
      <Buttons />
      <Panels />
      <TextBoxes />
      <OptionPickers />
      <EmblemsAndIcons />
    </main>
  );
}
