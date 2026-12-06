import { poker, type PokerAction } from "@charbarg/engine";
import { POKER_HAND_END, type TableInfo } from "@charbarg/protocol";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../../src/i18n/I18n.tsx";
import type { Lang } from "../../../src/i18n/format.ts";
import {
  LayoutProvider,
  type LayoutMode,
} from "../../../src/layout/LayoutMode.tsx";
import { sampleMe } from "../../../src/sample/people.ts";
import {
  MOMENT_HAND,
  POKER_MOMENTS,
  samplePokerChat,
} from "../../../src/sample/poker/moments.ts";
import { SAMPLE_SITE } from "../../../src/sample/site.ts";
import {
  PokerTableScreen,
  PokerTableView,
} from "../../../src/screens/table/poker/PokerTableScreen.tsx";
import {
  playersAt,
  type PokerGameMessage,
} from "../../../src/screens/table/poker/pokerTable.ts";
import { TIMEOUT_SLIP_MS } from "../../../src/screens/table/moments/Timeout.tsx";
import { ToastProvider } from "../../../src/ui/Toast.tsx";

type ViewProps = Parameters<typeof PokerTableView>[0];
type ScreenProps = Parameters<typeof PokerTableScreen>[0];

/** What every poker table gets, with nothing that acts. */
function base(lang: Lang) {
  return {
    me: sampleMe(lang),
    chat: samplePokerChat(lang),
    reaction: null,
    voice: null,
    onAction: () => {},
    onSendChat: () => {},
    onReact: () => {},
    onToggleMic: () => {},
    onToggleMute: () => {},
    onSendInvite: () => {},
    onStart: () => {},
    onFillBots: null,
    onSit: null,
    end: null,
    onPlayAgain: () => {},
    onSeeAccounts: () => {},
    onLeave: () => {},
    onSitAt: () => {},
    onBuyIn: () => {},
    onSeatBot: () => {},
    onRemoveBot: () => {},
  } satisfies Partial<ViewProps>;
}

function wrap(lang: Lang, layout: LayoutMode, page: React.ReactNode) {
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <LayoutProvider force={layout}>
        <ToastProvider>
          <MemoryRouter>{page}</MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}

/** One moment of the design as a fixed picture. */
function moment(
  name: string,
  over: Partial<ViewProps> = {},
  lang: Lang = "en",
  layout: LayoutMode = "desktop",
) {
  const made = POKER_MOMENTS[name]!(lang);
  return wrap(
    lang,
    layout,
    <PokerTableView
      {...base(lang)}
      table={made.table}
      frame={made.frame}
      handKey={made.frame ? MOMENT_HAND : null}
      seatMap={null}
      players={made.frame ? playersAt(made.table) : null}
      secondsLeft={made.secondsLeft}
      nextHandIn={made.nextHandIn}
      notice={made.notice ?? null}
      timedOut={made.timedOut}
      {...over}
    />,
  );
}

const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** The table of a moment with a bot in the seat of every other person. */
function withBotsOnly(name: string, lang: Lang = "en"): TableInfo {
  const made = POKER_MOMENTS[name]!(lang).table;
  return {
    ...made,
    seats: made.seats.map((seat, at) =>
      seat.kind === "person" && at !== made.you.seat
        ? { kind: "bot", standsInFor: null, chips: seat.chips }
        : seat,
    ),
  };
}

/** Open the question "Leave the table?" and give its box. */
async function leaveQuestion() {
  await userEvent.click(
    screen.getAllByRole("button", { name: "Leave the table" })[0]!,
  );
  return within(screen.getByRole("dialog", { name: "Leave the table?" }));
}

/** The line that says what happens now. */
const now = () => within(document.querySelector<HTMLElement>(".pk-now")!);
const cards = (selector: string) =>
  [...document.querySelectorAll(`${selector} [role="img"]`)].map((card) =>
    card.getAttribute("aria-label"),
  );

afterEach(() => vi.useRealTimers());

