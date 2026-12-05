import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "../../src/App.tsx";
import { sampleHokmState, sampleMessage } from "../../src/sample/hokm.ts";
import {
  fakeServer,
  person,
  signedIn,
  SITE,
  table,
} from "../support/fakeServer.ts";
import { FakeSocket } from "../support/fakeSocket.ts";

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(<App />);
}
const path = () => window.location.pathname;
const heading = (name: string) => screen.findByRole("heading", { name });
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const type = (label: string, text: string) =>
  userEvent.type(screen.getByLabelText(label), text);

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("who may see what", () => {
  test("a person who is not signed in lands on sign in, and comes back to the page they wanted", async () => {
    const me = person();
    const server = fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/login": { user: me },
      "GET /api/site": SITE,
      "GET /api/tables": { tables: [] },
    });
    open("/stats");
    await heading("Sign in");
    expect(path()).toBe("/signin");

    await type("Email address", "sara@example.com");
    await type("Password", "long enough");
    await press("Sign in");
    await heading("Your numbers");
    expect(path()).toBe("/stats");
    expect(server.sent("POST /api/auth/login")).toEqual([
      { email: "sara@example.com", password: "long enough" },
    ]);
  });

  test("a signed-in person does not see the sign-in page", async () => {
    fakeServer(signedIn(person(), [table()]));
    open("/signin");
    await heading("Tables");
    expect(path()).toBe("/");
    expect(screen.getByRole("heading", { name: "Evening Hokm" })).toBeTruthy();
  });

  test("a guest sees only their table", async () => {
    const guest = person({ role: "guest", email: null, guestTableId: "t9" });
    fakeServer({
      ...signedIn(guest),
      "GET /api/tables/t9": { table: table() },
    });
    open("/");
    await heading("Evening Hokm");
    expect(path()).toBe("/tables/t9");
    expect(screen.queryByRole("link", { name: "Lobby" })).toBeNull();
  });

  test("a guest who leaves the table lands on the goodbye page, with what is kept", async () => {
    const guest = person({
      name: "Sina",
      role: "guest",
      email: null,
      guestTableId: "t9",
    });
    const seated = table({
      seats: [
        {
          kind: "person",
          user: { id: guest.id, name: guest.name },
          guest: true,
          connected: true,
          keptUntil: null,
          chips: null,
        },
        ...table().seats.slice(1),
      ],
      you: { ...table().you, seat: 0, canSit: false },
    });
    const server = fakeServer({
      ...signedIn(guest),
      "GET /api/tables/t9": { table: seated },
      "POST /api/tables/t9/leave": {},
      "GET /api/accounts": {
        owedToMe: 0,
        iOwe: 1000,
        net: -1000,
        accounts: [
          {
            user: { id: "u-omid", name: "Omid", guest: false },
            balance: -1000,
            games: 1,
            lastAt: 1,
          },
        ],
        others: [],
      },
      "POST /api/auth/logout": {},
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    expect(screen.getByText("Guest")).toBeTruthy();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Leave the table" })[0]!,
    );
    const question = within(
      await screen.findByRole("dialog", { name: "Leave the table?" }),
    );
    await userEvent.click(
      question.getByRole("button", { name: "Leave the table" }),
    );
    await heading("Thanks for playing");
    expect(screen.getByText("You left the table.")).toBeTruthy();
    expect(screen.getByText("You owe Omid")).toBeTruthy();
    expect(screen.getByText("Host: Omid")).toBeTruthy();
    // The way to an account ends the visit as a guest first.
    await press("Have an account? Sign in");
    await waitFor(() =>
      expect(server.sent("POST /api/auth/logout")).toHaveLength(1),
    );
  });

  test("when the login is lost, the page goes to sign in", async () => {
    const server = fakeServer(signedIn(person(), [table()]));
    open("/");
    await heading("Tables");
    server.set("POST /api/tables/t9/sit", {
      refuse: "unauthorized",
      status: 401,
    });
    await press("Sit down");
    await heading("Sign in");
  });

  test("when the socket says the login is gone, the page goes to sign in", async () => {
    fakeServer(signedIn(person(), [table()]));
    open("/");
    await heading("Tables");
    act(() => FakeSocket.to("/api/lobby/ws")!.drop(4401));
    await heading("Sign in");
  });

  test("with no connection the page says so and can try again", async () => {
    const server = fakeServer({});
    open("/");
    await heading("The site cannot be reached");
    for (const [route, answer] of Object.entries(signedIn(person()))) {
      server.set(route, answer);
    }
    await press("Try again");
    await heading("Tables");
  });
});

