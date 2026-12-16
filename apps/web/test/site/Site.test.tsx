import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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
import { FIRST_WORD_LIMIT_MS } from "../../src/api/socket.ts";

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(<App />);
}
const path = () => window.location.pathname;
const search = () => window.location.search;
const heading = (name: string) => screen.findByRole("heading", { name });
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const type = (label: string, text: string) =>
  userEvent.type(screen.getByLabelText(label), text);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("who may see what", () => {
  test("a person who is not signed in lands on sign in, and comes back to the page they wanted", async () => {
    const me = person();
    const server = fakeServer({
      ...signedIn(me, []),
      "GET /api/session": { user: null },
      "POST /api/auth/login": { user: me },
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

  /** A guest sits at a table, leaves it, and reads the goodbye page. */
  async function guestOnGoodbyePage(routes: Record<string, unknown> = {}) {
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
      ...routes,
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
    return server;
  }

  test("a guest who leaves the table lands on the goodbye page, with what is kept", async () => {
    const server = await guestOnGoodbyePage();
    // The table may close a moment after the guest left, and the login
    // of the guest ends with it. The goodbye page must stay: its socket
    // is closed, so it hears nothing of that.
    expect(FakeSocket.to("/api/tables/t9/ws")).toBeUndefined();
    await new Promise((done) => setTimeout(done, 50));
    expect(
      screen.getByRole("heading", { name: "Thanks for playing" }),
    ).toBeTruthy();
    expect(screen.getByText("You left the table.")).toBeTruthy();
    expect(screen.getByText("You owe Omid")).toBeTruthy();
    expect(screen.getByText("Host: Omid")).toBeTruthy();

    // The login of the guest may be over by now. A call that hears "not
    // logged in" is no reason to leave this page: here the language
    // button, which tells the account.
    server.set("PATCH /api/me", { refuse: "unauthorized", status: 401 });
    await press("فارسی");
    await heading("ممنون که بازی کردید");
    await waitFor(() => expect(server.sent("PATCH /api/me")).toHaveLength(1));
    await press("English");
    await heading("Thanks for playing");

    // The guest asks the host for an invite. The mail could not be sent:
    // the page says so, and the guest may try again.
    server.set("POST /api/auth/guest/ask", {
      refuse: "mail_failed",
      status: 502,
    });
    const ask = screen.getByRole("button", { name: "Ask Omid for an invite" });
    await userEvent.click(ask);
    expect(
      await screen.findByText(
        "The email could not be sent. Try again in a moment.",
      ),
    ).toBeTruthy();
    expect(ask.getAttribute("aria-disabled")).toBeNull();
    // Now it works: one line says so, and once is enough.
    server.set("POST /api/auth/guest/ask", { sent: true });
    await userEvent.click(ask);
    expect(
      await screen.findByText("Omid got your request by email."),
    ).toBeTruthy();
    expect(ask.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(ask);
    expect(server.sent("POST /api/auth/guest/ask")).toHaveLength(2);

    // The way to an account ends the visit as a guest first.
    await press("Have an account? Sign in");
    await waitFor(() =>
      expect(server.sent("POST /api/auth/logout")).toHaveLength(1),
    );
  });

  test("the lobby opens the invite form with the address of a guest who asked, also after a sign-in on the way", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/session": { user: null },
      "POST /api/auth/login": { user: person() },
      "POST /api/invites": {
        invite: {
          id: "i1",
          kind: "site",
          email: "sina@example.com",
          table: null,
          status: "waiting",
          sentAt: 1,
          expiresAt: 2,
        },
      },
    });
    // The link of the email, in a browser that is not signed in.
    open("/?invite=sina%40example.com");
    await heading("Sign in");
    await type("Email address", "sara@example.com");
    await type("Password", "long enough");
    await press("Sign in");

    const form = within(
      await screen.findByRole("dialog", { name: "Invite a friend" }),
    );
    const box = form.getByLabelText("Email address") as HTMLInputElement;
    expect(box.value).toBe("sina@example.com");
    await userEvent.click(form.getByRole("button", { name: "Send invite" }));
    await waitFor(() =>
      expect(server.sent("POST /api/invites")).toEqual([
        { email: "sina@example.com", locale: "en" },
      ]),
    );
    // Closed, the address of the page forgets the guest: a reload does
    // not open the form again.
    await userEvent.click(
      within(screen.getByRole("dialog", { name: "Invite a friend" })).getByRole(
        "button",
        { name: "Close" },
      ),
    );
    await waitFor(() => expect(search()).toBe(""));
  });

  test("a guest who asks the host again within a day reads that the host has the request, and after that day that asking is over", async () => {
    await guestOnGoodbyePage({ "POST /api/auth/guest/ask": { sent: false } });
    const ask = screen.getByRole("button", { name: "Ask Omid for an invite" });
    await userEvent.click(ask);
    expect(
      await screen.findByText("You asked already. Omid has your request."),
    ).toBeTruthy();
    expect(ask.getAttribute("aria-disabled")).toBe("true");
    cleanup();

    await guestOnGoodbyePage({
      "POST /api/auth/guest/ask": { refuse: "unauthorized", status: 401 },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Ask Omid for an invite" }),
    );
    expect(
      await screen.findByText(
        "This can no longer be asked from here. Ask Omid yourself.",
      ),
    ).toBeTruthy();
    // The page stays.
    expect(
      screen.getByRole("heading", { name: "Thanks for playing" }),
    ).toBeTruthy();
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

  test("open in too many other tabs: the lobby says so, stays quiet, and one button takes it back", async () => {
    fakeServer(signedIn(person(), [table()]));
    open("/");
    await heading("Tables");
    const sockets = () =>
      FakeSocket.all.filter((socket) => socket.path === "/api/lobby/ws").length;
    const before = sockets();
    act(() => FakeSocket.to("/api/lobby/ws")!.drop(4409));
    await heading("Charbarg is open in other tabs");
    expect(
      screen.getByText(/Only 5 can be open at the same time/),
    ).toBeTruthy();
    await new Promise((done) => setTimeout(done, 1200));
    expect(sockets()).toBe(before);
    await press("Use this page");
    await heading("Tables");
    expect(sockets()).toBe(before + 1);
  });

  test("when the table where a bot played for me is gone, the lobby reads who owes whom again", async () => {
    // I left a match, and a bot plays in my seat. The bots finish the
    // match without me, and the table closes.
    const mine = table({
      status: "playing",
      seats: table().seats.map((seat, at) =>
        at === 0
          ? {
              kind: "bot",
              standsInFor: { id: "u-sara", name: "Sara" },
              chips: null,
            }
          : seat,
      ),
    });
    const server = fakeServer(signedIn(person(), [mine]));
    open("/");
    await heading("Tables");
    await screen.findAllByText(
      "A bot plays in your seat. The result still counts for you.",
    );
    expect(server.sent("GET /api/accounts")).toHaveLength(1);
    act(() => server.tell("/api/lobby/ws", { type: "tables", tables: [] }));
    await waitFor(() =>
      expect(server.sent("GET /api/accounts")).toHaveLength(2),
    );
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

describe("the invites of one member, for the admin", () => {
  const boss = person({ role: "admin" });
  const member = (
    own: number | null,
    used: number,
    renewedAt: number | null,
  ) => {
    const limit = own ?? 5;
    return {
      id: "u-mina",
      name: "Mina",
      email: "mina@example.com",
      role: "member",
      joinedAt: 1,
      invitedBy: { id: boss.id, name: boss.name },
      allowance: {
        limit,
        own,
        used,
        left: Math.max(0, limit - used),
        renewedAt,
      },
      invitesUsed: used,
    };
  };

  test("a number of their own and a renewal go to the server, and the list follows what it answers", async () => {
    const server = fakeServer({
      ...signedIn(boss),
      "GET /api/admin/settings": { currency: "EUR", inviteLimit: 5 },
      "GET /api/admin/members": { members: [member(null, 2, null)] },
    });
    open("/admin");
    await heading("Admin settings");
    await press("Invites of Mina: 3 of 5");
    const sheet = within(
      screen.getByRole("dialog", { name: "Invites of Mina" }),
    );

    // Her own number: 5, one less, saved.
    server.set("PATCH /api/admin/members/u-mina", () => {
      server.set("GET /api/admin/members", {
        members: [member(4, 2, null)],
      });
      return { member: member(4, 2, null) };
    });
    await userEvent.click(
      sheet.getByRole("button", { name: "Their own number" }),
    );
    await userEvent.click(sheet.getByRole("button", { name: "One less" }));
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    await sheet.findByText("Saved.");
    expect(server.sent("PATCH /api/admin/members/u-mina")).toEqual([
      { inviteLimit: 4 },
    ]);
    expect(sheet.getByText("4 · their own number")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Invites of Mina: 2 of 4" }),
    ).toBeTruthy();

    // Renew: the count starts again, the number stays.
    server.set("POST /api/admin/members/u-mina/invites/renew", () => {
      server.set("GET /api/admin/members", { members: [member(4, 0, 9)] });
      return { member: member(4, 0, 9) };
    });
    await userEvent.click(sheet.getByRole("button", { name: "Renew invites" }));
    expect(await sheet.findByText("Renewed. Mina has 4 left.")).toBeTruthy();
    expect(
      server.sent("POST /api/admin/members/u-mina/invites/renew"),
    ).toHaveLength(1);

    // The server says no: the reason stands in the sheet.
    server.set("PATCH /api/admin/members/u-mina", {
      refuse: "forbidden",
      status: 403,
    });
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(
      await sheet.findByText("You are not allowed to do this."),
    ).toBeTruthy();
  });
});

describe("a live connection that does not come", () => {
  /** The sockets of the page hang: the browser waits and says nothing. */
  const hang = () => {
    FakeSocket.onCreate = null;
  };
  /** The time limit of a new connection runs out. */
  const waitOutTheLimit = () =>
    act(async () => {
      vi.advanceTimersByTime(FIRST_WORD_LIMIT_MS);
    });
  const waits = () =>
    screen.queryByText("Loading…")?.getAttribute("role") === "status";

  test("the lobby shows the tables from a plain call while its socket hangs, and follows the socket when it comes", async () => {
    const server = fakeServer(signedIn(person(), [table()]));
    hang();
    open("/");
    await heading("Tables");
    expect(screen.getByRole("heading", { name: "Evening Hokm" })).toBeTruthy();
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0]!.readyState).toBe(FakeSocket.CONNECTING);

    // The socket comes after all, and what it sends wins.
    act(() => {
      FakeSocket.all[0]!.open();
      FakeSocket.all[0]!.message({ type: "tables", tables: [] });
    });
    expect(screen.queryByRole("heading", { name: "Evening Hokm" })).toBeNull();
    expect(screen.getByText("You are not seated at a table.")).toBeTruthy();
    expect(server.sent("GET /api/tables")).toHaveLength(1);
  });

  test("the lobby is never blank: it says that it waits, then that the site cannot be reached, with a way to try again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Neither the socket nor the plain call brings the list.
    let answer: (tables: unknown) => void = () => {};
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables": () =>
        new Promise((done) => {
          answer = (tables) => done({ tables });
        }),
    });
    hang();
    open("/");
    // At once: the bars of the site, and one line under them.
    await screen.findAllByRole("link", { name: "Stats" });
    expect(waits()).toBe(true);
    expect(screen.queryByRole("heading", { name: "Tables" })).toBeNull();

    await waitOutTheLimit();
    await heading("The site cannot be reached");
    expect(waits()).toBe(false);
    // The page tries again by itself, and the person can do it too:
    // the socket is made again, and the list is asked for again.
    const before = FakeSocket.all.length;
    const asked = server.sent("GET /api/tables").length;
    await press("Try again");
    expect(FakeSocket.all.length).toBe(before + 1);
    expect(server.sent("GET /api/tables").length).toBe(asked + 1);
    expect(
      screen.getByText("Still no answer. Wait a little and try again."),
    ).toBeTruthy();

    // This time the plain call answers: the lobby is there.
    await act(async () => answer([table()]));
    await heading("Tables");
    expect(screen.getByRole("heading", { name: "Evening Hokm" })).toBeTruthy();
  });

  test("the page of a table is never blank: it waits, says that the site cannot be reached, and shows the table when the next try works", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fakeServer({
      ...signedIn(person(), [table()]),
      "GET /api/tables/t9": { table: table() },
    });
    const answers = FakeSocket.onCreate!;
    hang();
    open("/tables/t9");
    await waitFor(() => expect(waits()).toBe(true));
    expect(screen.queryByRole("heading", { name: "Evening Hokm" })).toBeNull();

    await waitOutTheLimit();
    await heading("The site cannot be reached");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();

    // The server answers the next socket.
    FakeSocket.onCreate = answers;
    await press("Try again");
    await heading("Evening Hokm");
    expect(
      screen.queryByRole("heading", { name: "The site cannot be reached" }),
    ).toBeNull();
  });
});

describe("my account", () => {
  test("the account sheet leads to the page, a new name goes to the account and shows in the bar", async () => {
    const me = person();
    const server = fakeServer({
      ...signedIn(me, []),
      "GET /api/me/logins": { others: 2 },
      "PATCH /api/me": (body: unknown) => ({
        user: { ...me, ...(body as { name: string }) },
      }),
    });
    open("/");
    await heading("Tables");
    await userEvent.click(screen.getByRole("button", { name: /Sara/ }));
    const sheet = within(
      await screen.findByRole("dialog", { name: "Your account" }),
    );
    await userEvent.click(sheet.getByRole("link", { name: "My account" }));
    await heading("My account");
    expect(path()).toBe("/account");

    const name = screen.getByLabelText("Your name");
    await userEvent.clear(name);
    await userEvent.type(name, "Sarah");
    await press("Change name");
    expect(await screen.findByText("Your name is changed.")).toBeTruthy();
    expect(server.sent("PATCH /api/me")).toEqual([{ name: "Sarah" }]);
    // The bar has the new name: the session took it.
    expect(screen.getByRole("button", { name: /Sarah/ })).toBeTruthy();
  });

  test("a switch shows at once, is saved alone, and goes back with a word when the save fails", async () => {
    const me = person();
    let account = { ...me };
    // The server answers when the test lets it, and can refuse.
    let answer: (refuse: boolean) => void = () => {};
    const server = fakeServer({
      ...signedIn(me, []),
      "GET /api/me/logins": { others: 0 },
      "PATCH /api/me": (body: unknown) =>
        new Promise((done) => {
          answer = (refuse) => {
            if (refuse) return done({ refuse: "bad_request", status: 400 });
            const changes = (body as { preferences: object }).preferences;
            account = {
              ...account,
              preferences: { ...account.preferences, ...changes },
            };
            done({ user: account });
          };
        }),
    });
    open("/account");
    await heading("My account");
    const isOn = (name: string) =>
      within(screen.getByRole("group", { name }))
        .getByRole("button", { name: "On" })
        .getAttribute("aria-pressed") === "true";
    const choose = (name: string, value: string) =>
      userEvent.click(
        within(screen.getByRole("group", { name })).getByRole("button", {
          name: value,
        }),
      );
    /** Is this layout of my hand the chosen one? */
    const isLayout = (name: string) =>
      within(screen.getByRole("group", { name: "My cards" }))
        .getByRole("button", { name })
        .getAttribute("aria-pressed") === "true";
    expect([isOn("Auto-play"), isLayout("Two rows")]).toEqual([false, true]);

    // Both change at once on the page. The saves go out one by one.
    await choose("Auto-play", "On");
    await choose("My cards", "Fan");
    expect([isOn("Auto-play"), isLayout("Fan")]).toEqual([true, true]);
    expect(server.sent("PATCH /api/me")).toEqual([
      { preferences: { autoPlay: true } },
    ]);
    await act(async () => answer(false));
    await waitFor(() =>
      expect(server.sent("PATCH /api/me")).toEqual([
        { preferences: { autoPlay: true } },
        { preferences: { handLayout: "fan" } },
      ]),
    );
    // The answer to the first save does not undo the second change.
    expect([isOn("Auto-play"), isLayout("Fan")]).toEqual([true, true]);

    // The server refuses the second: that one goes back, with a word.
    await act(async () => answer(true));
    expect(await screen.findByText(/This was not saved/)).toBeTruthy();
    expect([isOn("Auto-play"), isLayout("Two rows")]).toEqual([true, true]);
  });

  test("a new password is sent with the current one, and the other devices are gone after it", async () => {
    let others = 2;
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/me/logins": () => ({ others }),
      "POST /api/me/password": () => {
        others = 0;
        return {};
      },
    });
    open("/account");
    await heading("My account");
    expect(
      await screen.findByText("You are signed in on 2 other devices."),
    ).toBeTruthy();
    await type("Current password", "old password");
    await type("New password", "new password");
    await press("Change password");
    expect(
      await screen.findByText(
        "Your password is changed. Your other devices are signed out.",
      ),
    ).toBeTruthy();
    expect(server.sent("POST /api/me/password")).toEqual([
      { currentPassword: "old password", newPassword: "new password" },
    ]);
    expect(
      await screen.findByText("You are signed in only here."),
    ).toBeTruthy();
  });

  test("sign out everywhere else ends the other logins, and a wrong current password keeps me signed in", async () => {
    let others = 3;
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/me/logins": () => ({ others }),
      "POST /api/me/logins/end-others": () => {
        others = 0;
        return { others };
      },
      "POST /api/me/password": { refuse: "wrong_password", status: 403 },
    });
    open("/account");
    await heading("My account");
    await userEvent.click(
      await screen.findByRole("button", { name: "Sign out everywhere else" }),
    );
    expect(
      await screen.findByText("Your other devices are signed out."),
    ).toBeTruthy();
    expect(server.sent("POST /api/me/logins/end-others")).toHaveLength(1);
    expect(screen.getByText("You are signed in only here.")).toBeTruthy();

    await type("Current password", "not it");
    await type("New password", "new password");
    await press("Change password");
    expect(
      await screen.findByText("The current password is not right."),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "My account" })).toBeTruthy();
    expect(path()).toBe("/account");
  });

  test("a guest has no account page, and changes their name at the table", async () => {
    const guest = person({
      name: "Sina",
      role: "guest",
      email: null,
      guestTableId: "t9",
    });
    // The guest has a seat: the line of a guest shows for a person who plays.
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
      "PATCH /api/me": { refuse: "name_taken", status: 409 },
    });
    open("/account");
    await heading("Evening Hokm");
    expect(path()).toBe("/tables/t9");

    await userEvent.click(
      screen.getAllByRole("button", { name: "Change my name" })[0]!,
    );
    const form = within(
      await screen.findByRole("dialog", { name: "Change my name" }),
    );
    const name = form.getByLabelText("Your name") as HTMLInputElement;
    expect(name.value).toBe("Sina");
    await userEvent.clear(name);
    await userEvent.type(name, "Omid");
    await userEvent.click(form.getByRole("button", { name: "Change name" }));
    expect((await form.findByRole("alert")).textContent).toBe(
      "This name is taken.",
    );

    server.set("PATCH /api/me", { user: { ...guest, name: "Sinbad" } });
    await userEvent.clear(name);
    await userEvent.type(name, "Sinbad");
    await userEvent.click(form.getByRole("button", { name: "Change name" }));
    expect(await screen.findByText("Your name is changed.")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Change my name" })).toBeNull();
    expect(server.sent("PATCH /api/me")).toEqual([
      { name: "Omid" },
      { name: "Sinbad" },
    ]);
  });
});

