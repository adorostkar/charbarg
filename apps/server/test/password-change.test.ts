import { API, CLOSE_CODES } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ADMIN,
  type Client,
  linkToken,
  startTestServer,
} from "./helpers/server.ts";
import { LobbySocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const MINUTE = 60_000;
const SARA = { email: "sara@example.com", password: "Sara password" };
const NEW = "a brand new password";

describe("changing my password while logged in", () => {
  let server: TestServer;
  let sara: Client;
  let sockets: LobbySocket[];

  beforeEach(async () => {
    server = await startTestServer({ listen: true });
    await server.makeAdmin();
    sara = (await server.member("Sara")).browser;
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const logIn = async (password = SARA.password, ip?: string) => {
    const browser = server.client(ip);
    await browser.ok(API.login, { email: SARA.email, password });
    return browser;
  };
  const lobbySocket = async (browser: Client) => {
    const socket = new LobbySocket(server.address!, browser);
    sockets.push(socket);
    await socket.waitFor((m) => m.type === "tables");
    return socket;
  };
  const change = (currentPassword: string, newPassword = NEW) => ({
    currentPassword,
    newPassword,
  });
  const WRONG = { status: 403, code: "wrong_password" };

  it("sets the new password, keeps this login and ends every other one", async () => {
    const laptop = await logIn();
    const phone = await logIn();
    const here = await lobbySocket(sara);
    const there = [await lobbySocket(laptop), await lobbySocket(phone)];
    // A reset link that was sent before.
    await server.client().ok(API.forgotPassword, { email: SARA.email });
    await server.idle();
    const reset = linkToken(server.mailer.last(SARA.email));
    await server.client().ok(API.checkPasswordReset, { token: reset });

    expect(await sara.ok(API.changePassword, change(SARA.password))).toEqual(
      {},
    );
    // This browser is still logged in, and its socket is open.
    expect((await sara.ok(API.getSession)).user).toMatchObject({
      name: "Sara",
    });
    // The other devices are logged out, and their sockets are closed.
    for (const socket of there) {
      expect(await socket.closed).toBe(CLOSE_CODES.unauthorized);
    }
    for (const device of [laptop, phone]) {
      expect((await device.ok(API.getSession)).user).toBeNull();
    }
    await (
      await server.admin()
    ).ok(API.createTable, {
      game: "hokm",
      variant: null,
      name: "A new table",
      visibility: "open",
      botsAllowed: true,
      voice: false,
      turnSeconds: null,
      stake: 0,
      options: {},
    });
    await here.waitFor(() => here.names().includes("A new table"));

    // The old password is of no use, the new one works.
    expect((await server.client().fail(API.login, SARA)).code).toBe(
      "invalid_credentials",
    );
    await logIn(NEW);
    // The reset link from before does not work any more.
    expect(
      (await server.client().fail(API.checkPasswordReset, { token: reset }))
        .code,
    ).toBe("invalid_token");
    expect(
      (
        await server
          .client()
          .fail(API.resetPassword, { token: reset, password: "x".repeat(12) })
      ).code,
    ).toBe("invalid_token");
    // The logins of other people are not touched.
    expect(
      (
        await server.db
          .selectFrom("sessions")
          .innerJoin("users", "users.id", "sessions.user_id")
          .select("users.email")
          .where("users.email", "=", ADMIN.email)
          .execute()
      ).length,
    ).toBeGreaterThan(0);
  });

  it("refuses a wrong current password with a code of its own, and changes nothing", async () => {
    const phone = await logIn();
    expect(await sara.fail(API.changePassword, change("not this"))).toEqual(
      WRONG,
    );
    // Still logged in, here and on the phone, with the old password.
    expect((await sara.ok(API.getSession)).user).not.toBeNull();
    expect((await phone.ok(API.getSession)).user).not.toBeNull();
    await logIn();
    expect(
      (await server.client().fail(API.login, { ...SARA, password: NEW })).code,
    ).toBe("invalid_credentials");
  });

  it("stops guessing: 10 tries of the current password in 15 minutes", async () => {
    for (let i = 0; i < 10; i++) {
      expect(await sara.fail(API.changePassword, change(`guess ${i}`))).toEqual(
        WRONG,
      );
    }
    // Now the right one is refused too, from every login of the account.
    expect(await sara.fail(API.changePassword, change(SARA.password))).toEqual({
      status: 429,
      code: "rate_limited",
    });
    const phone = await logIn(SARA.password, "10.7.7.7");
    expect(
      (await phone.fail(API.changePassword, change(SARA.password))).code,
    ).toBe("rate_limited");
    // Logging in is another matter: it has its own count.
    await logIn();
    server.advance(16 * MINUTE);
    await sara.ok(API.changePassword, change(SARA.password));

    // A good change starts the count from zero: 9 wrong tries, a good
    // one, and 9 more wrong tries are all answered as wrong.
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 9; i++) {
        expect(
          (await sara.fail(API.changePassword, change("guess"))).code,
        ).toBe("wrong_password");
      }
      if (round === 0) await sara.ok(API.changePassword, change(NEW, NEW));
    }
  });

  it("lifts a lock from wrong logins, as a reset does", async () => {
    const thief = server.client("10.9.9.9");
    for (let i = 0; i < 10; i++) {
      await thief.fail(API.login, { ...SARA, password: `guess ${i}` });
    }
    expect((await thief.fail(API.login, SARA)).code).toBe("rate_limited");
    await sara.ok(API.changePassword, change(SARA.password));
    // That address may try again, and the old password is still wrong.
    expect((await thief.fail(API.login, SARA)).code).toBe(
      "invalid_credentials",
    );
  });

  it("takes a new password by the rules of a sign-up", async () => {
    for (const newPassword of ["short", "", "x".repeat(201)]) {
      expect(
        await sara.fail(API.changePassword, change(SARA.password, newPassword)),
      ).toEqual({ status: 400, code: "bad_request" });
    }
    expect(
      (await sara.fail(API.changePassword, { newPassword: NEW })).code,
    ).toBe("bad_request");
    await logIn();
  });

  it("is not for guests, and not for a person who is not logged in", async () => {
    expect(
      await server.client().fail(API.changePassword, change(SARA.password)),
    ).toEqual({ status: 401, code: "unauthorized" });
    const admin = await server.admin();
    const tableId = (
      await admin.ok(API.createTable, {
        game: "hokm",
        variant: null,
        name: "Friday",
        visibility: "private",
        botsAllowed: true,
        voice: false,
        turnSeconds: null,
        stake: 0,
        options: {},
      })
    ).table.id;
    await admin.ok(
      API.inviteToTable,
      { email: "mina@example.com" },
      { tableId },
    );
    await server.idle();
    const guest = server.client();
    await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Mina",
      locale: "en",
    });
    expect(await guest.fail(API.changePassword, change("anything"))).toEqual({
      status: 403,
      code: "forbidden",
    });
  });

  it("does not change a password that was reset in the meantime", async () => {
    // The call checked the old password. Before it writes, the
    // password is set anew from a reset link.
    const row = await server.db
      .selectFrom("users")
      .selectAll()
      .where("email", "=", SARA.email)
      .executeTakeFirstOrThrow();
    await server.client().ok(API.forgotPassword, { email: SARA.email });
    await server.idle();
    await server.client().ok(API.resetPassword, {
      token: linkToken(server.mailer.last(SARA.email)),
      password: "set by the reset link",
    });
    const { changePassword } =
      await import("../src/accounts/password-change.ts");
    await expect(
      changePassword(server.ctx, row, "the token of some login", {
        currentPassword: SARA.password,
        newPassword: NEW,
      }),
    ).rejects.toMatchObject({ code: "wrong_password" });
    await logIn("set by the reset link");
  });
});
