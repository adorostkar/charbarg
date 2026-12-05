import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { Seat } from "../../src/screens/table/Seat.tsx";
import { personFace } from "../../src/screens/table/seats.ts";
import { LeftStampPreview } from "../../src/ui/LeftStamp.tsx";

const euro = { code: "EUR", decimals: 2 };

const seat = (left: boolean): ReactNode => (
  <Seat
    side="e"
    face={{ ...personFace("Mina"), left }}
    cards={5}
    turn={false}
    hakem={false}
    partner={false}
  />
);

const page = (children: ReactNode, lang: "en" | "fa" = "en") => (
  <I18nProvider currency={euro} lang={lang}>
    {children}
  </I18nProvider>
);

test("a real table says in words that a player left, with no stamp", () => {
  const { container } = render(page(seat(true)));
  expect(screen.getByText("Left the table")).toBeTruthy();
  expect(container.querySelector(".left-stamp")).toBeNull();
});

test("the preview puts the stamp on the player who left, in place of the words", () => {
  const { container } = render(
    page(<LeftStampPreview>{seat(true)}</LeftStampPreview>),
  );
  expect(container.querySelector(".left-stamp")?.textContent).toBe("Left");
  expect(screen.queryByText("Left the table")).toBeNull();
  expect(screen.getByText("Mina")).toBeTruthy();
});

test("the preview leaves a player who is still at the table alone", () => {
  const { container } = render(
    page(<LeftStampPreview>{seat(false)}</LeftStampPreview>),
  );
  expect(container.querySelector(".left-stamp")).toBeNull();
});

test("the stamp speaks Persian", () => {
  const { container } = render(
    page(<LeftStampPreview>{seat(true)}</LeftStampPreview>, "fa"),
  );
  expect(container.querySelector(".left-stamp")?.textContent).toBe("ترک کرد");
});
