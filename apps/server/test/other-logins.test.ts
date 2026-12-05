import { API, CLOSE_CODES } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Client, startTestServer } from "./helpers/server.ts";
import { LobbySocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const DAY = 24 * 60 * 60 * 1000;
const SARA = { email: "sara@example.com", password: "Sara password" };

describe("my other logins", () => {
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

  const logIn = async () => {
    const browser = server.client();
    await browser.ok(API.login, SARA);
    return browser;
  };
  const lobbySocket = async (browser: Client) => {
    const socket = new LobbySocket(server.address!, browser);
    sockets.push(socket);
    await socket.waitFor((m) => m.type === "tables");
    return socket;
  };
  const others = async (browser: Client) =>
    (await browser.ok(API.getOtherLogins)).others;

  it("counts the other logins of my account, not this one and not those of others", async () => {
    // The admin is logged in too. That is not a login of Sara.
    await server.admin();
    expect(await others(sara)).toBe(0);
    const laptop = await logIn();
    const phone = await logIn();
    expect(await others(sara)).toBe(2);
    expect(await others(laptop)).toBe(2);
    // A device that logs out is not counted any more.
    await phone.ok(API.logout);
    expect(await others(sara)).toBe(1);
    // A login that ran out is not counted either: the laptop is not
    // used for 31 days, this browser is used every day.
    for (let day = 0; day < 31; day++) {
      server.advance(DAY);
      await sara.ok(API.getSession);
    }
    expect(await others(sara)).toBe(0);
    expect((await laptop.ok(API.getSession)).user).toBeNull();
  });

  it("signs out everywhere else, closes the sockets there, and keeps this login", async () => {
    const laptop = await logIn();
    const phone = await logIn();
    const admin = await server.admin();
    const here = await lobbySocket(sara);
    const there = [await lobbySocket(laptop), await lobbySocket(phone)];
    const adminSocket = await lobbySocket(admin);

    expect(await sara.ok(API.endOtherLogins)).toEqual({ others: 0 });
    for (const socket of there) {
      expect(await socket.closed).toBe(CLOSE_CODES.unauthorized);
    }
    for (const device of [laptop, phone]) {
      expect((await device.ok(API.getSession)).user).toBeNull();
    }
    expect(await others(sara)).toBe(0);
    // This browser and the logins of other people go on as before.
    expect((await sara.ok(API.getSession)).user).toMatchObject({
      name: "Sara",
    });
    expect((await admin.ok(API.getSession)).user).not.toBeNull();
    await admin.ok(API.createTable, {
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
    for (const socket of [here, adminSocket]) {
      await socket.waitFor(() => socket.names().includes("A new table"));
    }
    // The password is the same: she can log in again on the phone.
    const phoneAgain = await logIn();
    expect(await others(sara)).toBe(1);
    // From the phone she does the same. Now this browser is the other
    // one, and it is logged out.
    expect(await phoneAgain.ok(API.endOtherLogins)).toEqual({ others: 0 });
    expect((await sara.ok(API.getSession)).user).toBeNull();
    expect(await here.closed).toBe(CLOSE_CODES.unauthorized);
    expect((await phoneAgain.ok(API.getSession)).user).not.toBeNull();
  });

  it("needs a login", async () => {
    for (const call of [API.getOtherLogins, API.endOtherLogins]) {
      expect(await server.client().fail(call)).toEqual({
        status: 401,
        code: "unauthorized",
      });
    }
  });
});