describe("the language of the account", () => {
  test("is taken at sign-in when nothing was chosen in this browser", async () => {
    fakeServer(signedIn(person({ locale: "fa" })));
    open("/");
    await heading("میزها");
    expect(document.documentElement.dir).toBe("rtl");
  });

  test("a language chosen in this browser stays, and goes to the account", async () => {
    const me = person({ locale: "fa" });
    const server = fakeServer({
      ...signedIn(me),
      "PATCH /api/me": { user: { ...me, locale: "en" } },
    });
    open("/?lang=en");
    await heading("Tables");
    await waitFor(() =>
      expect(server.sent("PATCH /api/me")).toEqual([{ locale: "en" }]),
    );
  });

  test("a language asked for in the address stays after the move to sign in", async () => {
    const me = person({ locale: "en" });
    fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/login": { user: me },
      "GET /api/site": SITE,
      "GET /api/tables": { tables: [] },
      "PATCH /api/me": { user: { ...me, locale: "fa" } },
    });
    open("/?lang=fa");
    await heading("ورود");
    expect(window.location.search).toBe("");
    await type("نشانی ایمیل", "sara@example.com");
    await type("رمز عبور", "long enough");
    await press("ورود");
    await heading("میزها");
  });

  test("the language button saves the new language to the account", async () => {
    const me = person();
    const server = fakeServer({
      ...signedIn(me),
      "PATCH /api/me": { user: { ...me, locale: "fa" } },
    });
    open("/");
    await heading("Tables");
    await press("فارسی");
    await waitFor(() =>
      expect(server.sent("PATCH /api/me")).toEqual([{ locale: "fa" }]),
    );
  });
});

test("my name opens my account, with sign out", async () => {
  const server = fakeServer({
    ...signedIn(person()),
    "POST /api/auth/logout": {},
  });
  open("/");
  await heading("Tables");
  await press("Your account: Sara");
  const sheet = within(screen.getByRole("dialog", { name: "Your account" }));
  expect(sheet.getByText("sara@example.com")).toBeTruthy();
  expect(sheet.getByText(/Member/)).toBeTruthy();
  expect(sheet.queryByRole("link", { name: "Admin settings" })).toBeNull();
  await userEvent.click(sheet.getByRole("button", { name: "Sign out" }));
  await heading("Sign in");
  expect(server.sent("POST /api/auth/logout")).toHaveLength(1);
});

describe("the admin settings", () => {
  const boss = person({ role: "admin" });
  const adminAnswers = {
    "GET /api/admin/settings": { currency: "EUR", inviteLimit: 5 },
    "GET /api/admin/members": { members: [] },
  };

  test("only the admin has the way to them, from the account sheet", async () => {
    fakeServer({ ...signedIn(boss), ...adminAnswers });
    open("/");
    await heading("Tables");
    await press("Your account: Sara");
    await userEvent.click(screen.getByRole("link", { name: "Admin settings" }));
    await heading("Admin settings");
    expect(path()).toBe("/admin");
  });

  test("a member who types the address lands in the lobby", async () => {
    fakeServer(signedIn(person()));
    open("/admin");
    await heading("Tables");
    expect(path()).toBe("/");
  });

  test("a new currency is saved, and the site shows money in it", async () => {
    const server = fakeServer({
      ...signedIn(boss, [table()]),
      ...adminAnswers,
      "PATCH /api/admin/settings": { currency: "USD", inviteLimit: 5 },
    });
    open("/admin");
    await heading("Admin settings");
    await press("Dollar");
    server.set("GET /api/site", {
      ...SITE,
      currency: { code: "USD", decimals: 2 },
    });
    await press("Save");
    await screen.findByText("Saved.");
    expect(server.sent("PATCH /api/admin/settings")).toEqual([
      { currency: "USD" },
    ]);
    await userEvent.click(screen.getByRole("link", { name: "Charbarg" }));
    await heading("Tables");
    expect(await screen.findByText("Stake $10")).toBeTruthy();
  });
});

