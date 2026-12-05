import { readFileSync } from "node:fs";
import { API } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/accounts/passwords.ts";
import { adminHint } from "../src/admin-hint.ts";
import { runCli } from "../src/cli.ts";
import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import { ADMIN, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const DAY = 24 * 60 * 60 * 1000;

describe("passwords", () => {
  it("stores a salted Argon2id hash, never the password", async () => {
    const first = await hashPassword("correct horse");
    const second = await hashPassword("correct horse");
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toContain("correct horse");
    expect(first).not.toBe(second);
    expect(await verifyPassword(first, "correct horse")).toBe(true);
    expect(await verifyPassword(first, "correct horse ")).toBe(false);
    expect(await verifyPassword("not a hash", "correct horse")).toBe(false);
  });
});

describe("login", () => {
  let server: TestServer;
  beforeEach(async () => {
    server = await startTestServer();
    await server.makeAdmin();
  });
  afterEach(() => server.close());

  const login = { email: ADMIN.email, password: ADMIN.password };

  it("logs in with email and password, and out again", async () => {
    const browser = server.client();
    expect(await browser.ok(API.getSession)).toEqual({ user: null });

    const { user } = await browser.ok(API.login, {
      email: " Admin@Example.com ",
      password: ADMIN.password,
    });
    expect(user).toMatchObject({
      email: ADMIN.email,
      name: "Ali",
      role: "admin",
      locale: "en",
      guestTableId: null,
    });
    expect(await browser.ok(API.getSession)).toEqual({ user });

    // Another browser is not logged in.
    expect(await server.client().ok(API.getSession)).toEqual({ user: null });

    await browser.ok(API.logout);
    expect(browser.cookie).toBeNull();
    expect(await browser.ok(API.getSession)).toEqual({ user: null });
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const browser = server.client();
    const wrong = await browser.fail(API.login, { ...login, password: "nope" });
    const unknown = await browser.fail(API.login, {
      email: "nobody@example.com",
      password: ADMIN.password,
    });
    expect(wrong).toEqual({ status: 401, code: "invalid_credentials" });
    expect(unknown).toEqual(wrong);
    expect(browser.cookie).toBeNull();
  });

  it("sets a cookie that scripts and other sites cannot use", async () => {
    const response = await server.client().raw(API.login, login);
    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toMatch(/^charbarg_session=/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Path=/");
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("keeps only a hash of the cookie in the database", async () => {
    const browser = server.client();
    await browser.ok(API.login, login);
    const secret = browser.cookie!.split("=")[1]!;
    const rows = await server.db.selectFrom("sessions").selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it("ends a login that was not used for 30 days", async () => {
    const browser = server.client();
    await browser.ok(API.login, login);
    server.advance(29 * DAY);
    expect((await browser.ok(API.getSession)).user).not.toBeNull();
    // It was used on day 29, so it lives 30 more days from then.
    server.advance(29 * DAY);
    expect((await browser.ok(API.getSession)).user).not.toBeNull();
    server.advance(31 * DAY);
    expect(await browser.ok(API.getSession)).toEqual({ user: null });
  });

  it("refuses a cookie that the server did not make", async () => {
    const browser = server.client();
    browser.cookie = "charbarg_session=made-up-value";
    expect(await browser.ok(API.getSession)).toEqual({ user: null });
    expect(await browser.fail(API.updateMe, { name: "X" })).toEqual({
      status: 401,
      code: "unauthorized",
    });
  });

  it("stops guessing a password: 10 tries per account from one address", async () => {
    const attacker = server.client("10.9.9.9");
    for (let i = 0; i < 10; i++) {
      const refused = await attacker.fail(API.login, {
        ...login,
        password: `guess ${i}`,
      });
      expect(refused.code).toBe("invalid_credentials");
    }
    // Now even the right password is refused, from that address.
    expect(await attacker.fail(API.login, login)).toEqual({
      status: 429,
      code: "rate_limited",
    });
    // The owner, at another address, is not locked out.
    await server.client("10.1.1.1").ok(API.login, login);
    // That good login does not lift the lock of the one who guesses.
    expect((await attacker.fail(API.login, login)).code).toBe("rate_limited");
    // After the window that address may try again.
    server.advance(16 * 60 * 1000);
    await attacker.ok(API.login, login);
  });

  it("stops a guesser with many addresses: 100 tries per account", async () => {
    // Ten addresses, each up to its own lock, make 100 wrong tries.
    for (let address = 0; address < 10; address++) {
      const attacker = server.client(`10.9.9.${address}`);
      for (let i = 0; i < 10; i++) {
        const refused = await attacker.fail(API.login, {
          ...login,
          password: `guess ${address} ${i}`,
        });
        expect(refused.code).toBe("invalid_credentials");
      }
      // An address that is locked adds nothing to the count of the
      // account, however often it tries.
      for (let i = 0; i < 3; i++) {
        expect((await attacker.fail(API.login, login)).code).toBe(
          "rate_limited",
        );
      }
    }
    // Now the account is closed for every address, for the window.
    expect((await server.client("10.1.1.1").fail(API.login, login)).code).toBe(
      "rate_limited",
    );
    server.advance(16 * 60 * 1000);
    await server.client("10.1.1.1").ok(API.login, login);
  });

  it("stops one address that tries many accounts: 30 tries", async () => {
    const attacker = server.client("10.9.9.9");
    for (let i = 0; i < 30; i++) {
      await attacker.fail(API.login, {
        email: `user${i}@example.com`,
        password: "guess",
      });
    }
    expect((await attacker.fail(API.login, login)).code).toBe("rate_limited");
    // Other addresses are not touched.
    await server.client("10.1.1.1").ok(API.login, login);
  });

  it("does not count good logins against the account", async () => {
    for (let i = 0; i < 12; i++) await server.client().ok(API.login, login);
  });

  it("changes my name and language", async () => {
    const browser = server.client();
    await browser.ok(API.login, login);
    const { user } = await browser.ok(API.updateMe, {
      name: " علی ",
      locale: "fa",
    });
    expect(user).toMatchObject({ name: "علی", locale: "fa" });
    expect((await browser.ok(API.getSession)).user).toEqual(user);
    // The marks that turn the text around are taken out of a name. The
    // joiner of Persian stays.
    const turned = await browser.ok(API.updateMe, {
      name: "می\u200Cنا\u202Eexe.gpj",
    });
    expect(turned.user.name).toBe("می\u200Cناexe.gpj");
    expect((await browser.fail(API.updateMe, { name: "\u202E" })).code).toBe(
      "bad_request",
    );
    expect((await browser.fail(API.updateMe, { locale: "de" })).code).toBe(
      "bad_request",
    );
  });
});

describe("requests", () => {
  let server: TestServer;
  beforeEach(async () => {
    server = await startTestServer();
    await server.makeAdmin();
  });
  afterEach(() => server.close());

  it("refuses a request that a page of another site makes", async () => {
    const browser = server.client();
    const login = { email: ADMIN.email, password: ADMIN.password };
    expect(
      await browser.fail(
        API.login,
        login,
        {},
        { origin: "https://evil.example" },
      ),
    ).toEqual({ status: 403, code: "forbidden" });
    const own = await browser.raw(API.login, login, {
      origin: "https://cards.example.com",
    });
    expect(own.statusCode).toBe(200);
  });

  it("answers a broken body and an unknown address with a clear error", async () => {
    const browser = server.client();
    expect(await browser.fail(API.login, { email: "x" })).toEqual({
      status: 400,
      code: "bad_request",
    });
    const notJson = await server.app.inject({
      method: "POST",
      url: API.login.path,
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(notJson.statusCode).toBe(400);
    expect(notJson.json().error.code).toBe("bad_request");
    const missing = await server.app.inject({ url: "/api/nothing" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("not_found");
  });

  it("accepts a call with no body that still says it is JSON", async () => {
    const response = await server.app.inject({
      method: "POST",
      url: API.logout.path,
      headers: { "content-type": "application/json", "content-length": "0" },
    });
    expect(response.statusCode).toBe(200);
  });

  it("believes the proxy about the client address only when told to", async () => {
    // 30 bad logins from the proxy 10.0.0.5, which says it speaks for
    // these clients. Who is blocked after that?
    const spoofed = "198.51.100.66, 203.0.113.7";
    const blockedAfter = async (trustProxy: string) => {
      const proxied = await startTestServer({
        env: { TRUST_PROXY: trustProxy },
      });
      try {
        const bad = { email: "a@example.com", password: "x" };
        const proxy = proxied.client("10.0.0.5");
        for (let i = 0; i < 30; i++) {
          await proxy.fail(
            API.login,
            { ...bad, email: `u${i}@example.com` },
            {},
            { "x-forwarded-for": spoofed },
          );
        }
        const codeFor = async (ip: string, forwardedFor?: string) =>
          (
            await proxied
              .client(ip)
              .fail(
                API.login,
                bad,
                {},
                forwardedFor ? { "x-forwarded-for": forwardedFor } : {},
              )
          ).code;
        return {
          proxyItself: await codeFor("10.0.0.5"),
          lastHop: await codeFor("10.0.0.5", "203.0.113.7"),
          firstHop: await codeFor("10.0.0.5", "198.51.100.66"),
        };
      } finally {
        await proxied.close();
      }
    };

    // No trust: the header is ignored, so 10.0.0.5 itself is blocked.
    expect(await blockedAfter("false")).toEqual({
      proxyItself: "rate_limited",
      lastHop: "rate_limited",
      firstHop: "rate_limited",
    });
    // One proxy: the address that nginx saw counts. The part of the header
    // that the client can make up does not.
    expect(await blockedAfter("1")).toEqual({
      proxyItself: "invalid_credentials",
      lastHop: "rate_limited",
      firstHop: "invalid_credentials",
    });
  });
});

describe("admin command", () => {
  let server: TestServer;
  beforeEach(async () => {
    server = await startTestServer();
  });
  afterEach(() => server.close());

  const run = async (args: string[], password = "a good password") => {
    const lines: string[] = [];
    const code = await runCli(args, {
      env: { DATABASE_URL: server.database.url },
      out: (line) => lines.push(line),
      askPassword: async () => password,
    });
    return { code, text: lines.join("\n") };
  };
  const create = [
    "create-admin",
    "--email",
    "Boss@Example.com",
    "--name",
    "Boss",
  ];

  it("makes the first account, and it can log in", async () => {
    expect(await run(create)).toEqual({
      code: 0,
      text: "Made the admin account boss@example.com.",
    });
    const { user } = await server.client().ok(API.login, {
      email: "boss@example.com",
      password: "a good password",
    });
    expect(user.role).toBe("admin");
  });

  it("refuses a second admin", async () => {
    await run(create);
    const again = await run([
      "create-admin",
      "--email",
      "other@example.com",
      "--name",
      "Other",
    ]);
    expect(again.code).toBe(1);
    expect(again.text).toContain("already an admin");
    const admins = await server.db
      .selectFrom("users")
      .select("email")
      .execute();
    expect(admins).toEqual([{ email: "boss@example.com" }]);
  });

  it("makes one admin when the command runs twice at the same moment", async () => {
    const both = await Promise.all([
      run(create),
      run(["create-admin", "--email", "other@example.com", "--name", "Other"]),
    ]);
    expect(both.map((r) => r.code).sort()).toEqual([0, 1]);
    expect(both.find((r) => r.code === 1)!.text).toContain("already an admin");
    const admins = await server.db
      .selectFrom("users")
      .select("id")
      .where("role", "=", "admin")
      .execute();
    expect(admins).toHaveLength(1);
  });

  it("refuses a weak password or a bad email", async () => {
    expect((await run(create, "short")).code).toBe(1);
    expect(
      (await run(["create-admin", "--email", "boss", "--name", "Boss"])).code,
    ).toBe(1);
    expect(await server.db.selectFrom("users").selectAll().execute()).toEqual(
      [],
    );
  });
});

describe("the login cookie of an https site", () => {
  it("is for https only, also when the address is typed in capital letters", async () => {
    for (const [PUBLIC_URL, secure] of [
      ["HTTPS://cards.example.com", true],
      ["http://localhost:3000", false],
    ] as const) {
      const server = await startTestServer({ env: { PUBLIC_URL } });
      try {
        await server.makeAdmin();
        const response = await server.client().raw(API.login, {
          email: ADMIN.email,
          password: ADMIN.password,
        });
        expect(response.statusCode).toBe(200);
        const cookie = String(response.headers["set-cookie"]);
        expect(cookie).toMatch(/^charbarg_session=/);
        expect(cookie.includes("Secure")).toBe(secure);
      } finally {
        await server.close();
      }
    }
  });
});

describe("a test server with the rate limits off", () => {
  it("refuses nothing for too many tries, and says so in its log", async () => {
    const server = await startTestServer({
      env: { RATE_LIMITS: "off", PUBLIC_URL: "http://localhost:3000" },
    });
    try {
      await server.admin();
      const browser = server.client("10.9.9.9");
      // With the limits on, the 11th wrong password and the 21st bad
      // link are refused with "rate_limited".
      for (let i = 0; i < 110; i++) {
        expect(
          (
            await browser.fail(API.login, {
              email: ADMIN.email,
              password: `guess ${i}`,
            })
          ).code,
        ).toBe("invalid_credentials");
        expect(
          (await browser.fail(API.checkInvite, { token: "x".repeat(43) })).code,
        ).toBe("invalid_token");
      }
    } finally {
      await server.close();
    }

    const said: string[] = [];
    const log = {
      info: () => {},
      warn: (m: string) => said.push(m),
      error: () => {},
    };
    const parts = {
      db: null as never,
      mailer: null as never,
      now: Date.now,
      log,
    };
    createContext({ ...parts, config: loadConfig({ RATE_LIMITS: "off" }) });
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("RATE LIMITS ARE OFF");
    // A server with the limits on says nothing.
    createContext({ ...parts, config: loadConfig({}) });
    expect(said).toHaveLength(1);
  });
});

describe("the hint of a server with no admin account", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");
  const ARGS = 'create-admin --email you@example.com --name "Your name"';

  it("gives the command of the README when the server was started through npm", () => {
    const command = `npm run cli -w @charbarg/server -- ${ARGS}`;
    const hint = adminHint({ npm_lifecycle_event: "start" });
    expect(hint).toBe(
      `There is no admin account yet. Make one with: ${command}`,
    );
    // The same command as in the README of the server.
    expect(read("../README.md")).toContain(command);
  });

  it("gives the command of the deploy guide when it was started straight with node", () => {
    const command = `docker compose exec app node src/cli.ts ${ARGS}`;
    const hint = adminHint({});
    expect(hint).toContain(`Make one with: ${command}`);
    expect(hint).toContain(`(without Docker: node src/cli.ts ${ARGS})`);
    // In a container there is no npm script to call.
    expect(hint).not.toContain("npm run");
    // The same command as in the deploy guide.
    expect(read("../../../docs/deploy.md")).toContain(command);
  });
});
