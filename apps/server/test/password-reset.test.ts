import { API } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const MINUTE = 60_000;

describe("password reset", () => {
  let server: TestServer;
  beforeEach(async () => {
    server = await startTestServer();
    await server.makeAdmin();
  });
  afterEach(() => server.close());

  const forgot = async (email: string = ADMIN.email, ip?: string) => {
    await server.client(ip).ok(API.forgotPassword, { email });
    await server.idle();
    return server.mailer.last(email);
  };
  const login = (password: string) =>
    server.client().ok(API.login, { email: ADMIN.email, password });

  it("sends a link that sets a new password", async () => {
    const mail = await forgot();
    expect(mail!.subject).toBe("Reset your Charbarg password");
    expect(mail!.text).toContain("https://cards.example.com/reset-password/");
    await server.client().ok(API.resetPassword, {
      token: linkToken(mail),
      password: "a brand new password",
    });
    await login("a brand new password");
    expect(
      (
        await server
          .client()
          .fail(API.login, { email: ADMIN.email, password: ADMIN.password })
      ).code,
    ).toBe("invalid_credentials");
  });

  it("writes the mail in the language of the account", async () => {
    await (await server.admin()).ok(API.updateMe, { locale: "fa" });
    const mail = await forgot();
    expect(mail!.subject).toBe("رمز عبور تازه برای چهاربرگ");
  });

  it("lets a reset link work only once", async () => {
    const token = linkToken(await forgot());
    await server
      .client()
      .ok(API.resetPassword, { token, password: "first new password" });
    expect(
      await server
        .client()
        .fail(API.resetPassword, { token, password: "second new password" }),
    ).toEqual({ status: 400, code: "invalid_token" });
    await login("first new password");
  });

  it("refuses a reset link after 60 minutes", async () => {
    const token = linkToken(await forgot());
    server.advance(61 * MINUTE);
    expect(
      (
        await server
          .client()
          .fail(API.resetPassword, { token, password: "a new password" })
      ).code,
    ).toBe("invalid_token");
    await login(ADMIN.password);
  });

  it("makes an older link useless when a newer one is asked for", async () => {
    const older = linkToken(await forgot());
    const newer = linkToken(await forgot());
    expect(newer).not.toBe(older);
    expect(
      (
        await server
          .client()
          .fail(API.resetPassword, { token: older, password: "a new password" })
      ).code,
    ).toBe("invalid_token");
    await server
      .client()
      .ok(API.resetPassword, { token: newer, password: "a new password" });
  });

  it("lets one link change the password once when used twice at the same moment", async () => {
    const token = linkToken(await forgot());
    const replies = await Promise.all(
      ["first new password", "second new password"].map((password) =>
        server.client().raw(API.resetPassword, { token, password }),
      ),
    );
    expect(replies.map((r) => r.statusCode).sort()).toEqual([200, 400]);
  });

  it("logs out every device when the password is reset", async () => {
    const phone = await server.admin();
    const laptop = await server.admin();
    await server.client().ok(API.resetPassword, {
      token: linkToken(await forgot()),
      password: "a new password",
    });
    expect(await phone.ok(API.getSession)).toEqual({ user: null });
    expect(await laptop.ok(API.getSession)).toEqual({ user: null });
  });

  it("lifts the lock from wrong logins", async () => {
    for (let i = 0; i < 10; i++) {
      await server
        .client()
        .fail(API.login, { email: ADMIN.email, password: `guess ${i}` });
    }
    expect(
      (
        await server
          .client()
          .fail(API.login, { email: ADMIN.email, password: ADMIN.password })
      ).code,
    ).toBe("rate_limited");
    await server.client().ok(API.resetPassword, {
      token: linkToken(await forgot()),
      password: "a new password",
    });
    await login("a new password");
  });

  it("answers the same for an unknown email, and sends nothing", async () => {
    const reply = await server
      .client()
      .raw(API.forgotPassword, { email: "nobody@example.com" });
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toEqual({});
    await server.idle();
    expect(server.mailer.outbox).toEqual([]);
  });

  it("does not make a known email wait for its lookup or its mail", async () => {
    // A mail server that hangs. The lookup, the database write and the
    // mail are one piece of work. If the reply waited for that work, this
    // call would hang too.
    let release: (() => void) | undefined;
    server.mailer.send = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const reply = await server
      .client()
      .raw(API.forgotPassword, { email: ADMIN.email });
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toEqual({});
    // The work goes on after the reply, up to the mail. Let it end.
    await vi.waitFor(() => expect(release).toBeDefined());
    release!();
  });

  it("refuses a made-up link and a weak new password", async () => {
    const browser = server.client();
    expect(
      (
        await browser.fail(API.resetPassword, {
          token: "x".repeat(43),
          password: "a new password",
        })
      ).code,
    ).toBe("invalid_token");
    expect(
      (
        await browser.fail(API.resetPassword, {
          token: linkToken(await forgot()),
          password: "short",
        })
      ).code,
    ).toBe("bad_request");
    await login(ADMIN.password);
  });

  it("keeps only a hash of the link in the database", async () => {
    const token = linkToken(await forgot());
    const rows = await server.db
      .selectFrom("password_resets")
      .selectAll()
      .execute();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("sends at most 3 reset mails per account in an hour", async () => {
    for (let i = 0; i < 5; i++) await forgot(ADMIN.email, `10.0.1.${i}`);
    expect(server.mailer.outbox).toHaveLength(3);
    server.advance(61 * MINUTE);
    await forgot();
    expect(server.mailer.outbox).toHaveLength(4);
  });

  it("stops one address that asks for many resets: 10 per hour", async () => {
    const attacker = server.client("10.9.9.9");
    for (let i = 0; i < 10; i++) {
      await attacker.ok(API.forgotPassword, { email: `u${i}@example.com` });
    }
    expect(
      await attacker.fail(API.forgotPassword, { email: ADMIN.email }),
    ).toEqual({ status: 429, code: "rate_limited" });
    await server.idle();
    expect(server.mailer.outbox).toEqual([]);
  });

  it("stops guessing of reset links: 20 tries per address", async () => {
    const token = linkToken(await forgot());
    const attacker = server.client("10.9.9.9");
    for (let i = 0; i < 20; i++) {
      await attacker.fail(API.resetPassword, {
        token: `${i}`.padStart(43, "g"),
        password: "a new password",
      });
    }
    expect(
      await attacker.fail(API.resetPassword, {
        token,
        password: "a new password",
      }),
    ).toEqual({ status: 429, code: "rate_limited" });
    await login(ADMIN.password);
  });
});