describe("what the server cannot tell yet", () => {
  test("who owes whom says that nothing is owed, with no made-up people", async () => {
    fakeServer(signedIn(person(), [table()]));
    open("/");
    await heading("Tables");
    const ledger = within(
      screen
        .getByRole("heading", { name: "Who owes whom" })
        .closest("section")!,
    );
    expect(ledger.getByText("Nobody owes anything yet.")).toBeTruthy();
    expect(ledger.queryByRole("listitem")).toBeNull();
    expect(ledger.queryByRole("button")).toBeNull();
  });

  test("the stats page shows zeros and no games, with no made-up people", async () => {
    fakeServer(signedIn(person(), []));
    open("/stats");
    await heading("Your numbers");
    const summary = document.querySelector(".stats-summary")!;
    expect(summary.textContent).toBe(
      "0matches played0won (0%)€0won and lost, in total",
    );
    expect(screen.getByText("You have not finished a game yet.")).toBeTruthy();
    expect(screen.getByText("Nobody has finished a game yet.")).toBeTruthy();
    expect(screen.getByText("Your finished games show here.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "See all games" })).toBeNull();
  });
});

describe("the lobby", () => {
  test("keeps a socket open and shows what the server sends, with no asking", async () => {
    const server = fakeServer(signedIn(person(), []));
    open("/");
    await heading("Tables");
    expect(screen.getByText("No table is open yet.")).toBeTruthy();
    // The list comes over the socket: the page never asks for it.
    expect(server.sent("GET /api/tables")).toHaveLength(0);

    act(() =>
      server.tell("/api/lobby/ws", { type: "tables", tables: [table()] }),
    );
    expect(screen.getByRole("heading", { name: "Evening Hokm" })).toBeTruthy();

    // A lost connection keeps the list on the page.
    act(() => FakeSocket.to("/api/lobby/ws")!.drop());
    expect(screen.getByRole("heading", { name: "Evening Hokm" })).toBeTruthy();
  });

  test("sit down asks the server and goes to the table", async () => {
    const seated = table({ you: { ...table().you, seat: 1, canSit: false } });
    const server = fakeServer({
      ...signedIn(person(), [table()]),
      "POST /api/tables/t9/sit": { table: seated },
      "GET /api/tables/t9": { table: seated },
    });
    open("/");
    await heading("Tables");
    await press("Sit down");
    await heading("Evening Hokm");
    expect(path()).toBe("/tables/t9");
    expect(server.sent("POST /api/tables/t9/sit")).toEqual([{}]);
    expect(
      screen.getByRole("button", { name: "Leave the table" }),
    ).toBeTruthy();
  });

  test("a refused seat says why", async () => {
    fakeServer({
      ...signedIn(person(), [table()]),
      "POST /api/tables/t9/sit": { refuse: "table_full" },
    });
    open("/");
    await heading("Tables");
    await press("Sit down");
    expect(
      await screen.findByText("No seat is free at this table."),
    ).toBeTruthy();
    expect(path()).toBe("/");
  });

  test("a new table is sent to the server, and a refusal shows in the form", async () => {
    const mine = table({ id: "t10", name: "Sara’s table" });
    const server = fakeServer({
      ...signedIn(person(), []),
      "POST /api/tables": { refuse: "already_seated" },
      "GET /api/tables/t10": { table: mine },
    });
    open("/");
    await heading("Tables");
    await press("New table");
    const form = within(screen.getByRole("dialog", { name: "New table" }));
    // Only the games this server hosts can be chosen.
    expect(form.getByRole("button", { name: "Hokm" })).toBeTruthy();
    expect(form.queryByRole("button", { name: "Poker" })).toBeNull();
    await userEvent.click(form.getByRole("button", { name: "Open the table" }));
    expect(
      await form.findByText("You sit at another table. Leave it first."),
    ).toBeTruthy();

    server.set("POST /api/tables", { table: mine });
    await userEvent.click(form.getByRole("button", { name: "Open the table" }));
    await heading("Sara’s table");
    expect(path()).toBe("/tables/t10");
    expect(server.sent("POST /api/tables")[1]).toMatchObject({
      game: "hokm",
      name: "Sara’s table",
      stake: 1000,
    });
  });

  test("an invite to the site goes out in my language, and a refusal says why", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "POST /api/invites": { refuse: "already_member" },
    });
    open("/");
    await heading("Tables");
    const panel = within(
      screen
        .getByRole("heading", { name: "Invite a friend" })
        .closest("section")!,
    );
    await userEvent.type(
      panel.getByLabelText("Email address"),
      "kian@example.com",
    );
    await userEvent.click(panel.getByRole("button", { name: "Send invite" }));
    expect(
      await panel.findByText("This person is a member already."),
    ).toBeTruthy();
    expect(server.sent("POST /api/invites")).toEqual([
      { email: "kian@example.com", locale: "en" },
    ]);
    // The address stays in the box, so it can be corrected.
    expect(
      (panel.getByLabelText("Email address") as HTMLInputElement).value,
    ).toBe("kian@example.com");
  });

  test("an invite to my table goes to that table", async () => {
    const mine = table({
      you: {
        seat: 0,
        isHost: true,
        canSit: false,
        canStart: false,
        canInvite: true,
        left: null,
      },
    });
    const server = fakeServer({
      ...signedIn(person(), [mine]),
      "POST /api/tables/t9/invites": {},
    });
    open("/");
    await heading("Tables");
    const panel = within(
      screen
        .getByRole("heading", { name: "Invite a friend" })
        .closest("section")!,
    );
    await userEvent.click(panel.getByRole("button", { name: "My Hokm table" }));
    await userEvent.type(
      panel.getByLabelText("Email address"),
      "kian@example.com",
    );
    await userEvent.click(panel.getByRole("button", { name: "Send invite" }));
    expect(
      await panel.findByText("Invite sent to kian@example.com"),
    ).toBeTruthy();
    expect(server.sent("POST /api/tables/t9/invites")).toEqual([
      { email: "kian@example.com", locale: "en" },
    ]);
  });
});