describe("my turn in a betting round", () => {
  test("the line says what the call costs, and the three buttons send the action", async () => {
    const onAction = vi.fn();
    render(moment("play", { onAction }));
    expect(cloth().getByText("Your turn")).toBeTruthy();
    expect(cloth().getByText("40 to call")).toBeTruthy();
    expect(cloth().getByText("6")).toBeTruthy();

    await userEvent.click(button("Fold"));
    await userEvent.click(button("Call 40"));
    await userEvent.click(button("Raise to 80"));
    expect(onAction.mock.calls.map(([action]) => action)).toEqual([
      { type: "fold" },
      { type: "call" },
      { type: "raise", amount: 80 },
    ]);
  });

  test("the quick buttons, the steps and the slider choose the amount inside the limits", async () => {
    const onAction = vi.fn();
    render(moment("play", { onAction }));
    expect(button("Min").getAttribute("aria-pressed")).toBe("true");

    await userEvent.click(button("½ pot"));
    expect(button("Raise to 153")).toBeTruthy();
    expect(button("½ pot").getAttribute("aria-pressed")).toBe("true");
    // One big blind more, and one less.
    await userEvent.click(button("More"));
    expect(button("Raise to 155")).toBeTruthy();
    await userEvent.click(button("Less"));
    await userEvent.click(button("Less"));
    expect(button("Raise to 151")).toBeTruthy();

    // The pot is more than I have: it is all my chips, and says so.
    await userEvent.click(button("Pot"));
    await userEvent.click(button("All-in 214"));
    expect(onAction).toHaveBeenLastCalledWith({ type: "raise", amount: 214 });
    // Nothing goes above the most or below the least.
    await userEvent.click(button("More"));
    expect(button("All-in 214")).toBeTruthy();
    await userEvent.click(button("Min"));
    await userEvent.click(button("Less"));
    expect(button("Raise to 80")).toBeTruthy();

    const slider = screen.getByRole("slider", { name: "Amount" });
    expect(slider.getAttribute("min")).toBe("80");
    expect(slider.getAttribute("max")).toBe("214");
  });

  test("nobody has bet: check or bet", async () => {
    const onAction = vi.fn();
    render(moment("nine", { onAction }));
    expect(cloth().getByText("Nobody has bet")).toBeTruthy();
    await userEvent.click(button("Check"));
    await userEvent.click(button("Pot"));
    await userEvent.click(button("Bet 26"));
    expect(onAction.mock.calls.map(([action]) => action)).toEqual([
      { type: "check" },
      { type: "bet", amount: 26 },
    ]);
    expect(screen.queryByRole("button", { name: /^Call/ })).toBeNull();
  });

  test("a call for all my chips has no raise beside it, and no button is marked as the one to press", async () => {
    const onAction = vi.fn();
    render(moment("allin", { onAction }));
    expect(cloth().getByText("All-in 300")).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("button", { name: "Min" })).toBeNull();
    const call = button("Call 174, all-in");
    expect(document.querySelector(".pk-ctl__row .btn--main")).toBeNull();
    expect(call.className).toBe(button("Fold").className);
    await userEvent.click(call);
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: "call" });
  });

  test("a picture that is held takes no action", async () => {
    const onAction = vi.fn();
    const made = POKER_MOMENTS.play!("en");
    render(
      moment("play", { onAction, frame: { ...made.frame!, live: false } }),
    );
    expect(screen.queryByRole("button", { name: "Fold" })).toBeNull();
    expect(cloth().queryByText("Your turn")).toBeNull();
  });

  test("with no connection nobody can act", () => {
    render(moment("offline"));
    expect(screen.queryByRole("button", { name: "Fold" })).toBeNull();
    // The frame lays a layer over the cloth.
    expect(
      screen.getByRole("heading", { name: "Connection lost" }),
    ).toBeTruthy();
  });
});

describe("the seats around the board", () => {
  test("six seats: chips, the bet of the round, the dealer and the blinds", () => {
    render(moment("play"));
    const seat = (name: string) => within(cloth().getByRole("group", { name }));
    expect(seat("Hamid").getByText("112")).toBeTruthy();
    expect(seat("Hamid").getByText("40")).toBeTruthy();
    expect(seat("Hamid").getByRole("img", { name: "Big blind" })).toBeTruthy();
    expect(
      seat("Dariush").getByRole("img", { name: "Small blind" }),
    ).toBeTruthy();
    expect(seat("Neda").getByText("Folded")).toBeTruthy();
    expect(seat("Neda").getByRole("img", { name: "Dealer" })).toBeTruthy();
    expect(cloth().getByText("Empty")).toBeTruthy();
    // The board has four cards and one place for the river.
    expect(cards(".pk-board")).toEqual([
      "K Hearts",
      "7 Spades",
      "2 Diamonds",
      "9 Clubs",
    ]);
    expect(document.querySelectorAll(".pk-board__gap")).toHaveLength(1);
    expect(cloth().getByText("186")).toBeTruthy();
    // My own cards, and the name of my hand.
    expect(cards(".pk-my-cards")).toEqual(["K Spades", "7 Hearts"]);
    expect(cloth().getByText("Two pair")).toBeTruthy();
  });

  test("nine seats: everyone has a place, and a player with no cards sits out", () => {
    render(moment("nine"));
    for (const name of [
      "Neda",
      "Dariush",
      "Hamid",
      "Sara",
      "Omid",
      "Leila",
      "Kaveh",
    ]) {
      expect(cloth().getByRole("group", { name })).toBeTruthy();
    }
    expect(
      within(cloth().getByRole("group", { name: "Omid" })).getByText(
        "Sitting out",
      ),
    ).toBeTruthy();
    expect(document.querySelectorAll(".pk-row")).toHaveLength(4);
  });

  test("the score line says the variant, the blinds and the hand", () => {
    render(moment("play"));
    const line = within(document.querySelector<HTMLElement>(".score-line")!);
    expect(line.getByText("Hold’em")).toBeTruthy();
    expect(line.getByText("Blinds 1 / 2")).toBeTruthy();
    expect(line.getByText("Hand 14")).toBeTruthy();
  });

  test("the seat of a player who left during the hand keeps their name on their cards", () => {
    const made = POKER_MOMENTS.play!("en");
    const players = playersAt(made.table);
    // Sara left, and Kaveh took her seat in the same hand.
    const seats = made.table.seats.map((seat, index) =>
      index === 5 && seat.kind === "person"
        ? { ...seat, user: { id: "kaveh", name: "Kaveh" }, chips: 100 }
        : seat,
    );
    render(moment("play", { table: { ...made.table, seats }, players }));
    const seat = within(cloth().getByRole("group", { name: "Sara" }));
    expect(seat.getByText("Left").className).toBe("left-stamp");
    expect(seat.getByText("148")).toBeTruthy();
    expect(cloth().queryByText("Kaveh")).toBeNull();
  });

  test("a player who left and whose seat is still empty plays on under their name", () => {
    const made = POKER_MOMENTS.play!("en");
    const players = playersAt(made.table).map((player, seat) =>
      seat === 2 && player ? { ...player, left: true } : player,
    );
    const seats = made.table.seats.map((seat, index) =>
      index === 2 ? ({ kind: "empty" } as const) : seat,
    );
    render(moment("play", { table: { ...made.table, seats }, players }));
    const seat = within(cloth().getByRole("group", { name: "Dariush" }));
    expect(seat.getByText("Left").className).toBe("left-stamp");
    expect(seat.getByText("40")).toBeTruthy();
  });
});

