import type { SeatInfo, TableInfo } from "@charbarg/protocol";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, test } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { sampleTableWaiting } from "../../src/sample/table.tsx";
import { isHandsTable, turnsAreTimed } from "../../src/screens/table/common.ts";
import { BeforeGameCloth } from "../../src/screens/table/moments/BeforeGame.tsx";
import {
  NoticeSlip,
  OfflineLayer,
} from "../../src/screens/table/moments/Notice.tsx";
import { SeatBackBrief } from "../../src/screens/table/moments/Watch.tsx";
import { LeftEnd } from "../../src/screens/table/moments/LeftEnd.tsx";
import { MatchEnd } from "../../src/screens/table/moments/MatchEnd.tsx";
import { ResultNumbers } from "../../src/screens/table/moments/Result.tsx";
import { MySeat, Seat } from "../../src/screens/table/Seat.tsx";
import {
  gameFace,
  personFace,
  seatFace,
} from "../../src/screens/table/seats.ts";
import { TableTimesProvider } from "../../src/screens/table/tableTimes.tsx";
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
    // No line of the game was given, so there is none.
    expect(document.querySelector(".result__small")).toBeNull();
  });

  test("the end of the match has a place for one line of the game, right under the points", () => {
    render(
      within(
        <MemoryRouter>
          <MatchEnd
            title="Mina won the match"
            hands={2}
            sides={[
              { label: "You", points: 12 },
              { label: "Mina", points: 31 },
            ]}
            note="The match was stopped early."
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
    const note = screen.getByText("The match was stopped early.");
    expect(note.className).toBe("result__small");
    expect(note.previousElementSibling).toBe(
      screen.getByRole("img", { name: "You 12, Mina 31" }),
    );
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

describe("who plays a game seat", () => {
  const words = {
    bot: "Bot",
    empty: "Empty",
    botN: (number: number) => `Bot ${number}`,
  };
  const user = (name: string) => ({ id: name, name });
  const base = sampleTableWaiting("en");
  const table = (seats: SeatInfo[]): TableInfo => ({ ...base, seats });
  const bot = (forName?: string): SeatInfo => ({
    kind: "bot",
    standsInFor: forName ? user(forName) : null,
    chips: null,
  });
  const started = (...names: (string | null)[]) => ({
    seatMap: names.map((_, seat) => seat),
    players: names.map((name) => ({
      user: name === null ? null : user(name),
      left: false,
    })),
  });

  test("a player who is there has the face of the seat at the table", () => {
    const at = table([person("Ali"), person("Mina")]);
    expect(gameFace(at, started("Ali", "Mina"), 1, words)).toMatchObject({
      kind: "person",
      name: "Mina",
      tableSeat: 1,
    });
  });

  test("a person who sat down in the hand is not on the cards of the player who left", () => {
    // Mina left in the hand. Omid took her seat and waits for the next hand.
    const at = table([person("Ali"), person("Omid")]);
    const game = started("Ali", "Mina");
    game.players[1]!.left = true;
    expect(gameFace(at, game, 1, words)).toEqual({
      kind: "person",
      name: "Mina",
      standsInFor: null,
      away: false,
      left: true,
      tableSeat: null,
    });
    // The seat of the table itself shows Omid.
    expect(seatFace(at, 1, words).name).toBe("Omid");
  });

  test("a bot that took the seat of a player who left plays for that player", () => {
    const at = table([person("Ali"), bot("Mina")]);
    const game = started("Ali", "Mina");
    game.players[1]!.left = true;
    expect(gameFace(at, game, 1, words)).toMatchObject({
      kind: "bot",
      name: "Bot",
      standsInFor: "Mina",
      tableSeat: 1,
    });
  });

  test("a message that does not name the players gives the seats of the table", () => {
    const at = table([person("Ali"), person("Mina")]);
    expect(
      gameFace(at, { seatMap: [1, 0], players: [] }, 0, words),
    ).toMatchObject({ name: "Mina", tableSeat: 1 });
    expect(gameFace(at, null, 0, words)).toMatchObject({ name: "Ali" });
  });

  test("several bots at a table are numbered in the order of their seats", () => {
    const at = table([person("Ali"), bot(), person("Mina"), bot()]);
    expect(seatFace(at, 1, words).name).toBe("Bot 1");
    expect(seatFace(at, 3, words).name).toBe("Bot 2");
    // One bot alone has no number.
    const one = table([person("Ali"), bot()]);
    expect(seatFace(one, 1, words).name).toBe("Bot");
  });

  test("a player who left with no bot in the seat has the stamp on the star", () => {
    render(
      within(
        <Seat
          side="n"
          face={{
            kind: "person",
            name: "Mina",
            standsInFor: null,
            away: false,
            left: true,
          }}
          cards={5}
          turn={false}
          hakem={false}
          partner
        />,
      ),
    );
    expect(document.querySelector(".seat-mark .left-stamp")!.textContent).toBe(
      "Left",
    );
    expect(document.querySelector(".seat__who")!.textContent).toBe("Mina");
    expect(screen.queryByText("Partner")).toBeNull();
  });
});

describe("a lost connection at a table of hands", () => {
  test("the slip says that the seat becomes free, not that a bot sits in or a match ends", () => {
    render(
      within(
        <NoticeSlip
          notice={{ kind: "away", name: "Pari", seconds: 96 }}
          bots
          timer
          hands
        />,
      ),
    );
    expect(document.querySelector(".slip")!.textContent).toBe(
      "Pari lost the connectionThe game goes on. The seat is kept for 96 more seconds. If Pari’s time runs out, the game plays for Pari. After that, the seat is free again.",
    );
  });

  test("my own layer says that my seat is free again and that I leave with my chips", () => {
    render(
      within(<OfflineLayer seconds={96} playing bots timer={false} hands />),
    );
    expect(
      screen.getByText(
        "After that, your seat is free again, and you leave with your chips.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/a bot takes your seat/)).toBeNull();
    expect(screen.queryByText(/the match ends/)).toBeNull();
  });

  test("with no turn timer, no text says that the game waits for me without end", () => {
    const { rerender } = render(
      within(<OfflineLayer seconds={96} playing bots={false} timer={false} />),
    );
    expect(
      screen.getByText(
        "The game goes on. If your turn takes more than 5 minutes, the game plays for you.",
      ),
    ).toBeTruthy();
    rerender(
      within(<NoticeSlip notice={{ kind: "back" }} bots timer={false} />),
    );
    expect(document.querySelector(".slip")!.textContent).toBe(
      "You are backThe game went on. If a turn of yours took more than 5 minutes, the game played for you.",
    );
    // The frame gives the time of the site to both.
    rerender(
      within(
        <TableTimesProvider
          table={{ game: "hokm", turnSeconds: null }}
          idleTurnSeconds={600}
        >
          <OfflineLayer seconds={96} playing bots={false} timer={false} />
        </TableTimesProvider>,
      ),
    );
    expect(screen.getByText(/more than 10 minutes/)).toBeTruthy();
    expect(screen.queryByText(/waits for you/)).toBeNull();
  });

  test("poker and 21 are tables of hands, and 21 has a time limit also with no timer", () => {
    expect(isHandsTable({ game: "poker" })).toBe(true);
    expect(isHandsTable({ game: "twenty-one" })).toBe(true);
    expect(isHandsTable({ game: "hokm" })).toBe(false);
    expect(turnsAreTimed({ game: "poker", turnSeconds: null })).toBe(false);
    expect(turnsAreTimed({ game: "twenty-one", turnSeconds: null })).toBe(true);
    expect(turnsAreTimed({ game: "hokm", turnSeconds: 20 })).toBe(true);
  });
});

describe("a bot plays in my seat: why", () => {
  const text = () => document.querySelector(".table-brief p")!.textContent;

  test("the line follows what the server says", () => {
    const { rerender } = render(
      within(<SeatBackBrief why="away" onTake={() => {}} />),
    );
    expect(text()).toBe(
      "You were away for more than 2 minutes. The match went on, and the result still counts for you.",
    );
    // The site says how long a seat is kept: whole minutes when the
    // time divides, else seconds.
    const away = (seconds: number) => {
      rerender(
        within(
          <SeatBackBrief
            why="away"
            onTake={() => {}}
            seatGraceSeconds={seconds}
          />,
        ),
      );
      return text()!.split(".")[0];
    };
    expect(away(60)).toBe("You were away for more than 1 minute");
    expect(away(300)).toBe("You were away for more than 5 minutes");
    expect(away(90)).toBe("You were away for more than 90 seconds");
    rerender(within(<SeatBackBrief why="left" onTake={() => {}} />));
    expect(text()).toBe(
      "You left this match. It goes on, and the result still counts for you.",
    );
    rerender(within(<SeatBackBrief onTake={() => {}} />));
    expect(text()).toBe(
      "The match goes on, and the result still counts for you.",
    );
  });
});