describe("the invites I sent", () => {
  const day = 24 * 60 * 60 * 1000;
  const invite = (
    email: string,
    kind: "site" | "guest",
    status: string,
    days: number,
  ) => ({
    id: email,
    kind,
    email,
    table: kind === "guest" ? "Evening Hokm" : null,
    status,
    sentAt: Date.now() - days * day,
    expiresAt: Date.now() - (days - 7) * day,
  });
  const panel = () =>
    within(
      screen
        .getByRole("heading", { name: "Invite a friend" })
        .closest("section")!,
    );
  const rows = () =>
    [...document.querySelectorAll(".invites li")].map((row) => row.textContent);

  test("one quiet line under the invite form, and the list only after a tap", async () => {
    let sent = [
      invite("parisa@example.com", "site", "waiting", 3),
      invite("nima@example.com", "guest", "played", 7),
      invite("kaveh@example.com", "site", "joined", 9),
      invite("omid@example.com", "site", "expired", 20),
      invite("mina@example.com", "guest", "revoked", 21),
    ];
    const answer = () => ({
      invites: sent,
      total: sent.length,
      counts: {
        site: sent.filter((one) => one.kind === "site").length,
        guest: sent.filter((one) => one.kind === "guest").length,
      },
      allowance: {
        limit: 5,
        own: null,
        used: sent.filter(
          (one) => one.kind === "site" && one.status !== "expired",
        ).length,
        left: Math.max(
          0,
          5 -
            sent.filter(
              (one) => one.kind === "site" && one.status !== "expired",
            ).length,
        ),
        renewedAt: null,
      },
      limit: 5,
      used: sent.filter(
        (one) => one.kind === "site" && one.status !== "expired",
      ).length,
    });
    const server = fakeServer({
      ...signedIn(person(), [table()]),
      "GET /api/invites": answer,
      "POST /api/invites": () => {
        sent = [invite("sina@example.com", "site", "waiting", 0), ...sent];
        return { invite: sent[0] };
      },
    });
    open("/");
    await heading("Tables");
    // A member has a limit: the line says how much of it is left.
    expect(await panel().findByText("3 of 5 site invites left")).toBeTruthy();
    // The list is not on the page until it is asked for.
    expect(screen.queryByRole("dialog", { name: "Your invites" })).toBeNull();
    expect(rows()).toEqual([]);

    await userEvent.click(
      panel().getByRole("button", { name: "Your invites" }),
    );
    const list = within(
      await screen.findByRole("dialog", { name: "Your invites" }),
    );
    expect(rows()).toEqual([
      "Pparisa@example.comTo the site · 3 days agoWaiting",
      "Nnima@example.comTo a table, as a guest · A week agoPlayed",
      "Kkaveh@example.comTo the site · 9 days agoJoined",
      "Oomid@example.comTo the site · 2 weeks agoExpired",
      "Mmina@example.comTo a table, as a guest · 3 weeks agoTaken back",
    ]);
    // Joined and played are the good news: turquoise. The rest is grey.
    expect(
      [...document.querySelectorAll(".invites__state")].map((state) =>
        state.classList.contains("is-ok"),
      ),
    ).toEqual([false, true, true, false, false]);
    expect(
      list.getByText("An invite leaves this list 30 days after it ended."),
    ).toBeTruthy();
    // It closes again.
    await userEvent.click(list.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Your invites" })).toBeNull();

    // A new invite counts at once, and is first in the list.
    await userEvent.type(
      panel().getByLabelText("Email address"),
      "sina@example.com",
    );
    await userEvent.click(panel().getByRole("button", { name: "Send invite" }));
    expect(await panel().findByText("2 of 5 site invites left")).toBeTruthy();
    expect(server.sent("GET /api/invites")).toHaveLength(2);
    await userEvent.click(
      panel().getByRole("button", { name: "Your invites" }),
    );
    await screen.findByRole("dialog", { name: "Your invites" });
    expect(rows()[0]).toBe("Ssina@example.comTo the site · TodayWaiting");
  });

  test("the admin has no limit, the line is in the invite sheet too, and an empty list says what invites are for", async () => {
    fakeServer({
      ...signedIn(person({ role: "admin" }), []),
      "GET /api/invites": {
        invites: [],
        total: 0,
        counts: { site: 0, guest: 0 },
        allowance: {
          limit: null,
          own: null,
          used: 0,
          left: null,
          renewedAt: null,
        },
        limit: null,
        used: 0,
      },
    });
    open("/stats");
    await heading("Your numbers");
    // On a page with no invite box, the bottom bar opens the sheet.
    await press("Invite");
    const form = within(
      await screen.findByRole("dialog", { name: "Invite a friend" }),
    );
    expect(
      await form.findByText("0 site invites sent · no limit for the admin"),
    ).toBeTruthy();
    await userEvent.click(form.getByRole("button", { name: "Your invites" }));
    const list = within(
      await screen.findByRole("dialog", { name: "Your invites" }),
    );
    expect(list.getByText("You have not invited anyone yet")).toBeTruthy();
    expect(list.getByText(/As the admin you have no limit\.$/)).toBeTruthy();
    // One sheet at a time: the form made room for the list.
    expect(
      screen.queryByRole("dialog", { name: "Invite a friend" }),
    ).toBeNull();
  });

  test("a list of more than 20 says that it shows the newest, and a member with no invite reads how many they may send", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/invites": {
        invites: [invite("parisa@example.com", "site", "waiting", 1)],
        total: 23,
        counts: { site: 20, guest: 3 },
        allowance: {
          limit: null,
          own: null,
          used: 20,
          left: null,
          renewedAt: null,
        },
        limit: null,
        used: 20,
      },
    });
    open("/");
    await heading("Tables");
    expect(
      await panel().findByText("20 site invites sent · no limit for the admin"),
    ).toBeTruthy();
    await userEvent.click(
      panel().getByRole("button", { name: "Your invites" }),
    );
    expect(
      await screen.findByText(
        "These are the newest 1 of 23 invites. An invite leaves this list 30 days after it ended.",
      ),
    ).toBeTruthy();
    await userEvent.click(
      within(screen.getByRole("dialog", { name: "Your invites" })).getByRole(
        "button",
        { name: "Close" },
      ),
    );
    cleanup();

    server.set("GET /api/invites", {
      invites: [],
      total: 0,
      counts: { site: 0, guest: 0 },
      allowance: { limit: 5, own: null, used: 0, left: 5, renewedAt: null },
      limit: 5,
      used: 0,
    });
    open("/");
    await heading("Tables");
    await userEvent.click(
      await panel().findByRole("button", { name: "Your invites" }),
    );
    expect(
      await screen.findByText(
        "You can invite 5 people to the site. A guest you invite to one game table does not count.",
      ),
    ).toBeTruthy();
  });
});

