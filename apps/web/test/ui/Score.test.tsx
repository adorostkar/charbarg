import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import {
  ScoreLine,
  ScoreSheet,
  tallyMarks,
  type SheetHand,
} from "../../src/ui/Score.tsx";

const euro = { code: "EUR", decimals: 2 };
const within = (lang: Lang, ui: React.ReactNode) => (
  <I18nProvider currency={euro} lang={lang}>
    {ui}
  </I18nProvider>
);

describe("tally marks", () => {
  test("no tricks, no marks", () => {
    expect(tallyMarks(0)).toEqual({ width: 0, paths: [] });
  });

  test("up to four tricks are upright marks", () => {
    const { width, paths } = tallyMarks(3);
    expect(paths).toEqual(["M4 2.5v14", "M10 2.5v14", "M16 2.5v14"]);
    expect(width).toBe(19);
  });

  test("the fifth mark is struck across the four", () => {
    const { width, paths } = tallyMarks(5);
    expect(paths).toHaveLength(5);
    expect(paths[4]).toBe("M0.5 14 25.5 5");
    expect(width).toBe(27);
  });

  test("after five a new group starts beside the first", () => {
    const { width, paths } = tallyMarks(7);
    expect(paths.slice(5)).toEqual(["M35 2.5v14", "M41 2.5v14"]);
    expect(width).toBe(31 + 13);
  });
});

describe("score line", () => {
  test("screen readers get the tricks and the points in words", () => {
    render(within("en", <ScoreLine tricks={[3, 1]} points={[4, 5]} />));
    expect(screen.getByRole("img", { name: "We: 3 tricks" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "They: 1 trick" })).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Points: We 4, They 5" }),
    ).toBeTruthy();
  });

  test("Persian shows Persian digits", () => {
    render(within("fa", <ScoreLine tricks={[3, 2]} points={[4, 5]} />));
    const points = screen.getByRole("img", { name: "امتیاز: ما ۴، حریف ۵" });
    expect(points.textContent).toBe("۴–۵");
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
      screen.getByRole("img", { name: "Ali & Shirin, We: 3 tricks" }),
    ).toBeTruthy();
  });
});
