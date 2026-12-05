import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, test } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { sampleTableWaiting } from "../../src/sample/table.tsx";
import { BeforeGameCloth } from "../../src/screens/table/moments/BeforeGame.tsx";
import { LeftEnd } from "../../src/screens/table/moments/LeftEnd.tsx";
import { MatchEnd } from "../../src/screens/table/moments/MatchEnd.tsx";
import { ResultNumbers } from "../../src/screens/table/moments/Result.tsx";
import { MySeat, Seat } from "../../src/screens/table/Seat.tsx";
import { personFace, seatFace } from "../../src/screens/table/seats.ts";
import { useTeamWords } from "../../src/screens/table/teams.ts";
import { MatchPoints } from "../../src/ui/Score.tsx";

/*
 * The parts of the table that every game shares, used as another game
 * would use them: other numbers of seats, other words in the gold tag.
 */

const euro = { code: "EUR", decimals: 2 };
const within = (ui: React.ReactNode) => (
  <I18nProvider currency={euro} lang="en">
    {ui}
  </I18nProvider>
);
const person = (name: string): SeatInfo => ({
  kind: "person",
  user: { id: name, name },
  guest: false,
  connected: true,
  keptUntil: null,
  chips: null,
});

function before(table: TableInfo, target?: number) {
  return within(
    <BeforeGameCloth
      table={table}
      target={target}
      faceOf={(seat) => seatFace(table, seat, { bot: "Bot", empty: "Empty" })}
      onInvite={() => {}}
      onFillBots={null}
      onStart={() => {}}
      onSit={null}
    />,
  );
}
const sides = () =>
  [...document.querySelectorAll(".seat")].map(
    (seat) => /seat--([new])/.exec(seat.className)![1],
  );

describe("the table before a game, for other numbers of seats", () => {
  const base = sampleTableWaiting("en");

  test("two seats: the other player sits across, and is no partner", () => {
    const table: TableInfo = {
      ...base,
      game: "charbarg",
      seats: [person("Ali"), person("Mina")],
    };
    render(before(table, 62));
    expect(sides()).toEqual(["n"]);
    expect(screen.queryByText("Partner")).toBeNull();
    expect(screen.getByText("Everyone is here")).toBeTruthy();
    expect(
      screen.getByText("Match to 62 points · Stake €20 a player"),
    ).toBeTruthy();
    // The art in the middle is the art of the game of the table.
    expect(document.querySelector(".cloth-art--charbarg")).toBeTruthy();
  });

  test("three seats: right and left, the top stays empty, the middle keeps its place", () => {
    const table: TableInfo = {
      ...base,
      game: "charbarg",
      seats: [person("Ali"), { kind: "empty" }, person("Mina")],
    };
    render(before(table));
    expect(sides()).toEqual(["w", "e"]);
    expect(document.querySelector(".table-cloth__top")!.children).toHaveLength(
      0,
    );
    expect(screen.getByText("Charbarg needs 3 players.")).toBeTruthy();
    // With no points to win there is no line with the terms.
    expect(screen.queryByText(/Match to/)).toBeNull();
  });
});

describe("a seat, for another game", () => {
  test("the gold tag takes other words, and a seat takes one more line", () => {
    render(
      within(
        <Seat
          side="e"
          face={personFace("Mina")}
          cards={3}
          turn={false}
          hakem
          tag="Bid 120"
          note="Won 2 of 4"
          partner={false}
        />,
      ),
    );
    expect(screen.getByText("Bid 120").className).toBe("hakem-tag");
    expect(screen.getByText("Won 2 of 4")).toBeTruthy();
    expect(screen.queryByText("Hakem")).toBeNull();
  });

  test("my row takes a node as its hint, such as a card in the line", () => {
    render(
      within(
        <MySeat
          face={personFace("Ali")}
          tags={["You"]}
          hakem={false}
          turn
          countdown={null}
          now="Your turn"
          hint={
            <>
              <b data-testid="card">4♣</b> can capture in 2 ways
            </>
          }
        />,
      ),
    );
    expect(screen.getByTestId("card").textContent).toBe("4♣");
  });
});

