import { hokm, type HokmEvent, type HokmState } from "@charbarg/engine";
import {
  DEFAULT_PREFERENCES,
  dealMs,
  HAKEM_SEARCH,
  TRUMP_SCENE,
  trumpSceneMs,
} from "@charbarg/protocol";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import {
  LayoutProvider,
  type LayoutMode,
} from "../../src/layout/LayoutMode.tsx";
import {
  sampleChat,
  sampleFirstHand,
  sampleHokmState,
  sampleMessage,
  sampleReaction,
} from "../../src/sample/hokm.ts";
import { sampleHand13Only } from "../../src/sample/hand/game.ts";
import { sampleTables } from "../../src/sample/lobby.ts";
import { sampleMe, samplePeople } from "../../src/sample/people.ts";
import { SAMPLE_SITE } from "../../src/sample/site.ts";
import {
  sampleMatchDebts,
  sampleTableWaiting,
  withBots,
} from "../../src/sample/table.tsx";
import { HokmTableScreen } from "../../src/screens/table/HokmTableScreen.tsx";
import {
  TRICK_HOLD_MS,
  type HokmGameMessage,
} from "../../src/screens/table/hokmTable.ts";
import { TIMEOUT_SLIP_MS } from "../../src/screens/table/moments/Timeout.tsx";
import { AUTO_PLAY_NOTE_MS, AUTO_PLAY_WAIT_MS } from "../../src/ui/autoPlay.ts";
import { ToastProvider } from "../../src/ui/Toast.tsx";
import { TRICK_TAKE } from "../../src/screens/table/motion.ts";
import { sounds } from "../../src/sound/sounds.ts";

type Props = Parameters<typeof HokmTableScreen>[0];

const startMessage = (now = 0): HokmGameMessage =>
  sampleMessage(
    { id: "g", state: sampleHokmState(), seq: 0, events: [], now },
    20,
  );

function table(
  over: Partial<Props> = {},
  layout: LayoutMode = "desktop",
  lang: Lang = "en",
) {
  const props: Props = {
    me: sampleMe(lang),
    table: sampleTables(lang)[0]!,
    game: startMessage(),
    chat: sampleChat(lang),
    reaction: null,
    voice: { micOn: true, talking: [2], muted: [] },
    onAction: () => {},
    onSendChat: () => {},
    onReact: () => {},
    onToggleMic: () => {},
    onToggleMute: () => {},
    onSendInvite: () => {},
    onStart: () => {},
    onFillBots: () => {},
    onSit: null,
    end: null,
    onPlayAgain: () => {},
    onSeeAccounts: () => {},
    connected: true,
    keptUntil: null,
    onLeave: () => {},
    ...over,
  };
  return (
    <I18nProvider currency={SAMPLE_SITE.currency} lang={lang}>
      <LayoutProvider force={layout}>
        <ToastProvider>
          <MemoryRouter>
            <HokmTableScreen {...props} />
          </MemoryRouter>
        </ToastProvider>
      </LayoutProvider>
    </I18nProvider>
  );
}

const START_PREFERENCES = DEFAULT_PREFERENCES;
const card = (name: string) => screen.getByRole("button", { name });
const cloth = () => within(document.querySelector<HTMLElement>(".cloth")!);

afterEach(() => vi.useRealTimers());

describe("my hand follows the legal actions", () => {
  test("only the cards of a legal action can be played, and the action goes out", async () => {
    const onAction = vi.fn();
    render(table({ onAction }));
    expect(card("A Clubs").classList.contains("is-ok")).toBe(true);
    expect(card("7 Clubs").classList.contains("is-ok")).toBe(true);
    expect(card("K Spades").classList.contains("is-no")).toBe(true);

    await userEvent.click(card("K Spades"));
    expect(onAction).not.toHaveBeenCalled();
    // The first tap lifts the card, and the line says what comes next.
    await userEvent.click(card("7 Clubs"));
    expect(onAction).not.toHaveBeenCalled();
    expect(card("7 Clubs").classList.contains("is-picked")).toBe(true);
    expect(cloth().getByText("Tap the card again to play it")).toBeTruthy();
    // The second tap plays it.
    await userEvent.click(card("7 Clubs"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "7C",
    });
  });

  test("the only card I can play stands lifted by itself, the line stays, and one tap plays it", async () => {
    const onAction = vi.fn();
    const game = sampleMessage(
      { id: "g", state: sampleHand13Only(), seq: 0, events: [], now: 0 },
      20,
    );
    render(table({ game, onAction }));
    expect(document.querySelectorAll(".hand .is-ok")).toHaveLength(1);
    expect(card("7 Clubs").classList.contains("is-picked")).toBe(true);
    // No advice, and no new words: there is nothing to choose.
    expect(cloth().getByText("You must follow Clubs")).toBeTruthy();
    expect(cloth().queryByText("Tap the card again to play it")).toBeNull();
    await userEvent.click(card("7 Clubs"));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "7C",
    });
  });

  test("with Auto-play on the page plays the only card after a short wait, and a line says so for a moment", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();
    const me = sampleMe("en");
    const mine = { ...me, preferences: { ...me.preferences, autoPlay: true } };
    const state = sampleHand13Only();
    const at = (now: HokmState, seq: number, events: HokmEvent[] = []) =>
      sampleMessage({ id: "g", state: now, seq, events, now: 0 }, 20);
    const page = render(table({ me: mine, game: at(state, 0), onAction }));
    act(() => vi.advanceTimersByTime(AUTO_PLAY_WAIT_MS.least - 1));
    expect(onAction).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(AUTO_PLAY_WAIT_MS.most));
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "playCard",
      card: "7C",
    });
    // The server took the play.
    const step = hokm.apply(state, 0, { type: "playCard", card: "7C" });
    page.rerender(
      table({ me: mine, game: at(step.state, 1, step.events), onAction }),
    );
    const note = "Auto-play: your only card";
    expect(cloth().getByText(note)).toBeTruthy();
    act(() => vi.advanceTimersByTime(AUTO_PLAY_NOTE_MS + 100));
    expect(cloth().queryByText(note)).toBeNull();
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  test("when it is not my turn no card is marked", () => {
    const state = { ...sampleHokmState(), turn: 1 };
    const game = sampleMessage(
      { id: "g", state, seq: 0, events: [], now: 0 },
      20,
    );
    render(table({ game }));
    expect(document.querySelector(".hand .is-ok, .hand .is-no")).toBeNull();
    expect(cloth().getByText("Babak’s turn")).toBeTruthy();
  });

  test("a person who watches has no hand, no chat box and no reactions", () => {
    const state = sampleHokmState();
    const game: HokmGameMessage = {
      ...startMessage(),
      view: hokm.view(state, "spectator"),
    };
    const base = sampleTables("en")[0]!;
    const watched = { ...base, you: { ...base.you, seat: null } };
    render(table({ game, table: watched }));
    expect(document.querySelector(".hand")).toBeNull();
    // In the place of the hand: that they watch, and what players can do.
    expect(cloth().getByText("You are watching")).toBeTruthy();
    expect(
      cloth().getByText(
        "All seats are taken. You hear the table. Only players can talk, react and write.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sit down" })).toBeNull();
    // Nobody is their partner, and no team is theirs: the score line
    // names the players, and the sheet says "Team 1" and "Team 2".
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(screen.queryByText("We")).toBeNull();
    expect(
      screen.getByRole("img", { name: "Ali & Shirin: 3 of 7 tricks" }),
    ).toBeTruthy();
    expect(screen.getAllByText("Babak & Mina").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Team 2").length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "Leave the table" }),
    ).toBeNull();
    expect(screen.queryByPlaceholderText("Write a message")).toBeNull();
    expect(screen.getByText("Only players can write here.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nice one" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Microphone/ })).toBeNull();
  });
});

describe("a seat that is taken back in a game", () => {
  test("the cards show at once, before the game moves a step", () => {
    const state = sampleHokmState();
    const mine = startMessage();
    const base = sampleTables("en")[0]!;
    // I watch: I left before, and I am back at the address of the table.
    const watched = { ...base, you: { ...base.you, seat: null } };
    const { rerender } = render(
      table({
        table: watched,
        game: { ...mine, view: hokm.view(state, "spectator") },
      }),
    );
    expect(cloth().getByText("You are watching")).toBeTruthy();
    expect(document.querySelector(".hand")).toBeNull();

    // I sit down again. The server sends the same step for my seat.
    rerender(table({ table: base, game: { ...mine } }));
    expect(cloth().queryByText("You are watching")).toBeNull();
    expect(document.querySelectorAll(".hand button").length).toBeGreaterThan(0);
    expect(cloth().getByText("You")).toBeTruthy();
    expect(screen.getAllByText("We").length).toBeGreaterThan(0);
  });
});