describe("who owes whom, from the server", () => {
  const kaveh = { id: "u-kaveh", name: "Kaveh", guest: false };
  const mina = { id: "u-mina", name: "Mina", guest: false };
  /** My accounts: Kaveh owes me `owed` euros, and I owe Mina 20. */
  const accounts = (owed: number) => ({
    owedToMe: owed * 100,
    iOwe: 2000,
    net: owed * 100 - 2000,
    accounts: [
      { user: kaveh, balance: owed * 100, games: 2, lastAt: 1 },
      { user: mina, balance: -2000, games: 1, lastAt: 1 },
    ],
    others: [
      {
        from: { id: "g1", name: "Sina", guest: true },
        to: { id: "u-omid", name: "Omid", guest: false },
        amount: 500,
      },
    ],
  });
  const game = (id: string, amount: number) => ({
    kind: "game",
    id,
    at: Date.now() - 3 * 24 * 60 * 60 * 1000,
    amount,
    gameId: `g-${id}`,
    game: "hokm",
    tableName: "Evening Hokm",
  });

  test("the box in the lobby shows what the server says, and leads to the page", async () => {
    fakeServer({
      ...signedIn(person(), [table()]),
      "GET /api/accounts": accounts(40),
    });
    open("/");
    await heading("Tables");
    const ledger = within(
      screen
        .getByRole("heading", { name: "Who owes whom" })
        .closest("section")!,
    );
    expect(await ledger.findByText("Kaveh owes you")).toBeTruthy();
    expect(ledger.getByText("is owed to you in total")).toBeTruthy();
    expect(ledger.getByText("You owe Mina")).toBeTruthy();
    await userEvent.click(
      ledger.getByRole("button", { name: "See all accounts" }),
    );
    await heading("Who owes whom");
    expect(path()).toBe("/debts");
  });

  test("with nothing owed, the box and the page say so, with no made-up people", async () => {
    fakeServer(signedIn(person(), [table()]));
    open("/");
    await heading("Tables");
    const ledger = within(
      screen
        .getByRole("heading", { name: "Who owes whom" })
        .closest("section")!,
    );
    expect(await ledger.findByText("Nothing is owed")).toBeTruthy();
    expect(ledger.queryByRole("listitem")).toBeNull();
    expect(ledger.queryByRole("button")).toBeNull();

    await userEvent.click(screen.getAllByRole("link", { name: "Debts" })[0]!);
    await heading("Who owes whom");
    expect(screen.getByText("Nothing is owed")).toBeTruthy();
    expect(document.querySelector(".stats-summary")).toBeNull();
  });

  test("the page shows my totals, the lines behind an amount, and the others", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/accounts": accounts(40),
      "GET /api/accounts/u-kaveh": {
        user: kaveh,
        balance: 4000,
        lines: [
          game("a", -3000),
          {
            kind: "payment",
            id: "p",
            at: Date.now() - 8 * 24 * 60 * 60 * 1000,
            amount: -1000,
            markedBy: { id: "u-sara", name: "Sara", guest: false },
          },
          game("b", 8000),
        ],
      },
    });
    open("/debts");
    await heading("Who owes whom");
    await waitFor(() =>
      expect(document.querySelector(".stats-summary")!.textContent).toBe(
        "€40is owed to you€20is what you owe+€20in total",
      ),
    );
    // A guest is shown by name, with a mark.
    expect(screen.getByText("Sina (guest) owes Omid")).toBeTruthy();
    // The lines load when the row opens.
    expect(server.sent("GET /api/accounts/u-kaveh")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: /^Kaveh/ }));
    expect(await screen.findByText("Kaveh paid you")).toBeTruthy();
    expect(screen.getByText("8 days ago · marked by you")).toBeTruthy();
    expect(screen.getAllByText("3 days ago · Won")).toHaveLength(1);
    expect(screen.getAllByText("3 days ago · Lost")).toHaveLength(1);
    // I owe Mina: only she can mark it.
    await userEvent.click(screen.getByRole("button", { name: /^Mina/ }));
    expect(screen.queryByRole("button", { name: "Mark as paid" })).toBeNull();
  });

  test("a part of what is owed is marked as paid, and the amounts are read again", async () => {
    let owed = 40;
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/accounts": () => accounts(owed),
      "GET /api/accounts/u-kaveh": () => ({
        user: kaveh,
        balance: owed * 100,
        lines: [game("a", 4000)],
      }),
      "POST /api/accounts/u-kaveh/payments": (body: unknown) => {
        owed -= (body as { amount: number }).amount / 100;
        return { user: kaveh, balance: owed * 100, lines: [] };
      },
    });
    open("/debts");
    await userEvent.click(
      await screen.findByRole("button", { name: /^Kaveh/ }),
    );
    await press("Mark as paid");
    const form = within(
      await screen.findByRole("dialog", { name: "Mark as paid" }),
    );
    expect(form.getByText("How much did Kaveh pay you?")).toBeTruthy();
    const box = form.getByLabelText("Amount (€)") as HTMLInputElement;
    // The box starts with all that is owed.
    expect(box.value).toBe("40");

    // More than is owed is not sent.
    await userEvent.clear(box);
    await userEvent.type(box, "50");
    await userEvent.click(form.getByRole("button", { name: "Mark as paid" }));
    expect(form.getByText("Enter an amount between 1 and 40.")).toBeTruthy();
    expect(server.sent("POST /api/accounts/u-kaveh/payments")).toHaveLength(0);

    await userEvent.clear(box);
    await userEvent.type(box, "15");
    await userEvent.click(form.getByRole("button", { name: "Mark as paid" }));
    await waitFor(() =>
      expect(server.sent("POST /api/accounts/u-kaveh/payments")).toEqual([
        { amount: 1500 },
      ]),
    );
    expect(await screen.findByText("Marked as paid.")).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector(".stats-summary")!.textContent).toBe(
        "€25is owed to you€20is what you owe+€5in total",
      ),
    );
  });

  test("a refusal of the server shows in the form", async () => {
    fakeServer({
      ...signedIn(person(), []),
      "GET /api/accounts": accounts(40),
      "GET /api/accounts/u-kaveh": { user: kaveh, balance: 4000, lines: [] },
      "POST /api/accounts/u-kaveh/payments": {
        refuse: "more_than_owed",
        status: 409,
      },
    });
    open("/debts");
    await userEvent.click(
      await screen.findByRole("button", { name: /^Kaveh/ }),
    );
    await press("Mark as paid");
    const form = within(
      await screen.findByRole("dialog", { name: "Mark as paid" }),
    );
    await userEvent.click(form.getByRole("button", { name: "Mark as paid" }));
    expect(
      await form.findByText("This is more than this person owes you."),
    ).toBeTruthy();
  });

  test("a poker table that closed is one line with its own words, and a tap opens the slip of the table", async () => {
    const day = 24 * 60 * 60 * 1000;
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/accounts": accounts(40),
      "GET /api/accounts/u-kaveh": {
        user: kaveh,
        balance: 4000,
        lines: [
          {
            kind: "table",
            id: "t",
            at: Date.now() - 2 * day,
            amount: 3000,
            tableId: "t-poker",
            game: "poker",
            tableName: "Slow Hold’em",
          },
          game("a", 1000),
        ],
      },
      "GET /api/tables/t-poker/accounts": {
        tableId: "t-poker",
        game: "poker",
        tableName: "Slow Hold’em",
        closedAt: Date.now() - 2 * day,
        chipValue: 100,
        players: [
          {
            user: { id: "u-sara", name: "Sara", guest: false },
            buyIns: 1,
            boughtIn: 10000,
            leftWith: 15000,
            net: 5000,
            settled: 3000,
          },
          {
            user: { id: "g-sina", name: "Sina", guest: true },
            buyIns: 1,
            boughtIn: 10000,
            leftWith: 10000,
            net: 0,
            settled: 0,
          },
          {
            user: kaveh,
            buyIns: 2,
            boughtIn: 20000,
            leftWith: 17000,
            net: -3000,
            settled: -3000,
          },
        ],
        lines: [
          {
            from: kaveh,
            to: { id: "u-sara", name: "Sara", guest: false },
            amount: 3000,
          },
        ],
      },
    });
    open("/debts");
    await userEvent.click(
      await screen.findByRole("button", { name: /^Kaveh/ }),
    );
    // A table has no "Won" or "Lost" between two people: the amount says it.
    const line = await screen.findByRole("button", { name: /^Slow Hold’em/ });
    expect(line.textContent).toBe("Slow Hold’em2 days ago · Poker table+€30");
    // A match line is as before, and does not open.
    expect(screen.getByText("3 days ago · Won")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Evening Hokm/ })).toBeNull();
    // The slip is asked for when the line is tapped, not before.
    expect(server.sent("GET /api/tables/t-poker/accounts")).toHaveLength(0);

    await userEvent.click(line);
    const slip = within(
      await screen.findByRole("dialog", { name: "Poker table" }),
    );
    expect(await slip.findByText("Table closed · 2 days ago")).toBeTruthy();
    const rows = [...document.querySelectorAll(".table-slip tbody tr")].map(
      (row) =>
        [...row.querySelectorAll("td")]
          .map((cell) => cell.textContent)
          .join("|"),
    );
    expect(rows).toEqual([
      "Sara (you)|€100|€150|+€50",
      "Sina (guest)|€100|€100|€0",
      "Kaveh|€200|€170|−€30",
    ]);
    expect(
      document.querySelector(".table-slip tr.is-self")!.textContent,
    ).toMatch(/^Sara/);
    // Who owes whom from this table, seen from me.
    expect(slip.getByText("Kaveh owes you")).toBeTruthy();
    // I won 50 and am owed 30: the rest was won from bots. A note says so.
    expect(
      slip.getByText(/^Bots played at this table too\. Only what people lost/),
    ).toBeTruthy();
    // The page says how a poker table is counted.
    expect(
      screen.getByText(/A poker table is counted once, when it closes/),
    ).toBeTruthy();
  });

  test("the slip of a table that cannot be read says so, and a table where nobody owes anything says that", async () => {
    const table = {
      kind: "table",
      id: "t",
      at: Date.now(),
      amount: 3000,
      tableId: "t-poker",
      game: "poker",
      tableName: "Slow Hold’em",
    };
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/accounts": accounts(40),
      "GET /api/accounts/u-kaveh": {
        user: kaveh,
        balance: 4000,
        lines: [table],
      },
      "GET /api/tables/t-poker/accounts": { refuse: "not_found", status: 404 },
    });
    open("/debts");
    await userEvent.click(
      await screen.findByRole("button", { name: /^Kaveh/ }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /^Slow Hold’em/ }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The table could not be loaded.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    server.set("GET /api/tables/t-poker/accounts", {
      tableId: "t-poker",
      game: "poker",
      tableName: "Slow Hold’em",
      closedAt: Date.now(),
      chipValue: 100,
      players: [
        {
          user: { id: "u-sara", name: "Sara", guest: false },
          buyIns: 1,
          boughtIn: 10000,
          leftWith: 10000,
          net: 0,
          settled: 0,
        },
      ],
      lines: [],
    });
    await userEvent.click(
      screen.getByRole("button", { name: /^Slow Hold’em/ }),
    );
    expect(
      await screen.findByText("Nobody owes anything from this table."),
    ).toBeTruthy();
    expect(screen.queryByText(/^Bots played/)).toBeNull();
  });
});