describe("a time that ran out, and a player who is away", () => {
  const slip = () => within(document.querySelector<HTMLElement>(".slip")!);

  test("my own time ran out: the slip says what the game did for me", () => {
    render(moment("late"));
    expect(slip().getByText("You ran out of time")).toBeTruthy();
    expect(slip().getByText("The game checked for you.")).toBeTruthy();
    // My own line still says what happened and whose turn it is.
    expect(cloth().getByText("You checked")).toBeTruthy();
    expect(cloth().getByText("Neda’s turn")).toBeTruthy();
  });

  test("the time of another player ran out: the slip names them", () => {
    render(moment("play", { timedOut: { seat: 5, did: "fold" } }));
    expect(slip().getByText("Sara ran out of time")).toBeTruthy();
    expect(slip().getByText("The game folded for Sara.")).toBeTruthy();
  });

  test("in the draw the slip says that the game kept the cards", () => {
    render(moment("draw", { timedOut: { seat: 0, did: "keep" } }));
    expect(slip().getByText("The game kept all 5 cards for you.")).toBeTruthy();
    render(moment("draw", { timedOut: { seat: 3, did: "keep" } }, "fa"));
    expect(screen.getByText("بازی هر ۵ برگِ حمید را نگه داشت.")).toBeTruthy();
  });

  test("another player is away: the slip counts the seat down and says it becomes free", () => {
    render(moment("lost"));
    expect(slip().getByText("Sara lost the connection")).toBeTruthy();
    expect(
      slip().getByText(
        "The game goes on. The seat is kept for 96 more seconds. If Sara’s time runs out, the game plays for Sara. After that, the seat is free again.",
      ),
    ).toBeTruthy();
    // Nothing of a match: no bot sits in, and no match ends.
    expect(slip().queryByText(/bot|match/)).toBeNull();
    expect(
      within(cloth().getByRole("group", { name: "Sara" })).getByText(
        "Reconnecting",
      ),
    ).toBeTruthy();
  });

  test("with no time from the server the slip says that the seat becomes free", () => {
    render(moment("lost", { notice: { kind: "away", name: "Sara" } }));
    expect(
      slip().getByText(
        "The game goes on. If Sara stays away, the seat becomes free.",
      ),
    ).toBeTruthy();
  });

  test("a time that ran out comes before the news of a player who is away", () => {
    render(moment("lost", { timedOut: { seat: 5, did: "fold" } }));
    expect(document.querySelectorAll(".slip")).toHaveLength(1);
    expect(slip().getByText("Sara ran out of time")).toBeTruthy();
  });
});

