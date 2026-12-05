import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { orderGames } from "../../src/games.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { en } from "../../src/i18n/messages.ts";
import { sampleMe } from "../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../src/sample/site.ts";
import { StatsScreen } from "../../src/screens/stats/StatsScreen.tsx";
import {
  agoText,
  matchPeople,
  scoreMineFirst,
  sumTotals,
} from "../../src/screens/stats/stats.ts";
import type { HistoryGame, LeaderboardFilter } from "@charbarg/protocol";
import { useState } from "react";
import { sampleStats, type SampleStatsKind } from "../../src/sample/stats.ts";

const NOW = new Date(2026, 11, 5, 20, 0);
const games = orderGames(SAMPLE_SITE.games);
const sample = sampleStats("en", NOW.getTime());

/** The screen with the sample numbers, and a filter that works. */
function Page(props: {
  lang: Lang;
  kind?: SampleStatsKind;
  history?: HistoryGame[];
  hasOlder?: boolean;
  onOlder?: () => Promise<void>;
  onSeeTables?: () => void;
}) {
  const data = sampleStats(props.lang, NOW.getTime(), props.kind);
  const [filter, setFilter] = useState<LeaderboardFilter>("all");
  return (
    <StatsScreen
      me={sampleMe(props.lang)}
      site={SAMPLE_SITE}
      stats={data.stats}
      board={data.board(filter)}
      filter={filter}
      onFilter={setFilter}
      history={props.history ?? data.history}
      hasOlder={props.hasOlder ?? false}
      onOlder={props.onOlder ?? (async () => {})}
      onSeeTables={props.onSeeTables ?? (() => {})}
      now={NOW}
    />
  );
}
function page(
  lang: Lang = "en",
  props: Omit<Parameters<typeof Page>[0], "lang"> = {},
) {
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <Page lang={lang} {...props} />
    </I18nProvider>
  );
}
const panel = (title: string) =>
  within(screen.getByRole("heading", { name: title }).closest("section")!);