describe("a table", () => {
  const seated = table({ you: { ...table().you, seat: 1, canSit: false } });

  test("leaving gives up the seat and goes back to the lobby", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: seated },
      "POST /api/tables/t9/leave": {},
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    expect(screen.getByText("Waiting for 3 more players")).toBeTruthy();
    await press("Leave the table");
    // The question says what leaving means. Only the yes leaves.
    const question = within(
      screen.getByRole("dialog", { name: "Leave the table?" }),
    );
    expect(question.getByText("Your seat becomes free")).toBeTruthy();
    await userEvent.click(
      question.getByRole("button", { name: "Leave the table" }),
    );
    await heading("Tables");
    expect(server.sent("POST /api/tables/t9/leave")).toHaveLength(1);
    expect(screen.getByText("You left the table.")).toBeTruthy();
  });

  test("the table page keeps a socket open and follows the table", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: seated },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    expect(server.sent("GET /api/tables/t9")).toHaveLength(0);
    const full = table({
      ...seated,
      seats: seated.seats.map((seat) =>
        seat.kind === "empty"
          ? { kind: "bot", standsInFor: null, chips: null }
          : seat,
      ),
    });
    act(() => server.tell("/api/tables/t9/ws", { type: "table", table: full }));
    expect(screen.getByText("Everyone is here")).toBeTruthy();
  });

  test("a table that closes leads back to the lobby", async () => {
    fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: seated },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    act(() => FakeSocket.to("/api/tables/t9/ws")!.drop(4410));
    await heading("Tables");
    expect(screen.getByText("This table is not there any more.")).toBeTruthy();
  });

  test("a table that is gone leads back to the lobby", async () => {
    fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { refuse: "not_found", status: 404 },
    });
    open("/tables/t9");
    await heading("Tables");
    expect(screen.getByText("This table is not there any more.")).toBeTruthy();
  });
});