describe("a bot plays in my seat", () => {
  const base = sampleTables("en")[0]!;
  const me = sampleMe("en");
  // I was away too long: a bot holds my seat, and I watch.
  const held = {
    ...base,
    botsAllowed: true,
    seats: base.seats.map((seat, at) =>
      at === 0
        ? ({
            kind: "bot",
            standsInFor: { id: me.id, name: me.name },
            chips: null,
          } as const)
        : seat,
    ),
    you: { ...base.you, seat: null, canSit: true },
  };
  const watched: HokmGameMessage = {
    ...startMessage(),
    view: hokm.view(sampleHokmState(), "spectator"),
  };

  test("the table is drawn from my seat, and the brief offers the seat back", async () => {
    const onSit = vi.fn();
    render(table({ table: held, game: watched, onSit }));
    // My seat is at the bottom, with the bot in it.
    const mine = document.querySelector(".my-seat")!;
    expect(mine.textContent).toContain("Bot");
    expect(mine.textContent).toContain("for you");
    // The teams are still mine: "We", and my partner across.
    expect(cloth().getByText("Partner")).toBeTruthy();
    expect(screen.getAllByText("We").length).toBeGreaterThan(0);
    expect(screen.queryByText("Team 1")).toBeNull();
    expect(cloth().getByText("A bot plays in your seat")).toBeTruthy();
    expect(cloth().queryByText("You are watching")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Take my seat back" }),
    );
    expect(onSit).toHaveBeenCalledTimes(1);
  });

  test("I take the seat back when the time of the turn is up: the game plays in the same step, and the slip speaks to me", () => {
    // A turn has one clock, and a seat taken back does not renew it. If
    // the time is up, the step that seats me also plays for me.
    const { rerender } = render(table({ table: held, game: watched }));
    // The news "Ali left the table" is for the others, not for me.
    expect(document.querySelector(".slip")).toBeNull();
    rerender(
      table({
        table: base,
        game: {
          ...startMessage(),
          seq: 1,
          events: [{ type: "cardPlayed", seat: 0, card: "7C" }],
          timedOut: [0],
        },
      }),
    );
    // I am seated: my own seat, my own cards, no brief.
    const mine = document.querySelector(".my-seat")!;
    expect(mine.textContent).not.toContain("for you");
    expect(cloth().queryByText("A bot plays in your seat")).toBeNull();
    // The slip is about me, not about the bot that sat there.
    expect(document.querySelector(".slip")!.textContent).toBe(
      "You ran out of timeThe game played 7 for you.",
    );
  });

  test("while I sit at another table, the brief leads there in place of the seat", () => {
    render(
      table({
        table: { ...held, you: { ...held.you, canSit: false } },
        game: watched,
        onSit: null,
        otherTable: { id: "t7", name: "Late Spades" },
      }),
    );
    expect(
      cloth().getByText(
        "You sit at Late Spades now. To take this seat back, leave that table first. The result here still counts for you.",
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Take my seat back" }),
    ).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Go to Late Spades" })
        .getAttribute("href"),
    ).toBe("/tables/t7");
  });
});

