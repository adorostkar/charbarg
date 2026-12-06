import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { ScoreLine, ScoreSheet, type SheetHand } from "../../src/ui/Score.tsx";

const euro = { code: "EUR", decimals: 2 };
const within = (lang: Lang, ui: React.ReactNode) => (
  <I18nProvider currency={euro} lang={lang}>
    {ui}
  </I18nProvider>
);

/** The diamonds of each row on the page: "on" or "off", first to last. */
const pips = () =>
  [...document.querySelectorAll(".trick-pips")].map((row) =>
    [...row.children]
      .map((pip) => (pip.classList.contains("is-on") ? "◆" : "◇"))
      .join(""),
  );

describe("the tricks of a side as diamonds", () => {
  test("seven diamonds for each side, one filled for each trick", () => {
    render(within("en", <ScoreLine tricks={[3, 0]} points={[4, 5]} />));
    expect(pips()).toEqual(["◆◆◆◇◇◇◇", "◇◇◇◇◇◇◇"]);
  });

  test("seven filled diamonds: the hand is won", () => {
    render(within("en", <ScoreLine tricks={[7, 6]} points={[4, 5]} />));
    expect(pips()).toEqual(["◆◆◆◆◆◆◆", "◆◆◆◆◆◆◇"]);
  });

  test("only the diamond of a trick that was just won moves", () => {
    const line = (we: number) =>
      within("en", <ScoreLine tricks={[we, 2]} points={[0, 0]} />);
    const moving = () =>
      [...document.querySelectorAll(".trick-pips")].map((row) =>
        [...row.children].findIndex((pip) => pip.classList.contains("is-new")),
      );
    // A page that opens in the middle of a hand: nothing moves.
    const { rerender } = render(line(3));
    expect(moving()).toEqual([-1, -1]);
    rerender(line(4));
    expect(moving()).toEqual([3, -1]);
    // A new hand starts from nothing: nothing moves.
    rerender(line(0));
    expect(moving()).toEqual([-1, -1]);
  });
});

describe("score line", () => {
  test("screen readers get the tricks and the points in words", () => {
    render(within("en", <ScoreLine tricks={[3, 1]} points={[4, 5]} />));
    expect(screen.getByRole("img", { name: "We: 3 of 7 tricks" })).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "They: 1 of 7 tricks" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 4, They 5" }),
    ).toBeTruthy();
  });

  test("Persian shows Persian digits", () => {
    render(within("fa", <ScoreLine tricks={[3, 2]} points={[4, 5]} />));
    const points = screen.getByRole("img", { name: "امتیاز: ما ۴، حریف ۵" });
    expect(points.textContent).toBe("۴–۵");
    expect(screen.getByRole("img", { name: "ما: ۳ دست از ۷" })).toBeTruthy();
  });
});

describe("score sheet", () => {
  const hands: SheetHand[] = [
    { number: 3, hakem: "Babak", trump: "H", tricks: [3, 2], current: true },
    { number: 2, hakem: "Babak", trump: "S", tricks: [5, 7] },
    { number: 1, hakem: "Ali", trump: "D", tricks: [7, 3] },
  ];

  test("the winner of a past hand is bold, the current hand has no winner", () => {
    render(within("en", <ScoreSheet target={7} stake={2000} hands={hands} />));
    expect(screen.getByText("Match to 7 points · Stake €20")).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    const wins = rows.map((row) =>
      [...row.querySelectorAll("td.is-win")].map((cell) => cell.textContent),
    );
    expect(wins).toEqual([[], ["7"], ["7"]]);
    expect(rows.map((row) => row.classList.contains("is-current"))).toEqual([
      true,
      false,
      false,
    ]);
    expect(screen.getByRole("img", { name: "Hearts" })).toBeTruthy();
  });

  test("before the first hand it says so, and a table with no stake says that", () => {
    render(within("en", <ScoreSheet target={7} stake={0} hands={[]} />));
    expect(screen.getByText("Match to 7 points · No stake")).toBeTruthy();
    expect(screen.getByText("No hand has been played yet.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("the teams show only when they are given", () => {
    const { rerender } = render(
      within("en", <ScoreSheet target={7} stake={2000} hands={hands} />),
    );
    expect(screen.queryByText("Ali & Shirin")).toBeNull();
    rerender(
      within(
        "en",
        <ScoreSheet
          target={7}
          stake={2000}
          hands={hands}
          teams={{
            we: ["Ali", "Shirin"],
            they: ["Babak", "Mina"],
            tricks: [3, 2],
            points: [4, 5],
          }}
        />,
      ),
    );
    expect(
      screen.getByRole("img", { name: "Ali & Shirin, We: 3 of 7 tricks" }),
    ).toBeTruthy();
    // The strip is not on this page: the two rows are those of the sheet.
    expect(pips()).toEqual(["◆◆◆◇◇◇◇", "◆◆◇◇◇◇◇"]);
  });
});