describe("the end of a hand", () => {
  test("the showdown names each pot, its winner and the hand, and shows the cards", () => {
    render(moment("show"));
    const lines = [...document.querySelectorAll(".pk-showdown li")].map(
      (line) => line.textContent,
    );
    expect(lines).toEqual([
      "Main pot 522Hamid · Three of a kind",
      "Side pot 64Dariush · Two pair",
    ]);
    const hamid = within(cloth().getByRole("group", { name: "Hamid" }));
    expect(hamid.getByText("+522")).toBeTruthy();
    expect(hamid.getByText("Three of a kind")).toBeTruthy();
    expect(
      within(hamid.getByRole("group", { name: "The cards of Hamid" }))
        .getAllByRole("img")
        .map((card) => card.getAttribute("aria-label")),
    ).toEqual(["9 Hearts", "8 Hearts"]);
    // I lost and did not show my cards.
    expect(cloth().getByText("Two pair · Not shown")).toBeTruthy();
    expect(cloth().getByText("Next hand in 5 seconds")).toBeTruthy();
  });

  test("leaving between hands says what I take with me", async () => {
    const onLeave = vi.fn();
    render(moment("show", { onLeave }));
    await userEvent.click(
      cloth().getByRole("button", { name: "Leave the table" }),
    );
    const question = within(
      screen.getByRole("dialog", { name: "Leave the table?" }),
    );
    expect(question.getByText("You take your chips with you")).toBeTruthy();
    expect(
      question.getByText(
        "You bought in for 200 and leave with 30. That is 170 down.",
      ),
    ).toBeTruthy();
    expect(
      question.getByText(
        "This result stays in the score sheet. When the table closes, it is counted into who owes whom.",
      ),
    ).toBeTruthy();
    // Other people stay at the table: it does not close.
    expect(question.queryByText(/You are the last person here/)).toBeNull();
    expect(question.queryByText(/A hand is in play/)).toBeNull();
    await userEvent.click(
      question.getByRole("button", { name: "Leave the table" }),
    );
    expect(onLeave).toHaveBeenCalledOnce();
  });

  test("leaving in a hand says that the game plays it to the end", async () => {
    render(moment("play"));
    await userEvent.click(
      screen.getByRole("button", { name: "Leave the table" }),
    );
    const question = within(
      screen.getByRole("dialog", { name: "Leave the table?" }),
    );
    expect(
      question.getByText(
        "You bought in for 200 and leave with 214. That is 14 up.",
      ),
    ).toBeTruthy();
    expect(question.getByText(/A hand is in play/)).toBeTruthy();
  });

  test("a table with play chips says that nothing is owed", async () => {
    const made = POKER_MOMENTS.show!("en");
    render(moment("show", { table: { ...made.table, stake: 0 } }));
    await userEvent.click(
      cloth().getByRole("button", { name: "Leave the table" }),
    );
    const question = within(
      screen.getByRole("dialog", { name: "Leave the table?" }),
    );
    expect(question.getByText(/This table has no stake/)).toBeTruthy();
    expect(question.queryByText(/counted into who owes whom/)).toBeNull();
  });

  test("the last person who leaves reads that the table closes and who owes whom is worked out", async () => {
    render(moment("show", { table: withBotsOnly("show") }));
    const question = await leaveQuestion();
    expect(
      question.getByText(
        "This result stays in the score sheet. When the table closes, it is counted into who owes whom.",
      ),
    ).toBeTruthy();
    expect(
      question.getByText(
        "You are the last person here. When you leave, the table closes and who owes whom is worked out.",
      ),
    ).toBeTruthy();
  });

  test("the last person at a table with play chips reads only that nothing is added", async () => {
    render(moment("show", { table: { ...withBotsOnly("show"), stake: 0 } }));
    const question = await leaveQuestion();
    expect(
      question.getByText(
        "This table has no stake. Nothing is added to who owes whom.",
      ),
    ).toBeTruthy();
    expect(question.queryByText(/You are the last person here/)).toBeNull();
    expect(question.queryByText(/counted into who owes whom/)).toBeNull();
  });

  test("the last person who leaves in a hand reads that the hand does not count, with the chips from before it", async () => {
    render(moment("play", { table: withBotsOnly("play") }));
    const question = await leaveQuestion();
    // 230 chips before the hand, 214 in it: the hand does not count.
    expect(
      question.getByText(
        "You bought in for 200 and leave with 230. That is 30 up.",
      ),
    ).toBeTruthy();
    expect(
      question.getByText(
        "A hand is in play. It does not count, because the table closes: you leave with the chips you had before it.",
      ),
    ).toBeTruthy();
    expect(question.queryByText(/plays it to the end for you/)).toBeNull();
    expect(question.getByText(/^You are the last person here/)).toBeTruthy();
  });

  test("in Persian the leave question says when the result is counted", async () => {
    render(moment("play", { table: withBotsOnly("play", "fa") }, "fa"));
    await userEvent.click(
      screen.getAllByRole("button", { name: "ترک میز" })[0]!,
    );
    const question = within(screen.getByRole("dialog"));
    expect(
      question.getByText(
        "این نتیجه در برگهٔ امتیاز می‌ماند. وقتی میز بسته شود، به حساب‌ها اضافه می‌شود.",
      ),
    ).toBeTruthy();
    expect(
      question.getByText(
        "شما آخرین نفر سر این میز هستید. با رفتن شما میز بسته می‌شود و حساب‌ها مشخص می‌شود.",
      ),
    ).toBeTruthy();
    expect(
      question.getByText(
        "یک دست در جریان است. چون میز بسته می‌شود، این دست حساب نمی‌شود: با همان ژتون‌هایی بلند می‌شوید که پیش از این دست داشتید.",
      ),
    ).toBeTruthy();
  });

  test("out of chips: I keep the seat and may buy in again", async () => {
    const onBuyIn = vi.fn();
    render(moment("rebuy", { onBuyIn }));
    expect(cloth().getByText("You are out of chips")).toBeTruthy();
    expect(
      cloth().getByText("You have bought in for €200 at this table."),
    ).toBeTruthy();
    await userEvent.click(button("Buy in again · €100"));
    expect(onBuyIn).toHaveBeenCalledOnce();
    expect(
      cloth().getByRole("button", { name: "Leave the table" }),
    ).toBeTruthy();
  });

  test("when too few players are left, the table waits and the host starts again", async () => {
    const onStart = vi.fn();
    const made = POKER_MOMENTS.show!("en");
    const waiting: TableInfo = {
      ...made.table,
      status: "waiting",
      you: { ...made.table.you, isHost: true, canStart: true },
    };
    render(moment("show", { table: waiting, onStart }));
    expect(cloth().getByText("You can start")).toBeTruthy();
    await userEvent.click(button("Start the next hand"));
    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe("watching and sitting down", () => {
  test("a person who watches sees no hidden card, and may sit down", async () => {
    const onSitAt = vi.fn();
    render(moment("sit", { onSitAt }));
    expect(cloth().getByText("You are watching")).toBeTruthy();
    expect(
      cloth().getByText(
        "Take an empty seat to play. The buy-in is €100. You post the big blind in your first hand.",
      ),
    ).toBeTruthy();
    // Only the board and the cards that were shown lie face up.
    expect(
      cloth().getAllByRole("img", { name: /Hearts|Spades|Clubs|Diamonds/ }),
    ).toHaveLength(9);
    expect(document.querySelector(".pk-my-cards")).toBeNull();

    await userEvent.click(button("Sit down · €100"));
    expect(onSitAt).toHaveBeenLastCalledWith();
    // Each empty seat is a button for that seat.
    const here = screen.getAllByRole("button", { name: "Sit here" });
    expect(here).toHaveLength(2);
    await userEvent.click(here[0]!);
    expect(onSitAt).toHaveBeenLastCalledWith(4);
    expect(cloth().getByRole("link", { name: "Lobby" })).toBeTruthy();
  });

  test("with no free seat it says so, and a guest has no way to the lobby", () => {
    const made = POKER_MOMENTS.sit!("en");
    const full: TableInfo = {
      ...made.table,
      seats: made.table.seats.map((seat) =>
        seat.kind === "empty"
          ? { kind: "bot", standsInFor: null, chips: 100 }
          : seat,
      ),
      you: { ...made.table.you, canSit: false },
    };
    render(
      moment("sit", {
        table: full,
        me: { ...sampleMe("en"), role: "guest" },
      }),
    );
    expect(cloth().getByText("No seat is free right now.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Sit down/ })).toBeNull();
    expect(cloth().queryByRole("link", { name: "Lobby" })).toBeNull();
  });

  test("I sat down during a hand: I get cards in the next one", () => {
    const made = POKER_MOMENTS.sit!("en");
    const seated: TableInfo = {
      ...made.table,
      seats: made.table.seats.map((seat, index) =>
        index === 0
          ? {
              kind: "person",
              user: sampleMe("en"),
              guest: false,
              connected: true,
              keptUntil: null,
              chips: 100,
            }
          : seat,
      ),
      you: { ...made.table.you, seat: 0, canSit: false },
    };
    const inPlay = POKER_MOMENTS.play!("en").frame!;
    render(
      moment("sit", {
        table: seated,
        frame: {
          ...inPlay,
          view: {
            ...inPlay.view,
            viewer: "spectator",
            cards: [],
            hand: null,
            legalActions: [],
            turn: 2,
            seats: inPlay.view.seats.map((seat, index) =>
              index === 0 ? null : seat,
            ),
          },
        },
      }),
    );
    expect(cloth().getByText("You play from the next hand")).toBeTruthy();
    expect(document.querySelector(".pk-my-cards")).toBeNull();
    expect(screen.queryByRole("button", { name: "Fold" })).toBeNull();
  });

  test("away too long: the layer says what I left with, and I may sit down again", async () => {
    const onSitAt = vi.fn();
    render(moment("away", { onSitAt }));
    const layer = within(document.querySelector<HTMLElement>(".result")!);
    expect(
      layer.getByRole("heading", { name: "You were away too long" }),
    ).toBeTruthy();
    expect(layer.getByText("You left with 30 chips")).toBeTruthy();
    expect(
      layer.getByText(
        /You bought in for 200 and left with 30. That is 170 down./,
      ),
    ).toBeTruthy();
    expect(
      layer.getByText(
        "This result stays in the score sheet. When the table closes, it is counted into who owes whom.",
      ),
    ).toBeTruthy();
    expect(layer.queryByText(/You are the last person here/)).toBeNull();
    await userEvent.click(
      layer.getByRole("button", { name: "Sit down · €100" }),
    );
    expect(onSitAt).toHaveBeenCalledOnce();
    expect(layer.getByRole("link", { name: "Back to the lobby" })).toBeTruthy();
  });
});

describe("the host and the bots", () => {
  test("before the first hand the host seats bots one by one, takes them off, and starts", async () => {
    const onSeatBot = vi.fn();
    const onRemoveBot = vi.fn();
    const onStart = vi.fn();
    render(moment("before", { onSeatBot, onRemoveBot, onStart }));
    expect(cloth().getByText("Before the game")).toBeTruthy();
    expect(
      cloth().getByText("No-Limit Hold’em · Blinds 1 / 2 · Buy-in €100"),
    ).toBeTruthy();
    const empty = screen.getAllByRole("button", { name: "Seat a bot here" });
    expect(empty).toHaveLength(3);
    await userEvent.click(empty[0]!);
    expect(onSeatBot).toHaveBeenCalledExactlyOnceWith(3);
    await userEvent.click(button("Remove the bot from this seat"));
    expect(onRemoveBot).toHaveBeenCalledExactlyOnceWith(1);
    await userEvent.click(button("Start the first hand"));
    expect(onStart).toHaveBeenCalledOnce();
  });

  test("a seat holds more chips than a hand can take: the table names the player and nobody can start", async () => {
    const onStart = vi.fn();
    render(moment("stopped", { onStart }));
    expect(now().getByText("The table waits")).toBeTruthy();
    expect(
      cloth().getByText(
        "Dariush has more chips than a hand can take. The next hand can start when Dariush has left the table with the chips.",
      ),
    ).toBeTruthy();
    expect(cloth().queryByText("You can start")).toBeNull();
    await userEvent.click(button("Start the next hand"));
    expect(onStart).not.toHaveBeenCalled();
  });

  test("the seats with too many chips are named together, and my own seat is told what to do", () => {
    const made = POKER_MOMENTS.stopped!("en");
    const stop = (seats: number[]): TableInfo => ({
      ...made.table,
      stopped: { why: "stack_limit", seats },
    });
    const page = render(moment("stopped", { table: stop([1, 2]) }));
    expect(
      cloth().getByText(
        "Bot and Dariush have more chips than a hand can take. The next hand can start when they have left the table with their chips.",
      ),
    ).toBeTruthy();
    page.rerender(moment("stopped", { table: stop([0, 2]) }));
    expect(
      cloth().getByText(
        "You have more chips than a hand can take. Leave the table with your chips, then the next hand can start.",
      ),
    ).toBeTruthy();
    page.unmount();
    render(moment("stopped", {}, "fa"));
    expect(now().getByText("میز منتظر است")).toBeTruthy();
    expect(
      cloth().getByText(
        "ژتون‌های داریوش بیشتر از اندازهٔ یک دست است. دست بعد وقتی شروع می‌شود که داریوش با ژتون‌هایش از میز بلند شود.",
      ),
    ).toBeTruthy();
  });

  test("the start of the next hand failed: the table says that the host can start again", async () => {
    const onStart = vi.fn();
    const page = render(moment("failed", { onStart }));
    expect(now().getByText("The next hand did not start")).toBeTruthy();
    expect(
      cloth().getByText(
        "Something went wrong on the server. You can start it again.",
      ),
    ).toBeTruthy();
    await userEvent.click(button("Start the next hand"));
    expect(onStart).toHaveBeenCalledOnce();

    // A player who is not the host reads who can start.
    const made = POKER_MOMENTS.failed!("en");
    const other: TableInfo = {
      ...made.table,
      you: { ...made.table.you, isHost: false, canStart: false },
    };
    page.rerender(moment("failed", { table: other }));
    expect(
      cloth().getByText(
        "Something went wrong on the server. The host can start it again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();

    // With too few players the seats show why the table waits.
    const few: TableInfo = {
      ...made.table,
      seats: made.table.seats.map((seat, at) =>
        at === 0 ? seat : { kind: "empty" as const },
      ),
    };
    page.rerender(moment("failed", { table: few }));
    expect(now().getByText("Waiting for players")).toBeTruthy();
    expect(cloth().queryByText(/went wrong/)).toBeNull();
  });

  test("a person who watches reads why the table waits", () => {
    const made = POKER_MOMENTS.stopped!("en");
    const watcher: TableInfo = {
      ...made.table,
      you: { ...made.table.you, seat: null, isHost: false, canSit: true },
    };
    render(moment("stopped", { table: watcher }));
    expect(now().getByText("You are watching")).toBeTruthy();
    expect(cloth().getByText(/^Dariush has more chips/)).toBeTruthy();
  });

  test("a player who is not the host cannot seat or remove a bot", () => {
    const made = POKER_MOMENTS.before!("en");
    const guest: TableInfo = {
      ...made.table,
      you: { ...made.table.you, isHost: false, canStart: false },
    };
    render(moment("before", { table: guest }));
    expect(
      screen.queryByRole("button", { name: "Seat a bot here" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Remove the bot from this seat" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
    expect(cloth().getByText("Waiting for the host")).toBeTruthy();
  });
});

describe("Omaha and Five-Card Draw", () => {
  test("Omaha: four cards, the pot limit, and the rule of two cards", async () => {
    const onAction = vi.fn();
    render(moment("omaha", { onAction }));
    expect(cards(".pk-my-cards")).toHaveLength(4);
    expect(
      cloth().getByText("20 to call · Pot limit: 146 at most"),
    ).toBeTruthy();
    expect(
      cloth().getByText("A hand uses exactly 2 of your 4 cards."),
    ).toBeTruthy();
    expect(cloth().getByText("Straight")).toBeTruthy();
    // The most is the pot, so the last quick button says "Max".
    expect(screen.queryByRole("button", { name: "All-in" })).toBeNull();
    await userEvent.click(button("Max"));
    await userEvent.click(button("Raise to 146"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "raise",
      amount: 146,
    });
  });

  test("the draw: I mark the cards to change, or keep all five", async () => {
    const onAction = vi.fn();
    render(moment("draw", { onAction }));
    expect(cloth().getByText("Change cards")).toBeTruthy();
    expect(document.querySelector(".pk-board")).toBeNull();
    expect(cloth().getByText("Changed 3")).toBeTruthy();
    expect(cloth().getByText("Kept all 5")).toBeTruthy();
    const mine = within(cloth().getByRole("group", { name: "Your cards" }));
    expect(mine.getAllByRole("button")).toHaveLength(5);
    // With nothing marked the page does not say that keeping all is
    // the thing to do: the button is not gold.
    expect(button("Keep all 5").classList.contains("btn--main")).toBe(false);

    await userEvent.click(mine.getByRole("button", { name: "K Hearts" }));
    expect(button("Change 1 card")).toBeTruthy();
    await userEvent.click(mine.getByRole("button", { name: "7 Clubs" }));
    await userEvent.click(mine.getByRole("button", { name: "3 Diamonds" }));
    expect(
      mine
        .getByRole("button", { name: "7 Clubs" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    // A second tap takes the mark off again.
    await userEvent.click(mine.getByRole("button", { name: "7 Clubs" }));
    await userEvent.click(button("Change 2 cards"));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "draw",
      discard: ["KH", "3D"],
    });
    await userEvent.click(button("Keep all 5"));
    expect(onAction).toHaveBeenLastCalledWith({ type: "draw", discard: [] });
  });
});

describe("the score sheet", () => {
  test("each player with what they bought in for, their chips, and up or down", () => {
    render(moment("play"));
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(
      sheet.getByText("No-Limit Hold’em · Blinds 1 / 2 · Buy-in €100"),
    ).toBeTruthy();
    const rows = sheet.getAllByRole("row").map((row) => row.textContent);
    expect(rows.slice(0, 8)).toEqual([
      "PlayerBought inChipsUp or down",
      "Ali€200230+€30",
      "Neda€10098−€2",
      "Dariush€100356+€256",
      "Hamid€200168−€32",
      "Sara€100204+€104",
      "Omid (left)€2000−€200",
      "Leila (left)€20044−€156",
    ]);
    expect(
      sheet.getByText(
        "Chips are shown as they were at the start of this hand.",
      ),
    ).toBeTruthy();
    expect(rows.slice(8)).toEqual([
      "HandWon byPotWith",
      "13Dariush44Flush",
      "12Ali18no showdown",
      "11Sara96Two pair",
      "10Hamid31Pair",
    ]);
  });

  test("after a hand the chips are those of now, and the hand is on the list", () => {
    render(moment("show"));
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(
      sheet.getByText("Chips are shown as they are after this hand."),
    ).toBeTruthy();
    expect(sheet.getByText("Hamid, Dariush")).toBeTruthy();
  });

  test("with play chips the sheet counts chips, not money", () => {
    const made = POKER_MOMENTS.play!("en");
    render(
      moment("play", { table: { ...made.table, stake: 0, chipValue: 0 } }),
    );
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(
      sheet.getByText("No-Limit Hold’em · Blinds 1 / 2 · Play chips"),
    ).toBeTruthy();
    expect(sheet.getAllByRole("row")[1]!.textContent).toBe("Ali200230+30");
  });

  test("on the phone the sheet is in the panel behind the handle", () => {
    render(moment("play", {}, "en", "phone"));
    expect(document.querySelector(".table-panel .pk-sheet")).toBeTruthy();
  });
});

describe("in Persian", () => {
  test("the words and the digits are Persian, and the marks stay Latin", () => {
    render(moment("play", {}, "fa"));
    expect(cloth().getByText("نوبت شماست")).toBeTruthy();
    expect(cloth().getByText("۴۰ برای کال")).toBeTruthy();
    expect(button("کال ۴۰")).toBeTruthy();
    expect(button("ریز تا ۸۰")).toBeTruthy();
    expect(cloth().getByText("دو جفت")).toBeTruthy();
    expect(cloth().getByRole("img", { name: "بیگ بلایند" }).textContent).toBe(
      "BB",
    );
    const line = within(document.querySelector<HTMLElement>(".score-line")!);
    expect(line.getByText("دست ۱۴")).toBeTruthy();
    // My own row turns with the page. The other seats do not, but the
    // words of a tag in front of a seat do.
    expect(document.querySelector(".pk-me")!.getAttribute("dir")).toBe("rtl");
    expect(document.querySelector(".pk-seat")!.hasAttribute("dir")).toBe(false);
  });

  test("the tag of a seat that changed cards reads right to left", () => {
    render(moment("draw", {}, "fa"));
    const tag = cloth().getByText("عوض: ۳");
    expect(tag.getAttribute("dir")).toBe("rtl");
  });
});

/** A hand of the engine between seat 0 (me) and seat 1, as the server sends it. */
function liveHand(stacks: number[], gameId = "g1") {
  let { state, events } = poker.create({
    seatCount: 2,
    seed: "screen test",
    options: {
      variant: "holdem",
      smallBlind: 1,
      bigBlind: 2,
      seats: stacks.map((stack) => ({ stack })),
      button: 0,
    },
  });
  let seq = 0;
  return {
    message: (now = 0): PokerGameMessage => ({
      type: "game",
      gameId,
      seq,
      seatMap: [0, 1],
      players: [],
      timedOut: [],
      view: poker.view(state, 0),
      events,
      turn: poker.seatsToAct(state).map((seat) => ({ seat, deadline: null })),
      now,
    }),
    play(action: PokerAction) {
      ({ state, events } = poker.apply(state, state.turn!, action));
      seq += 1;
    },
  };
}

/** A table of two for the live hand: I sit at seat 0. */
function tableOfTwo(): TableInfo {
  const made = POKER_MOMENTS.play!("en").table;
  const [mine, , other] = made.seats;
  return { ...made, seats: [mine!, other!], sheet: { players: [], hands: [] } };
}

function live(over: Partial<ScreenProps>) {
  return wrap(
    "en",
    "desktop",
    <PokerTableScreen
      {...base("en")}
      table={tableOfTwo()}
      game={null}
      connected
      {...over}
    />,
  );
}

describe("the table driven by the messages of the server", () => {
  test("after an all-in the board comes street by street, then the result and the next hand", () => {
    vi.useFakeTimers();
    // I have more chips than the other player, so I am never out of chips.
    const hand = liveHand([50, 30]);
    // With two seats the button acts first: that is me.
    const page = render(live({ game: hand.message() }));
    expect(cloth().getByText("Your turn")).toBeTruthy();
    hand.play({ type: "raise", amount: 50 });
    page.rerender(live({ game: hand.message() }));
    expect(cloth().getByText("You raised to 50")).toBeTruthy();

    hand.play({ type: "call" });
    // The table says when the next hand starts: 7 seconds from now.
    const now = Date.now();
    const ended = { ...tableOfTwo(), nextHandAt: now + 7000 };
    page.rerender(live({ game: hand.message(now), table: ended }));
    const board = () => document.querySelectorAll(".pk-board [role='img']");
    for (const count of [1, 2, 3, 4, 5]) {
      expect(board()).toHaveLength(count);
      expect(document.querySelector(".pk-showdown")).toBeNull();
      act(() => void vi.advanceTimersByTime(POKER_HAND_END.boardCardMs));
    }
    expect(document.querySelector(".pk-showdown")).toBeTruthy();
    // Five cards took four seconds: three are left.
    expect(cloth().getByText("Next hand in 3 seconds")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(2000));
    expect(cloth().getByText("Next hand in 1 second")).toBeTruthy();

    // The next hand is another game: its first picture shows at once.
    const next = liveHand([40, 60], "g2");
    page.rerender(live({ game: next.message() }));
    expect(document.querySelector(".pk-showdown")).toBeNull();
    expect(board()).toHaveLength(0);
  });

  test("the table says that I was away too long: the layer shows, but not when I left myself", () => {
    const hand = liveHand([50, 50]);
    const seated = tableOfTwo();
    const gone = (why: "away" | "left", gameId: string | null): TableInfo => ({
      ...seated,
      seats: [{ kind: "empty" }, seated.seats[1]!],
      you: {
        ...seated.you,
        seat: null,
        canSit: true,
        left: { at: 0, why, gameId },
      },
    });
    const layer = () =>
      screen.queryByRole("heading", { name: "You were away too long" });
    const page = render(live({ game: hand.message(), table: seated }));
    expect(layer()).toBeNull();
    // My seat is given up in a hand of mine: the layer says both.
    page.rerender(live({ game: hand.message(), table: gone("away", "g1") }));
    expect(layer()).toBeTruthy();
    expect(
      screen.getByText(/The hand in play was finished for you/),
    ).toBeTruthy();
    // Between two hands there was no hand to finish.
    page.rerender(live({ game: hand.message(), table: gone("away", null) }));
    expect(layer()).toBeTruthy();
    expect(
      screen.queryByText(/The hand in play was finished for you/),
    ).toBeNull();
    // I sit down again: the layer is gone.
    page.rerender(live({ game: hand.message(), table: seated }));
    expect(layer()).toBeNull();
    // I left by my own choice: no layer, I watch.
    page.rerender(live({ game: hand.message(), table: gone("left", "g1") }));
    expect(layer()).toBeNull();
    expect(cloth().getByText("You are watching")).toBeTruthy();
  });

  test("a page that opens after I was away too long shows the layer at once", () => {
    const made = POKER_MOMENTS.away!("en");
    render(live({ game: null, table: made.table }));
    expect(
      screen.getByRole("heading", { name: "You were away too long" }),
    ).toBeTruthy();
  });

  test("the layer names the time that the site keeps a seat", () => {
    const page = render(moment("away"));
    expect(
      screen.getByText(
        "Your connection was lost for more than 2 minutes. Your seat is free again.",
      ),
    ).toBeTruthy();
    page.rerender(moment("away", { seatGraceSeconds: 90 }));
    expect(
      screen.getByText(
        "Your connection was lost for more than 90 seconds. Your seat is free again.",
      ),
    ).toBeTruthy();
    page.unmount();
    render(moment("away", { seatGraceSeconds: 300 }, "fa"));
    expect(
      screen.getByText(
        "ارتباط شما بیشتر از ۵ دقیقه قطع بود. صندلی شما دوباره خالی است.",
      ),
    ).toBeTruthy();
  });

  test("between two hands, with no hand in sight, the table says that the next one comes", () => {
    render(live({ game: null }));
    expect(
      cloth().getAllByText("The next hand starts soon").length,
    ).toBeGreaterThan(0);
  });

  test("a step that the server took for a player whose time ran out shows a slip for a while", () => {
    vi.useFakeTimers();
    const hand = liveHand([50, 50]);
    const page = render(live({ game: hand.message() }));
    hand.play({ type: "call" });
    page.rerender(live({ game: hand.message() }));
    expect(document.querySelector(".slip")).toBeNull();
    // The other player does not act: the server checks for them.
    hand.play({ type: "check" });
    page.rerender(live({ game: { ...hand.message(), timedOut: [1] } }));
    const slip = within(document.querySelector<HTMLElement>(".slip")!);
    expect(slip.getByText("Dariush ran out of time")).toBeTruthy();
    expect(slip.getByText("The game checked for Dariush.")).toBeTruthy();
    // A step that comes after it does not take the slip away.
    hand.play({ type: "check" });
    page.rerender(live({ game: hand.message() }));
    expect(document.querySelector(".slip")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(TIMEOUT_SLIP_MS));
    expect(document.querySelector(".slip")).toBeNull();
  });

  test("a player who is away: the slip counts down to the time the server gave", () => {
    vi.useFakeTimers();
    const hand = liveHand([50, 50]);
    const seated = tableOfTwo();
    const [mine, other] = seated.seats;
    const now = Date.now();
    const away: TableInfo = {
      ...seated,
      seats: [
        mine!,
        other!.kind === "person"
          ? { ...other, connected: false, keptUntil: now + 90_000 }
          : other!,
      ],
    };
    // The clock of the server is 5 seconds ahead of this computer.
    const page = render(live({ game: hand.message(now + 5000), table: away }));
    const text = () => document.querySelector(".slip")?.textContent ?? "";
    expect(text()).toContain("Dariush lost the connection");
    expect(text()).toContain("The seat is kept for 85 more seconds.");
    expect(text()).toContain("After that, the seat is free again.");
    act(() => void vi.advanceTimersByTime(10_000));
    expect(text()).toContain("The seat is kept for 75 more seconds.");
    // They come back: the slip goes away.
    page.rerender(live({ game: hand.message(now + 5000), table: seated }));
    expect(document.querySelector(".slip")).toBeNull();
  });

  test("before the first hand a player who is away is no news", () => {
    const seated = tableOfTwo();
    const [mine, other] = seated.seats;
    render(
      live({
        table: {
          ...seated,
          status: "waiting",
          seats: [
            mine!,
            other!.kind === "person" ? { ...other, connected: false } : other!,
          ],
        },
      }),
    );
    expect(document.querySelector(".slip")).toBeNull();
  });

  test("two bots in a hand have numbers, and a bot that is gone keeps its cards", () => {
    const hand = liveHand([50, 50, 50].slice(0, 2));
    const seated = tableOfTwo();
    const bot = { kind: "bot", standsInFor: null, chips: 50 } as const;
    const table: TableInfo = {
      ...seated,
      seats: [seated.seats[0]!, bot, bot],
    };
    const game = {
      ...hand.message(),
      players: [
        { user: sampleMe("en"), left: false },
        { user: null, left: false },
      ],
    };
    const page = render(live({ game, table }));
    expect(cloth().getByRole("group", { name: "Bot 1" })).toBeTruthy();
    expect(cloth().getByRole("group", { name: "Bot 2" })).toBeTruthy();
    // The host takes the first bot off in the hand. Its cards play on.
    page.rerender(
      live({
        game,
        table: { ...table, seats: [table.seats[0]!, { kind: "empty" }, bot] },
      }),
    );
    // The bot that is left at the table is the only one: it has no number.
    const bots = cloth().getAllByRole("group", { name: "Bot" });
    expect(bots).toHaveLength(2);
    expect(
      bots.map((one) => one.querySelector(".left-stamp") !== null),
    ).toEqual([true, false]);
  });
});