describe("a number below zero in a result", () => {
  const sides = [
    { label: "ما", points: -40 },
    { label: "حریف", points: 165 },
  ];
  const fa = (ui: React.ReactNode) => (
    <I18nProvider currency={euro} lang="fa">
      {ui}
    </I18nProvider>
  );

  test("in Persian the true minus sign stays in front of the digits", () => {
    render(fa(<ResultNumbers sides={sides} />));
    const number = screen.getByText("−۴۰");
    expect(number.tagName).toBe("BDI");
    expect(number.getAttribute("dir")).toBe("ltr");
    // A number of zero or more needs no direction of its own.
    expect(screen.getByText("۱۶۵").tagName).toBe("B");
    expect(screen.getByRole("img", { name: "ما −۴۰، حریف ۱۶۵" })).toBeTruthy();
  });

  test("in English it is the true minus sign too, not a hyphen", () => {
    render(within(<ResultNumbers sides={sides} />));
    expect(screen.getByText("−40")).toBeTruthy();
  });

  test("the score of a match that ended early keeps the sign in front", () => {
    render(
      fa(
        <MemoryRouter>
          <LeftEnd
            leftBy="مینا"
            points={[-40, 165]}
            stake={0}
            debts={null}
            spared={null}
            meId="ali"
            lobby
            onStay={() => {}}
            onSeeAccounts={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(screen.getByText("−۴۰").tagName).toBe("BDI");
  });

  test("the match points above the cloth keep the sign in front, and mark it", () => {
    render(fa(<MatchPoints points={[-40, 165]} />));
    expect(screen.getByText("−۴۰").tagName).toBe("BDI");
    expect(screen.getByText("−۴۰").parentElement?.className).toBe("is-neg");
    expect(screen.getByText("۱۶۵").className).toBe("");
    expect(
      screen.getByRole("img", { name: "امتیاز: ما −۴۰، حریف ۱۶۵" }),
    ).toBeTruthy();
  });
});

describe("a result, for a game with players who play alone", () => {
  test("a match that ended early takes the points of three players", () => {
    render(
      within(
        <MemoryRouter>
          <LeftEnd
            leftBy="Mina"
            points={[41, 64, 37]}
            stake={0}
            debts={null}
            spared={null}
            meId="ali"
            lobby
            onStay={() => {}}
            onSeeAccounts={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(screen.getByText(/The score was/).textContent).toMatch(
      /The score was 41 – 64 – 37\.$/,
    );
  });

  test("the end of the match takes its title and one number for each side", () => {
    render(
      within(
        <MemoryRouter>
          <MatchEnd
            title="Mina won the match"
            hands={6}
            sides={[
              { label: "You", points: 41 },
              { label: "Mina", points: 64 },
              { label: "Babak", points: 37 },
            ]}
            stake={0}
            debts={null}
            meId="ali"
            lobby
            onPlayAgain={() => {}}
            onSeeAccounts={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(
      screen.getByRole("heading", { name: "Mina won the match" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "You 41, Mina 64, Babak 37" }),
    ).toBeTruthy();
  });
});

describe("the words for the two teams", () => {
  function Words(props: {
    watching: boolean;
    players: Parameters<typeof useTeamWords>[1];
  }) {
    const words = useTeamWords(props.watching, props.players);
    return (
      <ul>
        <li>{words.short.join(" / ")}</li>
        <li>{words.long.join(" / ")}</li>
        <li>{words.won("hand", true)}</li>
        <li>{words.won("match", false)}</li>
      </ul>
    );
  }
  const lines = () =>
    [...document.querySelectorAll("li")].map((line) => line.textContent);
  const four = [
    ["Kaveh", "Omid"],
    ["Leila", "Nasrin"],
  ] as const;

  test("a player reads We and They, and who won as their own team", () => {
    render(within(<Words watching={false} players={four} />));
    expect(lines()).toEqual([
      "We / They",
      "We / They",
      "Your team wins the hand",
      "They won the match",
    ]);
  });

  test("a person who watches reads the names of the players", () => {
    render(within(<Words watching players={four} />));
    expect(lines()).toEqual([
      "Team 1 / Team 2",
      "Kaveh & Omid / Leila & Nasrin",
      "Kaveh & Omid won the hand",
      "Leila & Nasrin won the match",
    ]);
  });

  test("with a seat that is empty, a person who watches reads Team 1 and Team 2", () => {
    render(
      within(
        <Words
          watching
          players={[
            ["Kaveh", null],
            ["Leila", "Nasrin"],
          ]}
        />,
      ),
    );
    expect(lines()).toEqual([
      "Team 1 / Team 2",
      "Team 1 / Team 2",
      "Team 1 won the hand",
      "Team 2 won the match",
    ]);
  });
});