describe("before the game", () => {
  const waiting = sampleTableWaiting("en");
  const button = (name: string) => screen.getByRole("button", { name });

  test("says who is missing and the terms, and the start button is dimmed", async () => {
    const onStart = vi.fn();
    render(table({ table: waiting, game: null, onStart }));
    expect(cloth().getByText("Waiting for 2 more players")).toBeTruthy();
    expect(
      cloth().getByText("Match to 7 points · Stake €20 a player"),
    ).toBeTruthy();
    // "No timer" is not for ever: the terms say how long a turn may take.
    expect(
      cloth().getByText("Bots allowed · No timer · 5 minutes a turn at most"),
    ).toBeTruthy();
    expect(cloth().getByText("You · Host")).toBeTruthy();
    expect(cloth().getByText("2 seats are free")).toBeTruthy();
    expect(cloth().getByText("Hokm needs 4 players.")).toBeTruthy();
    expect(cloth().getAllByText("Empty seat")).toHaveLength(2);

    expect(button("Start the game").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button("Start the game"));
    expect(onStart).not.toHaveBeenCalled();
    // The score sheet of the panel and of the side column.
    expect(screen.getAllByText("No hand has been played yet.")).toHaveLength(2);
  });

  test("a table with less shuffle says so in its terms, before the game and on the score sheet", () => {
    const light = { ...waiting, options: { shuffle: "light" } };
    const page = render(table({ table: light, game: null }));
    expect(cloth().getByText("Light shuffle")).toBeTruthy();
    // The score sheet of the panel and of the side column.
    expect(
      screen.getAllByText("Match to 7 points · Stake €20 · Light shuffle"),
    ).toHaveLength(2);
    // In a game the sheet still says it.
    const playing = { ...sampleTables("en")[0]!, options: light.options };
    page.rerender(table({ table: playing }));
    expect(
      screen.getAllByText("Match to 7 points · Stake €20 · Light shuffle"),
    ).toHaveLength(2);
    // The full shuffle is not named anywhere.
    page.rerender(table({ table: waiting, game: null }));
    expect(screen.queryByText(/shuffle/i)).toBeNull();
    expect(screen.getAllByText("Match to 7 points · Stake €20")).toHaveLength(
      2,
    );
  });

  test("an empty seat and the invite button open the invite to my table", async () => {
    const onSendInvite = vi.fn();
    render(table({ table: waiting, game: null, onSendInvite }));
    const [seat] = screen.getAllByRole("button", {
      name: "Empty seat. Invite someone",
    });
    await userEvent.click(seat!);
    const sheet = within(
      screen.getByRole("dialog", { name: "Invite a friend" }),
    );
    await userEvent.type(sheet.getByLabelText("Email address"), "a@b.co");
    await userEvent.click(sheet.getByRole("button", { name: "Send invite" }));
    expect(onSendInvite).toHaveBeenCalledExactlyOnceWith({
      to: "table",
      tableId: waiting.id,
      email: "a@b.co",
    });
    expect(button("Invite someone")).toBeTruthy();
  });

  test("a member with no invites to the site left reads that in the invite sheet, and invites to the table only", async () => {
    const invites = {
      invites: [],
      total: 0,
      counts: { site: 0, guest: 0 },
      allowance: { limit: 2, own: null, used: 2, left: 0, renewedAt: null },
      limit: 2,
      used: 2,
    };
    render(table({ table: waiting, game: null, invites }));
    await userEvent.click(button("Invite someone"));
    const sheet = within(
      screen.getByRole("dialog", { name: "Invite a friend" }),
    );
    expect(sheet.getByRole("note").textContent).toBe(
      "You have no invites to the site left.You can still invite a guest to a table.",
    );
    expect(
      within(sheet.getByRole("group", { name: "Invite to" }))
        .getAllByRole("button")
        .map((choice) => choice.textContent),
    ).toEqual(["My Hokm table"]);
    // The sheet of a table has no line with the list of my invites.
    expect(sheet.queryByRole("button", { name: "Your invites" })).toBeNull();
  });

  test("bots fill the seats, and then the game can start", async () => {
    const onFillBots = vi.fn();
    const onStart = vi.fn();
    const { rerender } = render(
      table({ table: waiting, game: null, onFillBots, onStart }),
    );
    await userEvent.click(button("Fill the seats with bots"));
    expect(onFillBots).toHaveBeenCalledTimes(1);

    rerender(table({ table: withBots(waiting), game: null, onStart }));
    expect(cloth().getByText("Everyone is here")).toBeTruthy();
    expect(cloth().getByText("You can start")).toBeTruthy();
    // Two bots at one table are told apart by a number.
    expect(cloth().getByText("Bot 1")).toBeTruthy();
    expect(cloth().getByText("Bot 2")).toBeTruthy();
    expect(document.querySelectorAll(".monogram--bot")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Invite someone" })).toBeNull();
    // A bot has no voice.
    expect(screen.getAllByRole("button", { name: /^Mute/ })).toHaveLength(2);
    await userEvent.click(button("Start the game"));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  test("a player who is not the host waits for the host, who is named", () => {
    // Shirin, across from me, is the host.
    const hosted = {
      ...waiting,
      host: samplePeople("en").shirin,
      you: { ...waiting.you, isHost: false },
    };
    const { rerender } = render(table({ table: hosted, game: null }));
    expect(screen.queryByRole("button", { name: "Start the game" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Fill the seats with bots" }),
    ).toBeNull();
    expect(button("Invite someone")).toBeTruthy();
    expect(cloth().getByText("You")).toBeTruthy();
    expect(cloth().getByText("Partner")).toBeTruthy();
    expect(cloth().getByText("· Host")).toBeTruthy();
    expect(cloth().getByText("2 seats are free")).toBeTruthy();
    expect(
      cloth().getByText(
        "Shirin is the host and starts the game. Bots can take the empty seats.",
      ),
    ).toBeTruthy();

    // All seats are taken: the line says whom the table waits for.
    const full = withBots(hosted);
    rerender(table({ table: full, game: null }));
    expect(cloth().getByText("Waiting for Shirin to start")).toBeTruthy();
    expect(
      cloth().getByText("Shirin is the host and starts the game."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Invite someone" })).toBeNull();
  });

  test("a bot across from me is my partner", () => {
    const withBotPartner = {
      ...waiting,
      seats: waiting.seats.map((seat, at) =>
        at === 2
          ? ({ kind: "bot", standsInFor: null, chips: null } as const)
          : seat,
      ),
    };
    render(table({ table: withBotPartner, game: null }));
    expect(cloth().getByText("Bot")).toBeTruthy();
    expect(cloth().getByText("Partner")).toBeTruthy();
  });

  test("a person who was invited and came to look reads who invited them", () => {
    const shirin = samplePeople("en").shirin;
    const invited = {
      ...waiting,
      host: shirin,
      seats: waiting.seats.map((seat, at) =>
        at === 0 ? ({ kind: "empty" } as const) : seat,
      ),
      you: {
        ...waiting.you,
        seat: null,
        isHost: false,
        canSit: true,
        canInvite: false,
        invited: { by: shirin, at: 5 },
      },
    };
    render(table({ table: invited, game: null, onSit: () => {} }));
    expect(cloth().getByText("Shirin invited you to this table.")).toBeTruthy();
    expect(cloth().queryByText("You are watching")).toBeNull();
    // The seat is still one tap away.
    expect(
      cloth().getAllByRole("button", { name: "Sit down" }),
    ).not.toHaveLength(0);
  });

  test("a person who watches can take a free seat", async () => {
    const onSit = vi.fn();
    // Only Shirin sits at the table. She is the host.
    const watched = {
      ...waiting,
      host: samplePeople("en").shirin,
      seats: waiting.seats.map((seat, at) =>
        at === 0 ? ({ kind: "empty" } as const) : seat,
      ),
      you: {
        seat: null,
        isHost: false,
        canSit: true,
        canStart: false,
        canInvite: false,
        left: null,
      },
    };
    render(table({ table: watched, game: null, onSit }));
    expect(cloth().getByText("You are watching")).toBeTruthy();
    expect(
      cloth().getByText(
        "3 seats are free. You hear the table. Only players can talk, react and write.",
      ),
    ).toBeTruthy();
    // The host is named. Nobody is my partner, and no line is about me.
    expect(cloth().getByText("Host")).toBeTruthy();
    expect(cloth().queryByText("Partner")).toBeNull();
    expect(cloth().queryByText("3 seats are free")).toBeNull();
    await userEvent.click(button("Sit down"));
    expect(onSit).toHaveBeenCalledTimes(1);
    // Each empty seat is a way to sit down, not to invite.
    const seats = screen.getAllByRole("button", {
      name: "Empty seat. Sit here",
    });
    expect(seats).toHaveLength(3);
    await userEvent.click(seats[0]!);
    expect(onSit).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("button", { name: "Empty seat. Invite someone" }),
    ).toBeNull();
  });
});

describe("finding the first Hakem", () => {
  test("the cards come one by one, and the ace names the Hakem", () => {
    vi.useFakeTimers();
    const start = hokm.create({ seatCount: 4, options: {}, seed: "first" });
    const chosen = start.events.find((event) => event.type === "hakemChosen")!;
    const game = sampleMessage(
      { id: "g", state: start.state, seq: 0, events: start.events, now: 0 },
      null,
    );
    render(table({ game }));
    const cards = () => document.querySelectorAll(".trick .playing-card");
    expect(cloth().getByText("Finding the first Hakem")).toBeTruthy();
    expect(cloth().getByText("Dealing")).toBeTruthy();
    expect(cards()).toHaveLength(0);
    expect(document.querySelector(".hand")).toBeNull();
    expect(cloth().queryByText("Hakem")).toBeNull();

    act(() => vi.advanceTimersByTime(800));
    expect(cards()).toHaveLength(1);

    // Up to the ace: its card is marked, and its seat is the Hakem.
    const count = chosen.draws.length;
    act(() => vi.advanceTimersByTime(HAKEM_SEARCH.cardMs * (count - 1)));
    const ace = document.querySelector(".trick .is-first-ace")!;
    expect(ace.getAttribute("aria-label")).toMatch(/^A /);
    const name = ["Ali", "Babak", "Shirin", "Mina"][chosen.hakem]!;
    expect(
      cloth().getByText(
        chosen.hakem === 0 ? "You are the Hakem" : `${name} is the Hakem`,
      ),
    ).toBeTruthy();
    expect(cloth().getByText("Hakem")).toBeTruthy();

    // Then the hand starts: every seat has its first five cards.
    act(() => vi.advanceTimersByTime(3600));
    expect(document.querySelectorAll(".hand button")).toHaveLength(5);
    expect(cards()).toHaveLength(0);
  });
});

describe("the trump choice", () => {
  const firstHand = (hakem: number, viewer: number | "spectator" = 0) => ({
    ...sampleMessage(
      {
        id: "g",
        state: sampleFirstHand(hakem, ["AS", "KS", "9S", "QH", "7D"]),
        seq: 0,
        events: [],
        now: 0,
      },
      null,
    ),
    view: hokm.view(
      sampleFirstHand(hakem, ["AS", "KS", "9S", "QH", "7D"]),
      viewer,
    ),
  });

  test("the Hakem picks a suit, and only the button sends it", async () => {
    const onAction = vi.fn();
    render(table({ game: firstHand(0), onAction }));
    expect(cloth().getByText("You are the Hakem")).toBeTruthy();
    const suits = within(
      cloth().getByRole("group", { name: "Choose the trump" }),
    );
    expect(
      suits.getAllByRole("button").map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Spades", "Hearts", "Diamonds", "Clubs"]);
    const go = cloth().getByRole("button", { name: "Pick a suit" });
    expect(go.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(go);

    await userEvent.click(suits.getByRole("button", { name: "Hearts" }));
    await userEvent.click(suits.getByRole("button", { name: "Spades" }));
    expect(
      suits
        .getByRole("button", { name: "Spades" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(onAction).not.toHaveBeenCalled();

    await userEvent.click(
      cloth().getByRole("button", { name: "Spades is trump" }),
    );
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      type: "chooseTrump",
      suit: "S",
    });
    // My first five cards show, and none can be played yet.
    expect(document.querySelectorAll(".hand button")).toHaveLength(5);
    expect(document.querySelector(".hand .is-ok")).toBeNull();
  });

  test("the others wait for the Hakem, with their first five cards", () => {
    render(table({ game: firstHand(1) }));
    expect(cloth().getByText("Babak is choosing the trump")).toBeTruthy();
    expect(cloth().getByText("Babak is the Hakem")).toBeTruthy();
    expect(cloth().getByText("Choosing the trump")).toBeTruthy();
    expect(cloth().getByText(/These are your first 5 cards/)).toBeTruthy();
    expect(
      cloth().queryByRole("group", { name: "Choose the trump" }),
    ).toBeNull();
  });

  test("a person who watches has no cards to be told about", () => {
    render(table({ game: firstHand(1, "spectator") }));
    expect(cloth().getByText("Babak is choosing the trump")).toBeTruthy();
    expect(cloth().queryByText(/first 5 cards/)).toBeNull();
  });
});

describe("the trump that was just chosen", () => {
  /** The message after the Hakem named hearts, for a viewer. */
  const chosen = (hakem: number, viewer: number | "spectator" = 0) => {
    const before = sampleFirstHand(hakem, ["AS", "KS", "9S", "QH", "7D"]);
    const step = hokm.apply(before, hakem, { type: "chooseTrump", suit: "H" });
    const message = (
      state: typeof before,
      events: typeof step.events,
      seq: number,
    ) => ({
      ...sampleMessage({ id: "g", state, seq, events, now: 0 }, null),
      view: hokm.view(state, viewer),
    });
    return {
      before: message(before, [], 0),
      after: message(step.state, step.events, 1),
    };
  };
  const scene = () => document.querySelector<HTMLElement>(".trump-scene");
  const corner = () => screen.queryByRole("img", { name: "Trump: Hearts" });
  const played = (step: ReturnType<typeof chosen>, over = {}) => {
    const page = render(table({ game: step.before, ...over }));
    page.rerender(table({ game: step.after, ...over }));
    return page;
  };

  test("a bot or another person chose: everyone sees the suit large in the middle, then on its way to the corner, and nobody plays meanwhile", () => {
    vi.useFakeTimers();
    // Babak is the Hakem, and I lead after him... the game says who.
    played(chosen(1));
    expect(scene()!.classList.contains("is-shown")).toBe(true);
    expect(scene()!.textContent).toBe("Hearts is trumpBabak chose it");
    // The mark of the corner is not there yet. I hold my first five
    // cards: the other eight are dealt after the scene.
    expect(corner()).toBeNull();
    expect(document.querySelectorAll(".hand .playing-card")).toHaveLength(5);
    expect(document.querySelector(".hand .is-ok")).toBeNull();

    act(() => vi.advanceTimersByTime(TRUMP_SCENE.shownMs));
    expect(scene()!.classList.contains("is-move")).toBe(true);
    // The label of the corner is there, for the star to land on.
    expect(document.querySelector(".trump-landing .trump")).not.toBeNull();

    act(() => vi.advanceTimersByTime(TRUMP_SCENE.moveMs));
    expect(scene()).toBeNull();
    expect(corner()).not.toBeNull();
    expect(document.querySelector(".trump-landing")).toBeNull();
    // Now the eight cards go out, 4 and 4, in packets from the dealer.
    // Mine come in with their packets.
    expect(document.querySelectorAll(".deal .deal__packet")).toHaveLength(8);
    expect(document.querySelectorAll(".hand .playing-card")).toHaveLength(13);
    expect(document.querySelectorAll(".hand .is-dealt")).toHaveLength(8);
    act(() => vi.advanceTimersByTime(dealMs(2)));
    expect(document.querySelector(".deal")).toBeNull();
    expect(document.querySelector(".hand .is-dealt")).toBeNull();
  });

  test("the scene is as long as the server waits, and then the Hakem may lead", () => {
    vi.useFakeTimers();
    played(chosen(0));
    expect(scene()!.textContent).toBe("Hearts is trumpYou chose it");
    act(() => vi.advanceTimersByTime(trumpSceneMs() - 1));
    expect(scene()).not.toBeNull();
    expect(document.querySelector(".hand .is-ok")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(scene()).toBeNull();
    // The server waits for the deal too: nobody plays while it goes.
    act(() => vi.advanceTimersByTime(dealMs(2) - 1));
    expect(document.querySelector(".hand .is-ok")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelectorAll(".hand .is-ok")).toHaveLength(13);
  });

  test("a person who watches sees it too, with the name of the Hakem", () => {
    vi.useFakeTimers();
    played(chosen(1, "spectator"));
    expect(scene()!.textContent).toBe("Hearts is trumpBabak chose it");
  });

  test("a person who opens the table after it gets no scene: the trump stands in its corner", () => {
    const { after } = chosen(1);
    // The server sends no events to a page that connects.
    render(table({ game: { ...after, events: [] } }));
    expect(scene()).toBeNull();
    expect(corner()).not.toBeNull();
  });

  test("in Persian the words are Persian", () => {
    vi.useFakeTimers();
    const step = chosen(1);
    const page = render(table({ game: step.before }, "phone", "fa"));
    page.rerender(table({ game: step.after }, "phone", "fa"));
    expect(scene()!.textContent).toBe("حکم: دلانتخابِ بابک");
  });
});

describe("leaving the table", () => {
  const leaveButton = () =>
    screen.getByRole("button", { name: "Leave the table" });
  const sheet = () =>
    within(screen.getByRole("dialog", { name: "Leave the table?" }));

  test("before the game the seat becomes free, and only a yes leaves", async () => {
    const onLeave = vi.fn();
    const waiting = sampleTableWaiting("en");
    render(table({ table: waiting, game: null, onLeave }));
    await userEvent.click(leaveButton());
    expect(sheet().getByText("Your seat becomes free")).toBeTruthy();
    expect(sheet().getByText(/You are the host/)).toBeTruthy();
    await userEvent.click(
      sheet().getByRole("button", { name: "Stay at the table" }),
    );
    expect(onLeave).not.toHaveBeenCalled();

    await userEvent.click(leaveButton());
    await userEvent.click(
      sheet().getByRole("button", { name: "Leave the table" }),
    );
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  test("in a match with no bots the match ends, and it says the rule in words", async () => {
    render(table());
    await userEvent.click(leaveButton());
    expect(sheet().getByText("The match ends for everyone")).toBeTruthy();
    expect(
      sheet().getByText("Who owes whom · stake €20 a player"),
    ).toBeTruthy();
    expect(sheet().getByText(/Shirin owes nothing/)).toBeTruthy();
    // The page works out no amounts.
    expect(sheet().queryByText(/You owe/)).toBeNull();
  });

  test("in a match with bots a bot takes the seat", async () => {
    const base = sampleTables("en")[0]!;
    render(table({ table: { ...base, botsAllowed: true } }));
    await userEvent.click(leaveButton());
    expect(sheet().getByText("A bot takes your seat")).toBeTruthy();
    expect(sheet().getByText(/The stake is €20 a player/)).toBeTruthy();
  });

  test("the last person in a match that counts for someone who left: the bots finish it", async () => {
    // Shirin and Babak are bots from the start. Mina left, and a bot
    // plays for her. I am the last person.
    const base = sampleTables("en")[0]!;
    const seats = base.seats.map((seat, at) =>
      seat.kind === "person" && seat.user.id !== sampleMe("en").id
        ? {
            kind: "bot" as const,
            standsInFor: at === 3 ? seat.user : null,
            chips: null,
          }
        : seat,
    );
    render(table({ table: { ...base, botsAllowed: true, seats } }));
    await userEvent.click(leaveButton());
    expect(sheet().getByText("Bots finish the match")).toBeTruthy();
    expect(
      sheet().getByText(
        "You are the last person here. Bots play the match to its end, and then the table closes. You can take your seat back until then.",
      ),
    ).toBeTruthy();
    expect(sheet().getByText(/The result still counts for you/)).toBeTruthy();
    // It does not say that leaving is free, or that the table closes now.
    expect(sheet().queryByText(/costs nothing/)).toBeNull();
    expect(sheet().queryByText("The table closes")).toBeNull();
  });

  test("the last person where every other seat was a bot from the start: the table closes with no result", async () => {
    const base = sampleTables("en")[0]!;
    const seats = base.seats.map((seat) =>
      seat.kind === "person" && seat.user.id !== sampleMe("en").id
        ? { kind: "bot" as const, standsInFor: null, chips: null }
        : seat,
    );
    render(table({ table: { ...base, botsAllowed: true, seats } }));
    await userEvent.click(leaveButton());
    expect(sheet().getByText("The table closes")).toBeTruthy();
    expect(sheet().getByText(/The match ends with no result/)).toBeTruthy();
    expect(sheet().queryByText(/still counts/)).toBeNull();
    expect(sheet().queryByText("A bot takes your seat")).toBeNull();
  });

  test("on the phone the button is in the panel behind the handle", () => {
    render(table({}, "phone"));
    expect(leaveButton().closest(".table-panel")).toBeTruthy();
    expect(leaveButton().closest(".table-bar")).toBeNull();
  });
});

describe("the sounds of the table", () => {
  const at = (state: HokmState, seq: number, events: HokmEvent[] = []) =>
    sampleMessage({ id: "g", state, seq, events, now: 0 }, null);
  /** What the table asked the sounds to play: the name, and the wait. */
  /** Each sound that was asked for and then stopped before it started. */
  let stopped: string[] = [];
  const cues = () => {
    stopped = [];
    const play = vi
      .spyOn(sounds, "play")
      .mockImplementation((name) => () => void stopped.push(name));
    return () => play.mock.calls.map(([name, wait]) => [name, wait ?? 0]);
  };
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("a person who opens the table in the middle of a hand hears nothing, also when it is their turn", () => {
    const asked = cues();
    render(table({ game: at(sampleHokmState(), 7) }));
    expect(screen.getByText("Your turn")).toBeTruthy();
    expect(asked()).toEqual([]);
  });

  test("one move makes one sound: a card that is played, and a trick that slides away inside its time", () => {
    vi.useFakeTimers();
    const asked = cues();
    const start = sampleHokmState();
    const page = render(table({ game: at(start, 0) }));
    // My ace is the fourth card: it wins the trick.
    const won = hokm.apply(start, 0, { type: "playCard", card: "AC" });
    page.rerender(table({ game: at(won.state, 1, won.events) }));
    expect(asked()).toEqual([
      ["card", 0],
      ["take", TRICK_TAKE.atMs],
    ]);
    expect(TRICK_TAKE.atMs + TRICK_TAKE.slideMs).toBeLessThanOrEqual(
      TRICK_HOLD_MS,
    );
    // The cards slide to me: I won.
    expect(document.querySelector(".trick")!.className).toBe(
      "trick trick--to-s",
    );
    // After the trick it is my turn again: two soft notes. The sounds
    // themselves make them wait until the other sounds are over.
    act(() => vi.advanceTimersByTime(TRICK_HOLD_MS));
    expect(document.querySelector(".trick")!.className).toBe("trick");
    expect(asked().slice(2)).toEqual([["turn", 0]]);
    expect(stopped).not.toContain("turn");

    // I lead a card: it travels, and no trick is taken. My turn is
    // over, so notes that still waited do not play.
    const led = hokm.apply(won.state, 0, { type: "playCard", card: "KS" });
    page.rerender(table({ game: at(led.state, 2, led.events) }));
    expect(asked().slice(3)).toEqual([["card", 0]]);
    expect(stopped).toContain("turn");
  });

  test("a picture that the page draws again does not sound again", () => {
    const asked = cues();
    const start = sampleHokmState();
    const page = render(table({ game: at(start, 0) }));
    // Babak, after me, plays a card. It is not the last of the trick.
    const mine = hokm.apply(start, 0, { type: "playCard", card: "AC" });
    const led = hokm.apply(mine.state, 0, { type: "playCard", card: "KS" });
    const step = at(led.state, 2, led.events);
    page.rerender(table({ game: at(mine.state, 1, mine.events) }));
    page.rerender(table({ game: step }));
    const before = asked().length;
    // The connection is lost: the screen copies the picture on every
    // render, and the page renders again and again.
    page.rerender(table({ game: step, connected: false }));
    page.rerender(
      table({ game: step, connected: false, seatGraceSeconds: 45 }),
    );
    page.rerender(table({ game: step, connected: true }));
    // The same step comes again as a new object, with a player who left.
    page.rerender(
      table({
        game: {
          ...step,
          players: [0, 1, 2, 3].map((seat) => ({
            user: { id: `u${seat}`, name: `P${seat}` },
            left: seat === 3,
          })),
        },
      }),
    );
    expect(asked()).toHaveLength(before);
  });

  test("a trick whose table goes away before the cards slide has no sound of the slide", () => {
    const asked = cues();
    const start = sampleHokmState();
    const page = render(table({ game: at(start, 0) }));
    const won = hokm.apply(start, 0, { type: "playCard", card: "AC" });
    page.rerender(table({ game: at(won.state, 1, won.events) }));
    expect(asked().at(-1)).toEqual(["take", TRICK_TAKE.atMs]);
    page.unmount();
    expect(stopped).toContain("take");
  });

  test("with reduced motion the trick does not slide, so it has no sound of a slide", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const asked = cues();
    const start = sampleHokmState();
    const page = render(table({ game: at(start, 0) }));
    const won = hokm.apply(start, 0, { type: "playCard", card: "AC" });
    page.rerender(table({ game: at(won.state, 1, won.events) }));
    // The card shows in its place: that is seen, so it sounds.
    expect(asked()).toEqual([["card", 0]]);
  });

  test("each card that is turned to find the first Hakem has one sound, also the ace", () => {
    vi.useFakeTimers();
    const asked = cues();
    const start = hokm.create({ seatCount: 4, options: {}, seed: "first" });
    const chosen = start.events.find((event) => event.type === "hakemChosen")!;
    const page = render(table({ game: null }));
    page.rerender(
      table({
        game: sampleMessage(
          { id: "g", state: start.state, seq: 0, events: start.events, now: 0 },
          null,
        ),
      }),
    );
    expect(asked()).toEqual([]);
    const cards = () => document.querySelectorAll(".trick .playing-card");
    act(() => vi.advanceTimersByTime(HAKEM_SEARCH.startMs));
    expect(cards()).toHaveLength(1);
    expect(asked()).toEqual([["flip", 0]]);
    const count = chosen.draws.length;
    for (let card = 2; card <= count; card += 1) {
      act(() => vi.advanceTimersByTime(HAKEM_SEARCH.cardMs));
      expect(asked()).toHaveLength(card);
    }
    expect(document.querySelector(".trick .is-first-ace")).not.toBeNull();
    expect(asked()).toEqual(Array.from({ length: count }, () => ["flip", 0]));
  });

  test("the trump that is named has its slap, and then the whole deal has one sound", () => {
    vi.useFakeTimers();
    const asked = cues();
    const before = sampleFirstHand(1, ["AS", "KS", "9S", "QH", "7D"]);
    const step = hokm.apply(before, 1, { type: "chooseTrump", suit: "H" });
    const page = render(table({ game: at(before, 0) }));
    page.rerender(table({ game: at(step.state, 1, step.events) }));
    expect(asked()).toEqual([["slap", 0]]);
    act(() => vi.advanceTimersByTime(trumpSceneMs()));
    // Two rounds to four seats: eight packets fly, with one calm sound
    // for all of them. A sound for each packet was only noise.
    expect(document.querySelectorAll(".deal__packet")).toHaveLength(8);
    expect(asked().slice(1)).toEqual([["deal", 0]]);
  });

  test("the setting of the person turns the sounds off and on", () => {
    const setOn = vi.spyOn(sounds, "setOn");
    const me = sampleMe("en");
    const page = render(table({ me }));
    expect(setOn).toHaveBeenLastCalledWith(true);
    page.rerender(
      table({
        me: { ...me, preferences: { ...me.preferences, sounds: false } },
      }),
    );
    expect(setOn).toHaveBeenLastCalledWith(false);
    // The person turns them on again, and then leaves the table: the
    // sounds go off with it, so a tap in the lobby wakes nothing.
    page.rerender(table({ me }));
    expect(setOn).toHaveBeenLastCalledWith(true);
    page.unmount();
    expect(setOn).toHaveBeenLastCalledWith(false);
  });

  test("a table fetches the sound files when it opens, but not for a person who turned the sounds off", () => {
    const prepare = vi.spyOn(sounds, "prepare").mockImplementation(() => {});
    const me = sampleMe("en");
    const off = { ...me, preferences: { ...me.preferences, sounds: false } };
    const page = render(table({ me: off }));
    expect(prepare).not.toHaveBeenCalled();
    // The person turns them on at the table: the files are fetched now.
    page.rerender(table({ me }));
    expect(prepare).toHaveBeenCalledTimes(1);
    page.unmount();
    // With the sounds on, the table fetches them as it opens.
    prepare.mockClear();
    render(table({ me }));
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});

describe("the cloth", () => {
  test("a bot that plays for a player who left says so, and a lost connection shows", () => {
    const base = sampleTables("en")[0]!;
    const seats = [...base.seats];
    const mina = seats[3]!;
    seats[3] = {
      kind: "bot",
      standsInFor: mina.kind === "person" ? mina.user : null,
    };
    const shirin = seats[2]!;
    if (shirin.kind === "person") seats[2] = { ...shirin, connected: false };
    render(table({ table: { ...base, seats } }));
    const bot = cloth().getByText("Bot").closest(".seat")!;
    expect(within(bot as HTMLElement).getByText("for Mina")).toBeTruthy();
    const away = cloth().getByText("Shirin").closest(".seat")!;
    expect(away.classList.contains("is-away")).toBe(true);
    expect(within(away as HTMLElement).getByText("Reconnecting")).toBeTruthy();
  });

  test("shows the seats, the Hakem, the trump and whose turn it is", () => {
    render(table());
    const partner = cloth().getByText("Shirin").closest(".seat")!;
    expect(partner.classList.contains("seat--n")).toBe(true);
    expect(within(partner as HTMLElement).getByText("Partner")).toBeTruthy();
    expect(partner.querySelectorAll(".card-backs i")).toHaveLength(7);

    // Babak plays after me, so he sits on my right. He is the Hakem.
    const hakem = cloth().getByText("Babak").closest(".seat")!;
    expect(hakem.classList.contains("seat--e")).toBe(true);
    expect(within(hakem as HTMLElement).getByText("Hakem")).toBeTruthy();
    expect(hakem.querySelector(".seat-mark.is-hakem")).toBeTruthy();
    expect(
      cloth().getByText("Mina").closest(".seat")!.classList.contains("seat--w"),
    ).toBe(true);

    expect(cloth().getByRole("img", { name: "Trump: Hearts" })).toBeTruthy();
    expect(cloth().getByText("Your turn")).toBeTruthy();
    expect(cloth().getByText("You must follow Clubs")).toBeTruthy();
    expect(document.querySelector(".my-seat .seat-mark.is-turn")).toBeTruthy();
    // The cards of the trick lie nearer to the player who played them.
    expect(
      cloth()
        .getByRole("img", { name: "K Clubs" })
        .classList.contains("trick__card--n"),
    ).toBe(true);
  });

  test("the score line and the top bar come from the view and the table", () => {
    render(table());
    expect(screen.getByRole("img", { name: "We: 3 of 7 tricks" })).toBeTruthy();
    expect(
      screen.getAllByRole("img", { name: "Points: We 4, They 5" }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: "Friday night Hokm" }),
    ).toBeTruthy();
    expect(screen.getByText("Hokm · Private · 3 watching")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Lobby" }).getAttribute("href"),
    ).toBe("/");
  });
});

describe("the end of a hand", () => {
  type Ended = Extract<HokmEvent, { type: "handEnded" }>;
  const plain: Ended = {
    type: "handEnded",
    handNumber: 10,
    hakem: 1,
    trump: "H",
    tricksWon: [7, 4],
    winner: 0,
    kot: "none",
    points: 1,
    score: [5, 5],
  };
  /** The table after a hand ended. `nextHakem` is the Hakem that follows. */
  function ended(event: Ended, nextHakem: number) {
    const game: HokmGameMessage = {
      ...startMessage(),
      seq: 1,
      view: { ...startMessage().view, hakem: nextHakem },
      events: [event],
    };
    const { rerender } = render(table());
    rerender(table({ game }));
    return within(document.querySelector<HTMLElement>(".result")!);
  }

  test("says who won, the tricks, the points, where the Hakem goes, and counts down", () => {
    vi.useFakeTimers();
    const layer = ended(plain, 2);
    expect(layer.getByText("Hand 10")).toBeTruthy();
    expect(
      layer.getByRole("heading", { name: "Your team wins the hand" }),
    ).toBeTruthy();
    expect(layer.getByRole("img", { name: "We 7, They 4" })).toBeTruthy();
    expect(layer.getByText("1 point for your team")).toBeTruthy();
    expect(
      layer.getByRole("img", { name: "Points: We 5, They 5" }),
    ).toBeTruthy();
    expect(layer.getByText("The Hakem moves on to Shirin.")).toBeTruthy();
    expect(layer.queryByText("Kot")).toBeNull();
    expect(layer.queryByRole("button")).toBeNull();
    // While the result shows, no card can be played.
    expect(document.querySelector(".hand .is-ok")).toBeNull();

    expect(layer.getByText("Next hand in 4 seconds")).toBeTruthy();
    for (let second = 0; second < 3; second++) {
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(layer.getByText("Next hand in 1 second")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1000));
    expect(document.querySelector(".result")).toBeNull();
  });

  test("Kot: the team of the Hakem took all tricks, and the Hakem stays", () => {
    const layer = ended(
      {
        ...plain,
        hakem: 0,
        tricksWon: [7, 0],
        kot: "kot",
        points: 2,
        score: [6, 5],
      },
      0,
    );
    expect(layer.getByText("Kot")).toBeTruthy();
    expect(layer.getByText("Kot: the other team took no trick.")).toBeTruthy();
    expect(layer.getByText("2 points for your team")).toBeTruthy();
    expect(layer.getByText("You stay the Hakem.")).toBeTruthy();
  });

  test("Hakem Koti: the team of the Hakem took no trick, and the Hakem moves on", () => {
    const layer = ended(
      {
        ...plain,
        hakem: 0,
        tricksWon: [0, 7],
        winner: 1,
        kot: "hakemKot",
        points: 3,
        score: [4, 8],
      },
      1,
    );
    expect(
      layer.getByRole("heading", { name: "They win the hand" }),
    ).toBeTruthy();
    expect(layer.getByText("Hakem Koti")).toBeTruthy();
    expect(layer.getByText("3 points for them")).toBeTruthy();
    expect(layer.getByText("The Hakem moves on to Babak.")).toBeTruthy();
  });

  test("another player who stays the Hakem is named", () => {
    const layer = ended({ ...plain, winner: 1, tricksWon: [4, 7] }, 1);
    expect(layer.getByText("Babak stays the Hakem.")).toBeTruthy();
    expect(layer.getByText("1 point for them")).toBeTruthy();
  });
});

describe("the end of the match", () => {
  /** Play the sample hand on with the rules until the match is over. */
  function finished(): HokmGameMessage {
    // We need 3 more points: with 6 to 5 on the board, one hand ends it.
    let state: HokmState = { ...sampleHokmState(), score: [6, 5] };
    let events: HokmEvent[] = [];
    while (state.phase !== "finished") {
      const [seat] = hokm.seatsToAct(state);
      ({ state, events } = hokm.apply(
        state,
        seat!,
        hokm.defaultAction(state, seat!),
      ));
    }
    return sampleMessage({ id: "g", state, seq: 99, events, now: 0 }, null);
  }
  const game = finished();
  const weWon = game.view.result!.winner === 0;
  const debts = [
    {
      from: { id: "babak", name: "Babak" },
      to: { id: "ali", name: "Ali" },
      amount: 2000,
    },
    {
      from: { id: "mina", name: "Mina" },
      to: { id: "shirin", name: "Shirin" },
      amount: 2000,
    },
  ];
  const layer = () => within(document.querySelector<HTMLElement>(".result")!);

  test("says who won and the points, and the buttons lead on", async () => {
    const onPlayAgain = vi.fn();
    const onSeeAccounts = vi.fn();
    render(
      table({
        game,
        end: { reason: "finished", debts, leftBy: null },
        onPlayAgain,
        onSeeAccounts,
      }),
    );
    expect(
      layer().getByRole("heading", {
        name: weWon ? "Your team won the match" : "They won the match",
      }),
    ).toBeTruthy();
    expect(
      layer().getByText(`Match over · ${game.view.history.length} hands`),
    ).toBeTruthy();
    const [we, they] = game.view.result!.score;
    expect(
      layer().getByRole("img", { name: `We ${we}, They ${they}` }),
    ).toBeTruthy();

    expect(
      layer().getByText("Who owes whom · stake €20 a player"),
    ).toBeTruthy();
    const mine = layer().getByText("Babak owes you").closest("li")!;
    expect(mine.querySelector("b")!.className).toBe("is-plus");
    expect(layer().getByText("Mina owes Shirin")).toBeTruthy();

    await userEvent.click(
      layer().getByRole("button", { name: "Play another match" }),
    );
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
    await userEvent.click(
      layer().getByRole("button", { name: "See all accounts" }),
    );
    expect(onSeeAccounts).toHaveBeenCalledTimes(1);
    expect(
      layer()
        .getByRole("link", { name: "Back to the lobby" })
        .getAttribute("href"),
    ).toBe("/");
  });

  test("a table with no stake says that nothing is added", () => {
    const free = { ...sampleTables("en")[0]!, stake: 0 };
    render(table({ game, table: free }));
    expect(
      layer().getByText(
        "This table has no stake. Nothing is added to who owes whom.",
      ),
    ).toBeTruthy();
    expect(
      layer().queryByRole("button", { name: "See all accounts" }),
    ).toBeNull();
  });

  test("with a stake and no accounts from the server, it claims nothing", () => {
    render(table({ game }));
    expect(layer().queryByText(/Added to the accounts/)).toBeNull();
    expect(
      layer().queryByRole("button", { name: "See all accounts" }),
    ).toBeNull();
    expect(
      layer().getByRole("button", { name: "Play another match" }),
    ).toBeTruthy();
  });

  test("a guest has no way to the lobby: the layer offers to leave, and says where the result is kept", async () => {
    const onLeave = vi.fn();
    const base = sampleTables("en")[0]!;
    const end = {
      reason: "finished" as const,
      leftBy: null,
      debts: sampleMatchDebts("en", base.stake, true),
    };
    render(
      table({
        game,
        end,
        me: { ...sampleMe("en"), role: "guest", email: null },
        guestEmail: "sina@example.com",
        onLeave,
      }),
    );
    expect(
      screen.queryByRole("link", { name: "Back to the lobby" }),
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Lobby" })).toBeNull();
    expect(
      layer().queryByRole("button", { name: "See all accounts" }),
    ).toBeNull();
    expect(layer().getByText(/^Kept under/).textContent).toBe(
      "Kept under sina@example.com.",
    );
    // After a match there is nothing to ask: the button leaves at once.
    await userEvent.click(
      layer().getByRole("button", { name: "Leave the table" }),
    );
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  test('a guest reads "Guest" where the lobby button is, and where the result is kept', () => {
    const { rerender } = render(
      table({
        me: { ...sampleMe("en"), role: "guest", email: null },
        guestEmail: "sina@example.com",
      }),
    );
    expect(screen.getByText("Guest")).toBeTruthy();
    // The address is a part of its own, so that it reads left to right.
    expect(document.querySelector(".leave-row .note")!.textContent).toBe(
      "You are a guest at this table. What you win or lose is kept under sina@example.com.",
    );
    // When this browser does not know the address, the line names none.
    rerender(table({ me: { ...sampleMe("en"), role: "guest", email: null } }));
    expect(
      screen.getByText(
        "You are a guest at this table. What you win or lose is kept under the address of your invite.",
      ),
    ).toBeTruthy();
  });

  test("the last trick is held before the end shows", () => {
    vi.useFakeTimers();
    const before = sampleMessage(
      { id: "g", state: sampleHokmState(), seq: 0, events: [], now: 0 },
      null,
    );
    const { rerender } = render(table({ game: before }));
    rerender(table({ game }));
    expect(document.querySelector(".result")).toBeNull();
    act(() => vi.advanceTimersByTime(1600));
    expect(document.querySelector(".result")).toBeTruthy();
  });
});

describe("news about the people at the table", () => {
  const base = sampleTables("en")[0]!;
  const withSeat = (index: number, seat: (typeof base.seats)[number]) => ({
    ...base,
    seats: base.seats.map((old, at) => (at === index ? seat : old)),
  });
  const mina = base.seats[3]!;
  const minaAway =
    mina.kind === "person" ? withSeat(3, { ...mina, connected: false }) : base;
  const slip = () => document.querySelector(".table-cloth__mid .slip");

  test("a player who lost the connection: the game goes on, and the slip counts down the seat", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    // The clock of the server is 5 seconds ahead of this computer.
    const game = startMessage(1_005_000);
    const { rerender } = render(table({ game }));
    expect(slip()).toBeNull();
    // The server keeps her seat for 96 more seconds. The table has a timer.
    const away =
      mina.kind === "person"
        ? withSeat(3, { ...mina, connected: false, keptUntil: 1_101_000 })
        : base;
    rerender(table({ game, table: away }));
    expect(slip()!.textContent).toBe(
      "Mina lost the connectionThe game goes on. The seat is kept for 96 more seconds. If Mina’s time runs out, the game plays for Mina. After that, the match ends for everyone.",
    );
    // My cards can still be played: the game does not pause.
    expect(card("A Clubs").classList.contains("is-ok")).toBe(true);
    // The slip stays while she is away, and counts down.
    act(() => vi.advanceTimersByTime(10_000));
    expect(slip()!.textContent).toContain("for 86 more seconds");
    expect(cloth().getByText("Reconnecting")).toBeTruthy();
    // She is back: the slip goes.
    rerender(table({ game }));
    expect(slip()).toBeNull();
  });

  test("at a table with bots the slip says that a bot takes the seat", () => {
    const away =
      mina.kind === "person"
        ? withSeat(3, {
            ...mina,
            connected: false,
            keptUntil: Date.now() + 5000,
          })
        : base;
    render(table({ table: { ...away, botsAllowed: true } }));
    expect(slip()!.textContent).toMatch(
      /After that, a bot takes the seat, and Mina can take it back\.$/,
    );
  });

  test("when the server does not say until when, the slip has no seconds", () => {
    render(table({ table: minaAway }));
    expect(slip()!.textContent).toBe(
      "Mina lost the connectionThe game goes on. If Mina stays away, the match ends.",
    );
  });

  test("a player who left: a bot plays in the seat, and the score sheet keeps the name", () => {
    const left = withSeat(3, {
      kind: "bot",
      standsInFor: { id: "mina", name: "Mina" },
      chips: null,
    });
    render(table({ table: left }));
    expect(slip()!.textContent).toBe(
      "Mina left the tableA bot plays in Mina’s seat. The result of the match still counts for Mina.",
    );
    // Mina was the Hakem of three hands. Her name stays in those rows.
    const sheet = within(document.querySelector<HTMLElement>(".score-box")!);
    expect(sheet.getAllByText("Mina")).toHaveLength(3);
  });

  test("my own lost connection: a layer says how long my seat is kept, and no card can be played", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onAction = vi.fn();
    const onRetry = vi.fn();
    render(table({ connected: false, onAction, onRetry }));
    const layer = () =>
      within(document.querySelector<HTMLElement>(".table-body__layer")!);
    expect(
      layer().getByRole("heading", { name: "Connection lost" }),
    ).toBeTruthy();
    expect(layer().getByText("Trying to reconnect…")).toBeTruthy();
    expect(
      layer().getByText("Your seat is kept for 120 more seconds."),
    ).toBeTruthy();
    // The table has a timer and no bots.
    expect(
      layer().getByText(
        "The game goes on. If your time runs out on your turn, the game plays for you.",
      ),
    ).toBeTruthy();
    expect(
      layer().getByText("After that, the match ends for everyone."),
    ).toBeTruthy();
    expect(document.querySelector(".table-screen.is-offline")).toBeTruthy();
    expect(document.querySelector(".hand .is-ok")).toBeNull();
    expect(onAction).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(60_000));
    expect(
      layer().getByText("Your seat is kept for 60 more seconds."),
    ).toBeTruthy();
    await userEvent.click(layer().getByRole("button", { name: "Try now" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // The time comes from the site, when it says another.
    cleanup();
    render(table({ connected: false, seatGraceSeconds: 45 }));
    expect(
      layer().getByText("Your seat is kept for 45 more seconds."),
    ).toBeTruthy();
  });

  test("when my connection is back, a slip says that the game went on", () => {
    vi.useFakeTimers();
    const { rerender } = render(table({ connected: false }));
    act(() => vi.advanceTimersByTime(5000));
    rerender(table({ connected: true }));
    act(() => vi.advanceTimersByTime(10));
    expect(document.querySelector(".table-body__layer")).toBeNull();
    expect(slip()!.textContent).toBe(
      "You are backThe game went on. When your time ran out, it played for you.",
    );
    act(() => vi.advanceTimersByTime(8000));
    expect(slip()).toBeNull();
  });

  test("before the game nobody is announced as away", () => {
    const waiting = { ...minaAway, status: "waiting" as const };
    render(table({ table: waiting, game: null }));
    expect(document.querySelector(".slip")).toBeNull();
  });
});

describe("a match that ended because a player left", () => {
  const base = sampleTables("en")[0]!;
  const table4 = {
    ...base,
    seats: base.seats.map((seat, at) =>
      at === 3 ? ({ kind: "empty" } as const) : seat,
    ),
  };
  const end = {
    reason: "player_left" as const,
    leftBy: "Mina",
    debts: [
      {
        from: { id: "mina", name: "Mina" },
        to: { id: "ali", name: "Ali" },
        amount: 2000,
      },
      {
        from: { id: "mina", name: "Mina" },
        to: { id: "shirin", name: "Shirin" },
        amount: 2000,
      },
    ],
  };
  const layer = () => within(document.querySelector<HTMLElement>(".result")!);

  test("says who left, the score and what the server added to who owes whom", async () => {
    const onPlayAgain = vi.fn();
    render(table({ table: table4, end, onPlayAgain }));
    expect(layer().getByText("Match ended")).toBeTruthy();
    expect(
      layer().getByRole("heading", { name: "Mina left the table" }),
    ).toBeTruthy();
    expect(layer().getByText(/The score was/).textContent).toBe(
      "This table has no bots, so the match cannot go on. The score was 4 – 5.",
    );
    expect(layer().getByText("Mina owes you")).toBeTruthy();
    expect(layer().getByText("Mina owes Shirin")).toBeTruthy();
    // The rule names the partner of the player who left.
    expect(layer().getByText(/Babak owes nothing/)).toBeTruthy();
    // The last picture of the game stays under the layer, and is not live.
    expect(document.querySelector(".hand .is-ok")).toBeNull();

    await userEvent.click(
      layer().getByRole("button", { name: "Stay and wait for a player" }),
    );
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
    expect(
      layer()
        .getByRole("link", { name: "Back to the lobby" })
        .getAttribute("href"),
    ).toBe("/");
  });

  test("with nothing from the server it names nobody and lists nothing", () => {
    render(
      table({
        table: table4,
        end: { reason: "player_left", leftBy: null, debts: null },
      }),
    );
    expect(
      layer().getByRole("heading", { name: "A player left the table" }),
    ).toBeTruthy();
    expect(layer().queryByText(/owes/)).toBeNull();
    expect(
      layer().queryByRole("button", { name: "See all accounts" }),
    ).toBeNull();
  });
});

describe("the turn timer", () => {
  test("shows only in the last 8 seconds of my turn", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    render(table({ game: startMessage(1_000_000) }));
    const row = document.querySelector(".my-seat")!;
    act(() => vi.advanceTimersByTime(11_000));
    expect(row.classList.contains("is-count")).toBe(false);

    act(() => vi.advanceTimersByTime(1_000));
    expect(row.classList.contains("is-count")).toBe(true);
    expect(row.querySelector(".my-seat__seconds")!.textContent).toBe("8");

    act(() => vi.advanceTimersByTime(2_000));
    expect(row.querySelector(".my-seat__seconds")!.textContent).toBe("6");
  });

  test("a table with no timer shows nothing", () => {
    vi.useFakeTimers();
    const game = sampleMessage(
      {
        id: "g",
        state: sampleHokmState(),
        seq: 0,
        events: [],
        now: Date.now(),
      },
      null,
    );
    render(table({ game }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(document.querySelector(".my-seat.is-count")).toBeNull();
  });
});

describe("a table with no turn timer", () => {
  // The server still ends a turn that takes very long: 5 minutes.
  const quiet = { ...sampleTables("en")[0]!, turnSeconds: null };
  const longTurn = (now: number): HokmGameMessage => ({
    ...startMessage(now),
    turn: [{ seat: 0, deadline: now + 300_000 }],
  });

  test("nothing counts down until the last 60 seconds of my turn", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    render(table({ table: quiet, game: longTurn(1_000_000) }));
    const row = document.querySelector(".my-seat")!;
    // Four minutes less a second: it still feels like no timer.
    act(() => vi.advanceTimersByTime(239_000));
    expect(row.classList.contains("is-count")).toBe(false);
    expect(row.querySelector(".my-seat__seconds")!.textContent).toBe("");

    act(() => vi.advanceTimersByTime(1_000));
    expect(row.classList.contains("is-count")).toBe(true);
    expect(row.querySelector(".my-seat__seconds")!.textContent).toBe("60");
    act(() => vi.advanceTimersByTime(55_000));
    expect(row.querySelector(".my-seat__seconds")!.textContent).toBe("5");
  });

  test("with a turn timer the same 60 seconds do not count down", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const timed = { ...quiet, turnSeconds: 120 };
    render(table({ table: timed, game: longTurn(1_000_000) }));
    act(() => vi.advanceTimersByTime(250_000));
    // 50 seconds are left: with a timer only the last 8 show.
    expect(document.querySelector(".my-seat.is-count")).toBeNull();
    act(() => vi.advanceTimersByTime(42_000));
    expect(
      document.querySelector(".my-seat.is-count .my-seat__seconds")!
        .textContent,
    ).toBe("8");
  });

  test("the site says how long a turn may take, and the terms follow it", () => {
    const waiting = { ...sampleTableWaiting("en"), turnSeconds: null };
    const { rerender } = render(
      table({ table: waiting, game: null, idleTurnSeconds: 90 }),
    );
    expect(
      cloth().getByText("Bots allowed · No timer · 90 seconds a turn at most"),
    ).toBeTruthy();
    rerender(table({ table: waiting, game: null, idleTurnSeconds: 60 }));
    expect(
      cloth().getByText("Bots allowed · No timer · 1 minute a turn at most"),
    ).toBeTruthy();
    rerender(table({ table: { ...waiting, turnSeconds: 20 }, game: null }));
    expect(cloth().getByText("Bots allowed · 20 seconds a turn")).toBeTruthy();
  });
});

describe("a player whose time ran out", () => {
  /** The step after seat `seat` played `card`, which the server did for it. */
  function lateStep(seat: number, card: "7C" | "4C"): HokmGameMessage {
    return {
      ...startMessage(),
      seq: 1,
      events: [{ type: "cardPlayed", seat, card }],
      timedOut: [seat],
    };
  }
  const slip = () => document.querySelector(".slip");

  test("a slip says who, and which card the game played for them", () => {
    vi.useFakeTimers();
    const { rerender } = render(table({ game: startMessage() }));
    expect(slip()).toBeNull();

    rerender(table({ game: lateStep(3, "4C") }));
    expect(slip()!.textContent).toBe(
      "Mina ran out of timeThe game played 4 for Mina.",
    );
    expect(
      within(slip() as HTMLElement).getByRole("img", { name: "4 Clubs" }),
    ).toBeTruthy();

    // A step of another player a moment later does not take it away.
    rerender(table({ game: { ...startMessage(), seq: 2 } }));
    expect(slip()).not.toBeNull();
    act(() => vi.advanceTimersByTime(TIMEOUT_SLIP_MS));
    expect(slip()).toBeNull();
  });

  test("my own time: the slip speaks to me", () => {
    render(table({ game: lateStep(0, "7C") }));
    expect(slip()!.textContent).toBe(
      "You ran out of timeThe game played 7 for you.",
    );
  });

  test("a step the server played for a player who left is no time-out", () => {
    render(table({ game: { ...lateStep(3, "4C"), timedOut: [] } }));
    expect(slip()).toBeNull();
  });
});

describe("voice, reactions and chat", () => {
  test("a tap on a speaker mark mutes that player for me", async () => {
    const onToggleMute = vi.fn();
    render(table({ onToggleMute }));
    const [onCloth] = screen.getAllByRole("button", { name: "Mute Babak" });
    await userEvent.click(onCloth!);
    // Babak sits at table seat 1.
    expect(onToggleMute).toHaveBeenCalledExactlyOnceWith(1);
    expect(screen.getByText("Babak is muted for you.")).toBeTruthy();
  });

  test("a table with no voice has no mic and no speaker marks", () => {
    render(table({ voice: null }));
    expect(screen.queryByRole("button", { name: /Microphone/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mute/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Voice" })).toBeNull();
  });

  test("while voice cannot be used, a line says why and the mic is dimmed but still works", async () => {
    const onToggleMic = vi.fn();
    render(
      table({
        voice: {
          micOn: false,
          talking: [],
          muted: [],
          usable: false,
          note: "Voice is connecting.",
        },
        onToggleMic,
      }),
    );
    expect(screen.getByText("Voice is connecting.")).toBeTruthy();
    // The mic of the voice box, and the one of the bottom row of the phone.
    const mics = screen.getAllByRole("button", { name: /Microphone/ });
    for (const mic of mics) expect(mic.classList.contains("is-dim")).toBe(true);
    await userEvent.click(mics[0]!);
    expect(onToggleMic).toHaveBeenCalledTimes(1);
  });

  test("a reaction goes out, and a sent one lands as a stamp for 2 seconds", async () => {
    const onReact = vi.fn();
    const { rerender } = render(table({ onReact }));
    await userEvent.click(screen.getByRole("button", { name: "Well played" }));
    expect(onReact).toHaveBeenCalledExactlyOnceWith("well-played");

    vi.useFakeTimers();
    const shirin = samplePeople("en").shirin;
    rerender(table({ reaction: sampleReaction(shirin, 2, "oof") }));
    const stamp = document.querySelector(".stamp")!;
    expect(stamp.textContent).toBe("ShirinOof");
    act(() => vi.advanceTimersByTime(2000));
    expect(document.querySelector(".stamp")).toBeNull();
  });

  test("a chat line goes out trimmed, and an empty one does not", async () => {
    const onSendChat = vi.fn();
    render(table({ onSendChat }));
    const box = screen.getByPlaceholderText("Write a message");
    await userEvent.type(box, "   {Enter}");
    expect(onSendChat).not.toHaveBeenCalled();
    await userEvent.type(box, "  Good hand  {Enter}");
    expect(onSendChat).toHaveBeenCalledExactlyOnceWith("Good hand");
    expect((box as HTMLInputElement).value).toBe("");
  });
});

describe("the panel with the top bar", () => {
  const openHandle = () =>
    screen.getByRole("button", { name: "Open the table panel", hidden: true });
  const isOpen = () =>
    document.querySelector(".table-screen")!.classList.contains("is-open");

  test("is open at the start on desktop and closed on the phone", () => {
    const { unmount } = render(table({}, "desktop"));
    expect(isOpen()).toBe(true);
    unmount();
    render(table({}, "phone"));
    expect(isOpen()).toBe(false);
  });

  test("on the phone it opens by the handle and closes by Escape, by the handle and by a tap outside", async () => {
    render(table({}, "phone"));
    await userEvent.click(openHandle());
    expect(isOpen()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(isOpen()).toBe(false);

    await userEvent.click(openHandle());
    await userEvent.click(
      screen.getByRole("button", { name: "Close the table panel" }),
    );
    expect(isOpen()).toBe(false);

    await userEvent.click(openHandle());
    await userEvent.click(document.querySelector(".table-screen__scrim")!);
    expect(isOpen()).toBe(false);
  });

  test("my switches: in the panel on the phone, behind a button of the bar on desktop", async () => {
    const onSetPreferences = vi.fn(async () => {});
    const me = { ...sampleMe("en"), preferences: START_PREFERENCES };
    const { unmount } = render(table({ me, onSetPreferences }, "phone"));
    // One tap opens the panel. The switches stand in it.
    await userEvent.click(openHandle());
    const panel = within(screen.getByRole("region", { name: "Settings" }));
    const sounds = within(panel.getByRole("group", { name: "Game sounds" }));
    expect(
      sounds.getByRole("button", { name: "On" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await userEvent.click(sounds.getByRole("button", { name: "Off" }));
    expect(onSetPreferences).toHaveBeenCalledExactlyOnceWith({ sounds: false });
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
    unmount();

    render(table({ me, onSetPreferences }, "desktop"));
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    const sheet = within(screen.getByRole("dialog", { name: "Settings" }));
    const auto = within(sheet.getByRole("group", { name: "Auto-play" }));
    await userEvent.click(auto.getByRole("button", { name: "On" }));
    expect(onSetPreferences).toHaveBeenLastCalledWith({ autoPlay: true });
  });

  test("my hand lies in the layout of my settings, and changes at once in the middle of a hand", () => {
    const me = (handLayout: "big" | "fan" | "rows") => ({
      ...sampleMe("en"),
      preferences: { ...START_PREFERENCES, handLayout },
    });
    const hand = () => document.querySelector(".hand")!.className;
    const page = render(table({ me: me("fan") }, "phone"));
    expect(hand()).toBe("hand hand--fan");
    const cards = document.querySelectorAll(".hand .playing-card").length;
    page.rerender(table({ me: me("big") }, "phone"));
    expect(hand()).toBe("hand hand--big");
    page.rerender(table({ me: me("rows") }, "phone"));
    expect(hand()).toBe("hand hand--rows");
    expect(document.querySelectorAll(".hand .playing-card")).toHaveLength(
      cards,
    );
    // On desktop two rows are the plain row.
    page.unmount();
    render(table({ me: me("rows") }, "desktop"));
    expect(hand()).toBe("hand");
  });

  test("a page that cannot save the switches has no place for them", async () => {
    render(table({}, "desktop"));
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
  });

  test("on the phone the React button opens the tray, and a reaction closes it", async () => {
    const onReact = vi.fn();
    render(table({ onReact }, "phone"));
    const react = screen.getByRole("button", { name: "React" });
    expect(react.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(react);
    expect(react.getAttribute("aria-expanded")).toBe("true");
    const tray = within(document.querySelector<HTMLElement>(".shout-tray")!);
    await userEvent.click(tray.getByRole("button", { name: "Lucky" }));
    expect(onReact).toHaveBeenCalledExactlyOnceWith("lucky");
    expect(document.querySelector(".shout-tray")).toBeNull();
  });
});

test("Persian keeps the seats in place and turns only the text", () => {
  render(table({}, "desktop", "fa"));
  expect(document.querySelector(".cloth")!.getAttribute("dir")).toBe("ltr");
  const hakem = cloth().getByText("بابک").closest(".seat")!;
  expect(hakem.classList.contains("seat--e")).toBe(true);
  expect(hakem.getAttribute("dir")).toBe("rtl");
  expect(document.querySelector(".hand")).toBeTruthy();
  expect(card("K پیک")).toBeTruthy();
});