describe("the stats page", () => {
  const sara = { id: "u-sara", name: "Sara" };
  const row = (rank: number, user: { id: string; name: string }) => ({
    rank,
    user,
    totals: { played: 4, won: 3 - rank, lost: 1 + rank, net: 1000 },
  });
  const match = (id: string, tableName: string) => ({
    kind: "match",
    id,
    game: "hokm",
    tableName,
    endedAt: Date.now(),
    outcome: "won",
    net: 500,
    stake: 500,
    reason: "finished",
    side: 0,
    score: [7, 3],
    players: [
      { user: { ...sara, guest: false }, side: 0, playedBy: "person" },
      {
        user: { id: "u-omid", name: "Omid", guest: false },
        side: 1,
        playedBy: "person",
      },
    ],
  });
  const answers = () => ({
    ...signedIn(person(), []),
    "GET /api/stats": {
      games: { hokm: { played: 4, won: 2, lost: 2, net: 1000 } },
      bestPartner: null,
    },
    "GET /api/leaderboard/all": {
      game: "all",
      rows: [row(1, sara), row(2, { id: "u-omid", name: "Omid" })],
      you: row(1, sara),
      players: 2,
      memberCount: 5,
    },
    "GET /api/leaderboard/hokm": {
      game: "hokm",
      rows: [row(1, { id: "u-omid", name: "Omid" })],
      you: null,
      players: 1,
      memberCount: 5,
    },
    "GET /api/history": {
      games: [match("g1", "Evening Hokm")],
      next: "c20",
    },
    "GET /api/history/before/c20": {
      games: [match("g0", "Morning Hokm")],
      next: null,
    },
  });

  test("shows my numbers, the leaderboard and my games, as the server gives them", async () => {
    const server = fakeServer(answers());
    open("/stats");
    await heading("Your numbers");
    await waitFor(() =>
      expect(document.querySelector(".stats-summary")!.textContent).toBe(
        "4matches played2won (50%)+€10won and lost, in total",
      ),
    );
    expect(
      screen.getByText("The 2 most active of 5 members, sorted by wins."),
    ).toBeTruthy();
    expect(screen.getByText("(you)").closest("tr")!.textContent).toContain(
      "Sara",
    );
    expect(screen.getByText("Today · Won 7 – 3")).toBeTruthy();
    expect(screen.getByText("Against Omid")).toBeTruthy();

    // Another game on the leaderboard is another call.
    await userEvent.click(screen.getByRole("button", { name: "Hokm" }));
    await screen.findByText(
      "You are not on the board yet. Finish one match to appear.",
    );
    expect(server.sent("GET /api/leaderboard/hokm")).toHaveLength(1);

    // The history comes in parts.
    await userEvent.click(
      screen.getByRole("button", { name: "See all games" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Older games" }));
    await screen.findByText("Morning Hokm");
    expect(screen.getByText("Evening Hokm")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Older games" })).toBeNull();
  });

  test("with no answer it says that the site cannot be reached, and tries again", async () => {
    const { "GET /api/stats": stats, ...rest } = answers();
    const server = fakeServer(rest);
    open("/stats");
    await heading("The site cannot be reached");
    server.set("GET /api/stats", stats);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await heading("Your numbers");
  });
});

describe("the lobby", () => {
  test("keeps a socket open and shows what the server sends, and asks for the first list once", async () => {
    const server = fakeServer(signedIn(person(), []));
    open("/");
    await heading("Tables");
    expect(screen.getByText("You are not seated at a table.")).toBeTruthy();
    // The list comes over the socket. The page also asks for it once,
    // when it opens, so it has a list if the socket hangs.
    expect(server.sent("GET /api/tables")).toHaveLength(1);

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

  test('"Open and invite" opens the table with the list of members, once', async () => {
    const mine = table({
      id: "t10",
      name: "Sara’s table",
      you: {
        ...table().you,
        seat: 0,
        isHost: true,
        canSit: false,
        canInvite: true,
      },
    });
    const kian = {
      user: { id: "u8", name: "Kian" },
      online: true,
      seated: false,
      busy: false,
      invitedAt: null,
      canInvite: true,
    };
    const server = fakeServer({
      ...signedIn(person(), []),
      "POST /api/tables": { table: mine },
      "GET /api/tables/t10": { table: mine },
      "GET /api/tables/t10/people": { people: [kian] },
    });
    open("/");
    await heading("Tables");
    await press("New table");
    const form = within(screen.getByRole("dialog", { name: "New table" }));
    await userEvent.click(
      form.getByRole("button", { name: "Open and invite" }),
    );
    await heading("Sara’s table");
    // The invite sheet is open, on the members.
    const sheet = within(
      await screen.findByRole("dialog", { name: "Invite a friend" }),
    );
    expect(await sheet.findByRole("button", { name: /^Kian/ })).toBeTruthy();
    expect(server.sent("GET /api/tables/t10/people")).toHaveLength(1);
    // The address does not keep it: the same page, opened again, has
    // no sheet.
    expect(window.history.state?.usr ?? null).toBeNull();
    await userEvent.click(sheet.getByRole("button", { name: "Close" }));
    cleanup();
    open("/tables/t10");
    await heading("Sara’s table");
    expect(
      screen.queryByRole("dialog", { name: "Invite a friend" }),
    ).toBeNull();
  });

  test('"Open the table" opens the table with no sheet', async () => {
    const mine = table({
      id: "t10",
      name: "Sara’s table",
      you: {
        ...table().you,
        seat: 0,
        isHost: true,
        canSit: false,
        canInvite: true,
      },
    });
    const server = fakeServer({
      ...signedIn(person(), []),
      "POST /api/tables": { table: mine },
      "GET /api/tables/t10": { table: mine },
    });
    open("/");
    await heading("Tables");
    await press("New table");
    const form = within(screen.getByRole("dialog", { name: "New table" }));
    await userEvent.click(form.getByRole("button", { name: "Open the table" }));
    await heading("Sara’s table");
    expect(
      screen.queryByRole("dialog", { name: "Invite a friend" }),
    ).toBeNull();
    expect(server.calls.map((one) => one.route)).not.toContain(
      "GET /api/tables/t10/people",
    );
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
        canArrange: false,
        invited: null,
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
    // To a table the members come first. The email way is beside them.
    await userEvent.click(panel.getByRole("button", { name: "By email" }));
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

  test("members are invited to my table from the list of the server, by their ids", async () => {
    const mine = table({
      you: {
        ...table().you,
        seat: 0,
        isHost: true,
        canSit: false,
        canInvite: true,
      },
    });
    const one = (id: string, name: string, online: boolean) => ({
      user: { id, name },
      online,
      seated: false,
      busy: false,
      invitedAt: null,
      canInvite: true,
    });
    const people = [one("u7", "Sara", true), one("u8", "Kian", false)];
    const server = fakeServer({
      ...signedIn(person(), [mine]),
      "GET /api/tables/t9/people": { people },
      "POST /api/tables/t9/invites/members": {
        results: [
          { user: people[0]!.user, outcome: "told" },
          { user: people[1]!.user, outcome: "mailed" },
        ],
        people: people.map((each) => ({
          ...each,
          invitedAt: 5,
          canInvite: false,
        })),
      },
    });
    open("/");
    await heading("Tables");
    const panel = within(
      screen
        .getByRole("heading", { name: "Invite a friend" })
        .closest("section")!,
    );
    // The list is asked only when I invite to my table.
    expect(server.sent("GET /api/tables/t9/people")).toEqual([]);
    await userEvent.click(panel.getByRole("button", { name: "My Hokm table" }));
    await userEvent.click(await panel.findByRole("button", { name: /^Sara/ }));
    await userEvent.click(panel.getByRole("button", { name: /^Kian/ }));
    await userEvent.click(
      panel.getByRole("button", { name: "Invite 2 people" }),
    );
    expect(await panel.findByText("Sara was told.")).toBeTruthy();
    expect(panel.getByText("Kian got an email.")).toBeTruthy();
    expect(server.sent("POST /api/tables/t9/invites/members")).toEqual([
      { userIds: ["u7", "u8"] },
    ]);
    // No address was asked for or shown, and no email call was made.
    expect(server.sent("POST /api/tables/t9/invites")).toEqual([]);
    expect(
      panel
        .getByRole("button", { name: /^Sara/ })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });
});

describe("an invite to a table that comes in while the site is open", () => {
  /** The private table "Late Hokm" of Kian, as I see it once invited. */
  const late = (canSit = true) =>
    table({
      id: "t11",
      name: "Late Hokm",
      host: { id: "u-kian", name: "Kian" },
      visibility: "private",
      you: {
        ...table().you,
        canSit,
        invited: { by: { id: "u-kian", name: "Kian" }, at: 500 },
      },
    });
  const invited = (canSit = true) => ({
    type: "invited",
    table: late(canSit),
    by: { id: "u-kian", name: "Kian" },
    at: 500,
  });
  const note = () => document.querySelector(".invite-note")?.textContent;

  test('in the lobby: the note shows with no reload, the table stands first with its mark, and "Sit down" takes the seat', async () => {
    const seated = late(false);
    const server = fakeServer({
      ...signedIn(person(), [table()]),
      "POST /api/tables/t11/sit": {
        table: { ...seated, you: { ...seated.you, seat: 1, invited: null } },
      },
      "GET /api/tables/t11": {
        table: { ...seated, you: { ...seated.you, seat: 1, invited: null } },
      },
    });
    open("/");
    await heading("Tables");
    expect(note()).toBeUndefined();

    // The server tells the lobby socket: first the list, then the note.
    act(() => {
      server.tell("/api/lobby/ws", {
        type: "tables",
        tables: [table(), late()],
      });
      server.tell("/api/lobby/ws", invited());
    });
    expect(note()).toBe(
      "Kian invites you to the Hokm table “Late Hokm”.Sit downNot now",
    );
    // The same note on a second socket is not a second note.
    act(() => server.tell("/api/lobby/ws", invited()));
    expect(document.querySelectorAll(".invite-note")).toHaveLength(1);
    // The invited table is the first row, with its mark.
    const rows = [...document.querySelectorAll(".table-row")];
    expect(rows.map((row) => row.querySelector("h3")!.textContent)).toEqual([
      "Late Hokm",
      "Evening Hokm",
    ]);
    expect(
      within(rows[0] as HTMLElement).getByText("You are invited · by Kian"),
    ).toBeTruthy();

    await userEvent.click(
      within(document.querySelector<HTMLElement>(".invite-note")!).getByRole(
        "button",
        { name: "Sit down" },
      ),
    );
    await heading("Late Hokm");
    expect(path()).toBe("/tables/t11");
    expect(server.sent("POST /api/tables/t11/sit")).toEqual([{}]);
    expect(note()).toBeUndefined();
  });

  test("on another page of the site the note shows too, and it stays when I go to the lobby", async () => {
    const server = fakeServer(signedIn(person(), []));
    open("/stats");
    await heading("Your numbers");
    act(() => server.tell("/api/lobby/ws", invited()));
    expect(note()).toContain("Kian invites you to the Hokm table “Late Hokm”.");
    await userEvent.click(screen.getAllByRole("link", { name: "Tables" })[0]!);
    await heading("Tables");
    expect(note()).toContain("Kian invites you");
    // "Not now" puts it away. The table keeps its mark in the lobby.
    act(() =>
      server.tell("/api/lobby/ws", { type: "tables", tables: [late()] }),
    );
    await press("Not now");
    expect(note()).toBeUndefined();
    expect(screen.getByText("You are invited · by Kian")).toBeTruthy();
  });

  test("at the table where I sit: the note comes over the socket of the table, and has no way to the other table", async () => {
    const mine = table({ you: { ...table().you, seat: 1, canSit: false } });
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: mine },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    act(() => server.tell("/api/tables/t9/ws", invited(false)));
    expect(note()).toBe(
      "Kian invites you to the Hokm table “Late Hokm”.Leave your table first. The invite waits for you in the lobby.Close",
    );
    await press("Close");
    expect(note()).toBeUndefined();
    expect(path()).toBe("/tables/t9");
  });

  test("at a table I only watch, the note leads to the other table", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": {
        table: table({ you: { ...table().you, canSit: false } }),
      },
      "POST /api/tables/t11/sit": { refuse: "table_full" },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    act(() => server.tell("/api/tables/t9/ws", invited()));
    // The seat was taken a moment before: the page says why, and stays.
    await press("Sit down");
    expect(
      await screen.findByText("No seat is free at this table."),
    ).toBeTruthy();
    expect(path()).toBe("/tables/t9");
    expect(note()).toContain("Kian invites you");
  });

  test("the notes are forgotten when I sign out", async () => {
    const server = fakeServer({
      ...signedIn(person(), []),
      "POST /api/auth/logout": {},
    });
    open("/");
    await heading("Tables");
    act(() => server.tell("/api/lobby/ws", invited()));
    expect(note()).toContain("Kian invites you");
    await userEvent.click(
      within(screen.getByRole("banner")).getByRole("button", { name: /Sara/ }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog", { name: "Your account" })).getByRole(
        "button",
        { name: "Sign out" },
      ),
    );
    await heading("Sign in");
    expect(note()).toBeUndefined();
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

  test("the host arranges the seats with the two calls of the server, and a refusal shows in the sheet", async () => {
    const sara = { id: "u-sara", name: "Sara" };
    const seat = (user: { id: string; name: string }) =>
      ({
        kind: "person",
        user,
        guest: false,
        connected: true,
        keptUntil: null,
        chips: null,
      }) as const;
    const mine = table({
      host: sara,
      seats: [
        seat(sara),
        seat({ id: "u-omid", name: "Omid" }),
        { kind: "empty" },
        { kind: "empty" },
      ],
      you: {
        ...table().you,
        seat: 0,
        isHost: true,
        canSit: false,
        canArrange: true,
      },
    });
    const moved = {
      ...mine,
      seats: [mine.seats[0]!, mine.seats[2]!, mine.seats[1]!, mine.seats[3]!],
    };
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: mine },
      "POST /api/tables/t9/seats/swap": { table: moved },
      "POST /api/tables/t9/seats/shuffle": { refuse: "game_in_progress" },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    await press("Arrange seats");
    const sheet = within(screen.getByRole("dialog", { name: "Arrange seats" }));
    await userEvent.click(sheet.getByRole("button", { name: /Omid/ }));
    await userEvent.click(
      sheet.getAllByRole("button", { name: /Empty seat/ })[0]!,
    );
    expect(await sheet.findByText("Omid moved to the free seat.")).toBeTruthy();
    expect(server.sent("POST /api/tables/t9/seats/swap")).toEqual([
      { a: 1, b: 2 },
    ]);
    // The new seats come over the socket, as for everyone.
    act(() =>
      server.tell("/api/tables/t9/ws", { type: "table", table: moved }),
    );
    expect(document.querySelector(".table-stage__sides")!.textContent).toBe(
      "You & Omid against two free seats",
    );

    await userEvent.click(sheet.getByRole("button", { name: "Mix seats" }));
    expect(
      await sheet.findByText("The seats are fixed while a match is in play."),
    ).toBeTruthy();
    expect(server.sent("POST /api/tables/t9/seats/shuffle")).toHaveLength(1);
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
    // The first tap lifts the card, the second plays it.
    await userEvent.dblClick(screen.getByRole("button", { name: "A Clubs" }));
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

  test("a person who was away too long reads that the match ended, and what it added", async () => {
    const me = person();
    // The table is before a game again. My seat was given up in game g7.
    const after = table({
      seats: [{ kind: "empty" }, ...full.seats.slice(1)],
      you: {
        ...table().you,
        seat: null,
        canSit: true,
        left: { at: 1, why: "away", gameId: "g7" },
      },
    });
    const server = fakeServer({
      ...signedIn(me, []),
      "GET /api/tables/t9": { table: after },
      "GET /api/games/g7/accounts": {
        gameId: "g7",
        game: "hokm",
        tableName: "Evening Hokm",
        stake: 1000,
        reason: "player_left",
        leftBy: { id: me.id, name: me.name, guest: false },
        lines: [
          {
            from: { id: me.id, name: me.name, guest: false },
            to: { id: "u-Babak", name: "Babak", guest: false },
            amount: 1000,
          },
        ],
      },
      "POST /api/tables/t9/sit": {},
    });
    open("/tables/t9");
    await heading("You were away too long");
    const layer = within(
      document.querySelector<HTMLElement>(".table-body__layer")!,
    );
    expect(layer.getByText("You owe Babak")).toBeTruthy();
    expect(layer.getByRole("link", { name: "Back to the lobby" })).toBeTruthy();
    await userEvent.click(
      layer.getByRole("button", { name: "Sit down again" }),
    );
    await waitFor(() =>
      expect(server.sent("POST /api/tables/t9/sit")).toHaveLength(1),
    );
    expect(document.querySelector(".table-body__layer")).toBeNull();
  });

  test("a person who left by hand, or whose match did not end by them, gets no such layer", async () => {
    const after = table({
      seats: [{ kind: "empty" }, ...full.seats.slice(1)],
      you: {
        ...table().you,
        seat: null,
        canSit: true,
        left: { at: 1, why: "left", gameId: "g7" },
      },
    });
    const server = fakeServer({
      ...signedIn(person(), []),
      "GET /api/tables/t9": { table: after },
    });
    open("/tables/t9");
    await heading("Evening Hokm");
    expect(screen.getByText("You are watching")).toBeTruthy();
    expect(server.sent("GET /api/games/g7/accounts")).toHaveLength(0);
    expect(document.querySelector(".table-body__layer")).toBeNull();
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

  test("open in too many other tabs: the table says so, stays quiet, and one button takes it back", async () => {
    const server = await openTable();
    act(() => server.tell(SOCKET, step(4)));
    const sockets = () =>
      FakeSocket.all.filter((socket) => socket.path === SOCKET).length;
    const before = sockets();
    act(() => FakeSocket.to(SOCKET)!.drop(4409));
    const layer = within(
      document.querySelector<HTMLElement>(".table-body__layer")!,
    );
    expect(
      layer.getByRole("heading", { name: "This table is open in another tab" }),
    ).toBeTruthy();
    expect(layer.getByText(/Only 3 can be open at the same time/)).toBeTruthy();
    // It is not a lost connection, and not a table that is gone.
    expect(screen.queryByText("Connection lost")).toBeNull();
    expect(path()).toBe("/tables/t9");
    // No new socket by itself: not after the longest wait of a lost
    // connection would have passed its first tries.
    await new Promise((done) => setTimeout(done, 1200));
    expect(sockets()).toBe(before);

    await userEvent.click(layer.getByRole("button", { name: "Use this page" }));
    await waitFor(() => expect(sockets()).toBe(before + 1));
    await waitFor(() =>
      expect(document.querySelector(".table-body__layer")).toBeNull(),
    );
  });

  test("a login that ends while a table is open leads to sign in, not to the lobby", async () => {
    await openTable();
    act(() => FakeSocket.to(SOCKET)!.drop(4401));
    await heading("Sign in");
    expect(screen.queryByText("This table is not there any more.")).toBeNull();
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
