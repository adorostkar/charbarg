import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { Seat } from "../../src/screens/table/Seat.tsx";
import { personFace, type SeatFace } from "../../src/screens/table/seats.ts";

const euro = { code: "EUR", decimals: 2 };

const seat = (face: Partial<SeatFace>): ReactNode => (
  <Seat
    side="e"
    face={{ ...personFace("Mina"), ...face }}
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

const stamp = (container: HTMLElement) =>
  container.querySelector(".seat-mark .left-stamp");

test("a player who left has the stamp on the star, and the name stays", () => {
  const { container } = render(page(seat({ left: true })));
  expect(stamp(container)?.textContent).toBe("Left");
  expect(container.querySelector(".seat__who")!.textContent).toBe("Mina");
});

test("a player who is at the table, or only lost the connection, has no stamp", () => {
  const here = render(page(seat({})));
  expect(stamp(here.container)).toBeNull();
  here.unmount();
  const away = render(page(seat({ away: true })));
  expect(stamp(away.container)).toBeNull();
  expect(screen.getByText("Reconnecting")).toBeTruthy();
});

test("a bot that plays for a player who left has no stamp", () => {
  const { container } = render(
    page(seat({ kind: "bot", name: "Bot", standsInFor: "Mina" })),
  );
  expect(stamp(container)).toBeNull();
  expect(screen.getByText("for Mina")).toBeTruthy();
});

test("the stamp speaks Persian", () => {
  const { container } = render(page(seat({ left: true }), "fa"));
  expect(stamp(container)?.textContent).toBe("ترک کرد");
});