describe("a game at the table", () => {
  // I sit at seat 0 of a full table. The sample game is seen from seat 0.
  const seat = (name: string) =>
    ({
      kind: "person",
      user: { id: `u-${name}`, name },
      guest: false,
      connected: true,
      keptUntil: null,
      chips: null,
    }) as const;
  const full = table({
    status: "playing",
    seats: [seat("Sara"), seat("Babak"), seat("Shirin"), seat("Mina")],
    you: { ...table().you, seat: 0, canSit: false },
  });
  const step = (seq: number, state = sampleHokmState()) =>
    sampleMessage({ id: "g1", state, seq, events: [], now: Date.now() }, null);
  const SOCKET = "/api/tables/t9/ws";

  async function openTable(tableInfo = full) {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: tableInfo },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    return server;
  }

  test("a card I play goes out as an action that answers the newest step", async () => {
    const server = await openTable();
    act(() => server.tell(SOCKET, step(4)));
    await userEvent.click(screen.getByRole("button", { name: "A Clubs" }));
    expect(FakeSocket.to(SOCKET)!.sent).toEqual([
      {
        type: "action",
        id: "a1",
        gameId: "g1",
        seq: 4,
        action: { type: "playCard", card: "AC" },
      },
    ]);
  });

  test("a refusal of the server is told, a late action is not", async () => {
    const server = await openTable();
    act(() => server.tell(SOCKET, step(4)));
    const refuse = (code: string) =>
      act(() =>
        server.tell(SOCKET, {
          type: "error",
          code,
          message: "",
          replyTo: "a1",
        }),
      );
    refuse("stale_action");
    expect(screen.queryByText("The game moved on. Try again.")).toBeNull();
    refuse("illegal_action");
    expect(screen.getByText("The rules do not allow this now.")).toBeTruthy();
  });

  test("with no connection no card can be played, and a chat line is not lost in silence", async () => {
    const server = await openTable();
    act(() => server.tell(SOCKET, step(4)));
    act(() => FakeSocket.to(SOCKET)!.drop());
    expect(
      screen
        .getByRole("button", { name: "A Clubs" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    await userEvent.type(
      screen.getByPlaceholderText("Write a message"),
      "Hello{Enter}",
    );
    expect(
      screen.getByText(
        "No connection to the site. Check your internet and try again.",
      ),
    ).toBeTruthy();
  });

  test("chat and reactions go over the socket, and what comes in shows", async () => {
    const server = await openTable();
    await userEvent.type(
      screen.getByPlaceholderText("Write a message"),
      "Good luck{Enter}",
    );
    await userEvent.click(screen.getByRole("button", { name: "Wow" }));
    expect(FakeSocket.to(SOCKET)!.sent).toEqual([
      { type: "chat", text: "Good luck" },
      { type: "reaction", reaction: "wow" },
    ]);
    act(() =>
      server.tell(SOCKET, {
        type: "chat",
        message: {
          id: "c1",
          from: { id: "u-Babak", name: "Babak" },
          text: "You too",
          at: 1,
        },
      }),
    );
    expect(screen.getByText("You too")).toBeTruthy();
  });

  test("the host starts the game with a call", async () => {
    const waiting = table({
      seats: full.seats,
      you: { ...full.you, isHost: true, canStart: true },
    });
    const server = await openTable(waiting);
    server.set("POST /api/tables/t9/start", {});
    await press("Start the game");
    await waitFor(() =>
      expect(server.sent("POST /api/tables/t9/start")).toHaveLength(1),
    );
  });

  test("when a player left, the page asks the server who, and shows it", async () => {
    const server = await openTable();
    server.set("GET /api/games/g1/accounts", {
      gameId: "g1",
      game: "hokm",
      tableName: "Evening Hokm",
      stake: 1000,
      reason: "player_left",
      leftBy: { id: "u-Mina", name: "Mina", guest: false },
      lines: [
        {
          from: { id: "u-Mina", name: "Mina", guest: false },
          to: { id: "u-sara", name: "Sara", guest: false },
          amount: 1000,
        },
      ],
    });
    act(() => server.tell(SOCKET, step(4)));
    act(() =>
      server.tell(SOCKET, {
        type: "gameOver",
        gameId: "g1",
        reason: "player_left",
        result: null,
      }),
    );
    await heading("Mina left the table");
    expect(screen.getByText("Mina owes you")).toBeTruthy();
    await press("Stay and wait for a player");
    expect(screen.getByText("Before the game")).toBeTruthy();
  });

  test("a hand that ends at a table of hands asks nothing about who owes whom", async () => {
    const server = await openTable(table({ ...full, game: "poker" }));
    act(() =>
      server.tell(SOCKET, {
        type: "gameOver",
        gameId: "g1",
        reason: "finished",
        result: null,
      }),
    );
    // Give a call the time to go out, if the page made one.
    await new Promise((done) => setTimeout(done, 20));
    expect(server.sent("GET /api/games/g1/accounts")).toEqual([]);
  });

  test("a lost connection shows on the table, and goes when it is back", async () => {
    const server = await openTable();
    act(() => server.tell(SOCKET, step(4)));
    act(() => FakeSocket.to(SOCKET)!.drop());
    expect(screen.getByText("Connection lost")).toBeTruthy();
    // The page connects again by itself after half a second.
    await waitFor(() =>
      expect(screen.queryByText("Connection lost")).toBeNull(),
    );
    expect(await screen.findByText("You are back")).toBeTruthy();
  });

  test("after the match, another match leads back to the table before a game", async () => {
    const server = await openTable();
    server.set("GET /api/games/g1/accounts", {
      gameId: "g1",
      game: "hokm",
      tableName: "Evening Hokm",
      stake: 1000,
      reason: "finished",
      leftBy: null,
      lines: [
        {
          from: { id: "u-Babak", name: "Babak", guest: false },
          to: { id: "u-sara", name: "Sara", guest: false },
          amount: 1000,
        },
      ],
    });
    const done = {
      ...step(30),
      view: {
        ...step(30).view,
        phase: "finished" as const,
        turn: null,
        legalActions: [],
        result: { winner: 0 as const, score: [7, 5] as [number, number] },
      },
    };
    act(() => server.tell(SOCKET, done));
    act(() =>
      server.tell(SOCKET, {
        type: "gameOver",
        gameId: "g1",
        reason: "finished",
        result: done.view.result,
      }),
    );
    expect(
      screen.getByRole("heading", { name: "Your team won the match" }),
    ).toBeTruthy();
    // The slip of the game comes from the server.
    expect(await screen.findByText("Babak owes you")).toBeTruthy();
    expect(screen.getByText(/Added to the accounts/)).toBeTruthy();
    await press("Play another match");
    expect(screen.getByText("Before the game")).toBeTruthy();
  });
});

describe("links from emails", () => {
  const TOKEN = "a-secret-of-the-server-0123456789";
  const RESET_CHECK = {
    email: "sara@example.com",
    expiresAt: 1_800_000_000_000,
  };

  test("a good invite link makes the account in the language of the page", async () => {
    const me = person({ name: "Sina", email: "sina@example.com" });
    const server = fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/invite/check": {
        email: "sina@example.com",
        invitedBy: "Shirin",
      },
      "POST /api/auth/signup": { user: me },
      "GET /api/site": SITE,
      "GET /api/tables": { tables: [] },
    });
    open(`/join/${TOKEN}`);
    await heading("Create your account");
    await type("Your name", "Sina");
    await type("Password", "long enough");
    await press("Create account");
    await heading("Tables");
    expect(server.sent("POST /api/auth/signup")).toEqual([
      { token: TOKEN, name: "Sina", password: "long enough", locale: "en" },
    ]);
    expect(screen.getByText("Welcome to Charbarg.")).toBeTruthy();
  });

  test("an invite link that was used shows that it does not work", async () => {
    fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/invite/check": { refuse: "invalid_token", status: 400 },
    });
    open(`/join/${TOKEN}`);
    await heading("This link does not work");
    expect(
      screen.getByText("It may be incomplete, too old, or used before."),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Have an account? Sign in" })
        .getAttribute("href"),
    ).toBe("/signin");
  });

  test("a guest link leads to the table of the invite", async () => {
    const guest = person({
      name: "Sina",
      role: "guest",
      email: null,
      guestTableId: "t9",
    });
    const server = fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/guest/check": {
        email: "sina@example.com",
        table: table(),
        invitedBy: "Omid",
      },
      "POST /api/auth/guest": { user: guest },
      "GET /api/site": SITE,
      "GET /api/tables/t9": { table: table() },
    });
    open(`/guest/${TOKEN}`);
    await heading("Join the table as a guest");
    await type("Your name", "Sina");
    await press("Sit down at the table");
    await waitFor(() => expect(path()).toBe("/tables/t9"));
    await heading("Evening Hokm");
    expect(server.sent("POST /api/auth/guest")).toEqual([
      { token: TOKEN, name: "Sina", locale: "en" },
    ]);
  });

  test("a new password leads to sign in, with the news that it is saved", async () => {
    const server = fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/password/reset/check": RESET_CHECK,
      "POST /api/auth/password/reset": {},
    });
    open(`/reset-password/${TOKEN}`);
    await heading("Set a new password");
    expect(screen.getByText(/^For/).textContent).toBe("For sara@example.com");
    await type("New password", "long enough");
    await type("New password, once more", "long enough");
    await press("Save the new password");
    await heading("Sign in");
    expect(screen.getByText("Your new password is saved")).toBeTruthy();
    expect(server.sent("POST /api/auth/password/reset/check")).toEqual([
      { token: TOKEN },
    ]);
    expect(server.sent("POST /api/auth/password/reset")).toEqual([
      { token: TOKEN, password: "long enough" },
    ]);
  });

  test("a reset link that is too old shows at once that it does not work", async () => {
    fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/password/reset/check": {
        refuse: "invalid_token",
        status: 400,
      },
    });
    open(`/reset-password/${TOKEN}`);
    await heading("This link does not work");
    expect(screen.queryByLabelText("New password")).toBeNull();
    await userEvent.click(
      screen.getByRole("link", { name: "Send a new link" }),
    );
    await heading("Reset your password");
  });

  test("a reset link that stops working before the save shows the same page", async () => {
    fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/password/reset/check": RESET_CHECK,
      "POST /api/auth/password/reset": { refuse: "invalid_token", status: 400 },
    });
    open(`/reset-password/${TOKEN}`);
    await heading("Set a new password");
    await type("New password", "long enough");
    await type("New password, once more", "long enough");
    await press("Save the new password");
    await heading("This link does not work");
  });

  test("asking for a reset link shows: check your email", async () => {
    const server = fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/password/forgot": {},
    });
    open("/forgot-password");
    await heading("Reset your password");
    await type("Email address", "sara@example.com");
    await press("Send the link");
    await heading("Check your email");
    expect(server.sent("POST /api/auth/password/forgot")).toEqual([
      { email: "sara@example.com" },
    ]);
  });

  test("the email typed on the sign-in page goes along to the forgot page", async () => {
    const server = fakeServer({
      "GET /api/session": { user: null },
      "POST /api/auth/password/forgot": {},
    });
    open("/signin");
    await heading("Sign in");
    await type("Email address", "sara@example.com");
    await userEvent.click(
      screen.getByRole("link", { name: "Forgot your password?" }),
    );
    await heading("Reset your password");
    await press("Send the link");
    await heading("Check your email");
    expect(server.sent("POST /api/auth/password/forgot")).toEqual([
      { email: "sara@example.com" },
    ]);
  });
});