describe("the numbers", () => {
  test("the summary adds up the games with a stake, and leaves 21 out", () => {
    expect(sumTotals(sample.stats.games, games)).toEqual({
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

  test("a match in the history: my side first, bots by number, who left", () => {
    const words = { bot: "Bot", botN: (n: number) => `Bot ${n}` };
    const match = (id: string) =>
      sample.history.find((game) => game.id === id) as Extract<
        HistoryGame,
        { kind: "match" }
      >;
    // I sat on side 1 of a match that ended 4 – 7 for side 0.
    expect(scoreMineFirst({ ...match("r1"), side: 1, score: [4, 7] })).toEqual([
      7, 4,
    ]);
    expect(scoreMineFirst(match("r6"))).toBeNull();

    expect(matchPeople(match("r7"), "ali", words)).toEqual({
      partners: ["Leila"],
      opponents: ["Bot 1", "Bot 2"],
      leftBy: null,
    });
    expect(matchPeople(match("r6"), "ali", words).leftBy).toBe("Saman");
    // The same match, as Saman sees it.
    expect(matchPeople({ ...match("r6"), side: 1 }, "saman", words)).toEqual({
      partners: ["Omid"],
      opponents: ["Ali", "Nasrin"],
      leftBy: "me",
    });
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

  test("my row comes after the first ten when I am not among them", () => {
    const board = sample.board("all");
    const me = { ...board.you!, rank: 14 };
    render(
      <I18nProvider currency={SAMPLE_SITE.currency} lang="en">
        <StatsScreen
          me={sampleMe("en")}
          site={SAMPLE_SITE}
          stats={sample.stats}
          board={{
            ...board,
            rows: board.rows.filter((row) => row.user.id !== me.user.id),
            you: me,
          }}
          filter="all"
          onFilter={() => {}}
          history={[]}
          hasOlder={false}
          onOlder={async () => {}}
          onSeeTables={() => {}}
        />
      </I18nProvider>,
    );
    const rows = panel("Leaderboard").getAllByRole("row");
    expect(rows).toHaveLength(11);
    const last = rows[10]!;
    expect(last.classList.contains("is-self")).toBe(true);
    expect(last.querySelector("td")!.textContent).toBe("14");
    expect(screen.queryByText(/You are not on the board yet/)).toBeNull();
  });

  test("five recent games show; the link shows the rest, then asks for older ones", async () => {
    const onOlder = vi.fn(async () => {});
    render(page("en", { hasOlder: true, onOlder }));
    const recent = panel("Recent games");
    expect(recent.getAllByRole("listitem")).toHaveLength(5);
    await userEvent.click(
      recent.getByRole("button", { name: "See all games" }),
    );
    expect(recent.getAllByRole("listitem")).toHaveLength(7);
    // A match that ended because a player left has no score.
    expect(
      recent.getByText("9 days ago · Won · Saman left the table"),
    ).toBeTruthy();
    expect(recent.getByText("With Leila, against Bot 1 & Bot 2")).toBeTruthy();
    expect(recent.queryByRole("button", { name: "See all games" })).toBeNull();
    await userEvent.click(recent.getByRole("button", { name: "Older games" }));
    expect(onOlder).toHaveBeenCalledTimes(1);
  });

  test("with five games or fewer and no older ones, there is no link", () => {
    render(page("en", { history: sample.history.slice(0, 5) }));
    const recent = panel("Recent games");
    expect(recent.getAllByRole("listitem")).toHaveLength(5);
    expect(recent.queryByRole("button")).toBeNull();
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

describe("nothing to show", () => {
  test("a new site: no numbers, no board, and a way to the tables", async () => {
    const onSeeTables = vi.fn();
    render(page("en", { kind: "site", onSeeTables }));
    expect(document.querySelector(".stats-summary")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      panel("Your games").getByText("You have not finished a match yet"),
    ).toBeTruthy();
    const board = panel("Leaderboard");
    expect(board.getByText("Nobody has finished a match yet")).toBeTruthy();
    expect(board.queryByRole("group")).toBeNull();
    expect(
      panel("Recent games").getByText("Your finished matches show here."),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "See the tables" }),
    );
    expect(onSeeTables).toHaveBeenCalledTimes(1);
  });

  test("the others have played, I have not: the board without me, and why", () => {
    render(page("en", { kind: "me" }));
    const board = panel("Leaderboard");
    expect(board.getAllByRole("row")).toHaveLength(10);
    expect(board.queryByText("(you)")).toBeNull();
    expect(
      board.getByText(
        "You are not on the board yet. Finish one match to appear.",
      ),
    ).toBeTruthy();
  });

  test("a game nobody has finished says so, and the filter stays", () => {
    const board = sample.board("all");
    render(
      <I18nProvider currency={SAMPLE_SITE.currency} lang="en">
        <StatsScreen
          me={sampleMe("en")}
          site={SAMPLE_SITE}
          stats={sample.stats}
          board={{ ...board, game: "spades", rows: [], you: null, players: 0 }}
          filter="spades"
          onFilter={() => {}}
          history={[]}
          hasOlder={false}
          onOlder={async () => {}}
          onSeeTables={() => {}}
        />
      </I18nProvider>,
    );
    const panelOf = panel("Leaderboard");
    expect(
      panelOf.getByText("Nobody has finished a match of Spades yet."),
    ).toBeTruthy();
    expect(
      panelOf.getByRole("button", { name: "Spades", pressed: true }),
    ).toBeTruthy();
    expect(panelOf.queryByRole("table")).toBeNull();
  });

  test("a guest gets no leaderboard", () => {
    render(
      <I18nProvider currency={SAMPLE_SITE.currency} lang="en">
        <StatsScreen
          me={sampleMe("en")}
          site={SAMPLE_SITE}
          stats={sample.stats}
          board={null}
          filter="all"
          onFilter={() => {}}
          history={[]}
          hasOlder={false}
          onOlder={async () => {}}
          onSeeTables={() => {}}
        />
      </I18nProvider>,
    );
    expect(screen.queryByRole("heading", { name: "Leaderboard" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Your games" })).toBeTruthy();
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
