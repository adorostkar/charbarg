import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { orderGames } from "../../src/games.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { en } from "../../src/i18n/messages.ts";
import { sampleMe } from "../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../src/sample/site.ts";
import { sampleStats } from "../../src/sample/stats.ts";
import { StatsScreen } from "../../src/screens/stats/StatsScreen.tsx";
import {
  agoText,
  leaderboard,
  sumTotals,
} from "../../src/screens/stats/stats.ts";

const NOW = new Date(2026, 11, 5, 20, 0);
const games = orderGames(SAMPLE_SITE.games);
const stats = sampleStats("en", NOW.getTime());

function page(lang: Lang = "en", onSeeAllGames = () => {}) {
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <StatsScreen
        me={sampleMe(lang)}
        site={SAMPLE_SITE}
        stats={sampleStats(lang, NOW.getTime())}
        now={NOW}
        onSeeAllGames={onSeeAllGames}
      />
    </I18nProvider>
  );
}
const panel = (title: string) =>
  within(screen.getByRole("heading", { name: title }).closest("section")!);

describe("the numbers", () => {
  test("the summary adds up the games with a stake, and leaves 21 out", () => {
    expect(sumTotals(stats.mine, games)).toEqual({
      played: 108,
      won: 57,
      net: 9000,
    });
    render(page());
    const summary = within(document.querySelector(".stats-summary")!);
    expect(summary.getByText("108")).toBeTruthy();
    expect(summary.getByText("won (53%)")).toBeTruthy();
    expect(summary.getByText("+€90")).toBeTruthy();
  });

  test("the leaderboard is sorted by wins, then by win rate", () => {
    const all = leaderboard(stats.players, "all", games);
    // Nasrin and Kaveh both won 51. Nasrin played fewer matches.
    expect(all.slice(0, 4).map((row) => row.user.name)).toEqual([
      "Shirin",
      "Ali",
      "Nasrin",
      "Kaveh",
    ]);
    const wins = all.map((row) => row.totals.won);
    expect(wins).toEqual([...wins].sort((a, b) => b - a));

    // Same wins: the one who played fewer matches comes first.
    const tie = leaderboard(
      [
        {
          user: { id: "a", name: "A" },
          games: { hokm: { played: 10, won: 5, net: 0 } },
        },
        {
          user: { id: "b", name: "B" },
          games: { hokm: { played: 8, won: 5, net: 0 } },
        },
      ],
      "hokm",
      games,
    );
    expect(tie.map((row) => row.user.id)).toEqual(["b", "a"]);
  });
});

describe("the page", () => {
  test("the 21 row has no money, and a note says why", () => {
    render(page());
    const row = panel("Your games").getByText("21").closest("tr")!;
    expect(within(row).getByText("–")).toBeTruthy();
    expect(within(row).getByText("120")).toBeTruthy();
    expect(panel("Your games").getByText(/21 row counts hands/)).toBeTruthy();
  });

  test("money won has a plus sign, money lost a minus sign", () => {
    render(page());
    const games = panel("Your games");
    expect(games.getByText("+€85").classList.contains("money--plus")).toBe(
      true,
    );
    expect(games.getByText("−€40").classList.contains("money--minus")).toBe(
      true,
    );
  });

  test("my own row is marked on the leaderboard", () => {
    render(page());
    const board = panel("Leaderboard");
    expect(
      board.getByText("The 10 most active of 21 members, sorted by wins."),
    ).toBeTruthy();
    const mine = board.getByText("(you)").closest("tr")!;
    expect(mine.classList.contains("is-self")).toBe(true);
    expect(mine.querySelector("td")!.textContent).toBe("2");
    expect(board.getAllByRole("row")).toHaveLength(11);
  });

  test("the filter shows one game, and has only the games with a stake", async () => {
    render(page());
    const board = panel("Leaderboard");
    expect(board.queryByRole("button", { name: "21" })).toBeNull();
    await userEvent.click(board.getByRole("button", { name: "Poker" }));
    const first = board.getAllByRole("row")[1]!;
    expect(within(first).getByText("Dariush")).toBeTruthy();
    expect(within(first).getByText("+€310")).toBeTruthy();
  });

  test("recent games say when, the result, with whom, and the money", () => {
    render(page());
    const recent = panel("Recent games");
    expect(recent.getByText("Yesterday · Won 7 – 4")).toBeTruthy();
    expect(
      recent.getAllByText("With Shirin, against Babak & Mina"),
    ).toHaveLength(2);
    expect(recent.getByText("3 days ago · Lost")).toBeTruthy();
    expect(recent.getByText("Sat down with €100, left with €65")).toBeTruthy();
    expect(recent.getByText("Against Leila")).toBeTruthy();
    expect(recent.getByText("A week ago · Won 7 – 5")).toBeTruthy();
    expect(
      recent.getByText("Shirin. You won 19 of your 28 matches together."),
    ).toBeTruthy();
  });

  test("the link to all games tells the owner", async () => {
    const onSeeAllGames = vi.fn();
    render(page("en", onSeeAllGames));
    await userEvent.click(
      screen.getByRole("button", { name: "See all games" }),
    );
    expect(onSeeAllGames).toHaveBeenCalledTimes(1);
  });

  test("Persian keeps the sign in front of the number", () => {
    render(page("fa"));
    const amount = panel("بازی‌های شما").getByText("−۴۰");
    expect(amount.tagName).toBe("BDI");
    expect(amount.getAttribute("dir")).toBe("ltr");
    expect(amount.parentElement!.textContent).toBe("−۴۰ یورو");
    expect(panel("بازی‌های اخیر").getByText("دیروز · برد ۷ – ۴")).toBeTruthy();
  });
});

test("when a game ended, in words", () => {
  const t = (key: keyof typeof en, ...values: (string | number)[]) =>
    en[key].replace("{0}", String(values[0]));
  const day = 24 * 60 * 60 * 1000;
  const now = NOW.getTime();
  const ago = (days: number) => agoText(now - days * day, now, "en", t);
  expect(ago(0)).toBe("Today");
  expect(ago(1)).toBe("Yesterday");
  expect(ago(6)).toBe("6 days ago");
  expect(ago(7)).toBe("A week ago");
  expect(ago(8)).toBe("8 days ago");
  expect(ago(13)).toBe("13 days ago");
  expect(ago(14)).toBe("2 weeks ago");
  expect(ago(34)).toBe("4 weeks ago");
  expect(ago(35)).toBe("Oct 31, 2026");
});
