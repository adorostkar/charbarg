import { API } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

describe("site settings", () => {
  let server: TestServer;
  beforeEach(async () => {
    server = await startTestServer();
    await server.makeAdmin();
  });
  afterEach(() => server.close());

  const admin = async () => {
    const browser = server.client();
    await browser.ok(API.login, {
      email: ADMIN.email,
      password: ADMIN.password,
    });
    return browser;
  };

  it("starts with the euro and 2 invites per member", async () => {
    const browser = await admin();
    expect(await browser.ok(API.getAdminSettings)).toEqual({
      currency: "EUR",
      inviteLimit: 2,
    });
    expect((await browser.ok(API.getSite)).currency).toEqual({
      code: "EUR",
      decimals: 2,
    });
  });

  it("keeps a number that the admin chose, and follows the default where none was chosen", async () => {
    const browser = await admin();
    const stored = () =>
      server.db.selectFrom("settings").selectAll().orderBy("key").execute();
    // Nothing is stored until the admin saves it.
    expect(await stored()).toEqual([]);
    // A change of the currency alone stores no number: the number of
    // such a site is the default, also when the default changes.
    await browser.ok(API.updateAdminSettings, { currency: "USD" });
    expect(await stored()).toEqual([{ key: "currency", value: '"USD"' }]);
    expect((await browser.ok(API.getAdminSettings)).inviteLimit).toBe(2);
    // A number that the admin chose is stored and holds, whatever the
    // default is. Here it is the old default.
    await browser.ok(API.updateAdminSettings, { inviteLimit: 5 });
    expect(await stored()).toEqual([
      { key: "currency", value: '"USD"' },
      { key: "inviteLimit", value: "5" },
    ]);
    expect((await browser.ok(API.getAdminSettings)).inviteLimit).toBe(5);
  });

  it("lets the admin set the one currency and the invite limit", async () => {
    const browser = await admin();
    expect(
      await browser.ok(API.updateAdminSettings, { currency: "JPY" }),
    ).toEqual({ currency: "JPY", inviteLimit: 2 });
    expect(
      await browser.ok(API.updateAdminSettings, { inviteLimit: 0 }),
    ).toEqual({ currency: "JPY", inviteLimit: 0 });
    // The yen has no cents.
    expect((await browser.ok(API.getSite)).currency).toEqual({
      code: "JPY",
      decimals: 0,
    });
  });

  it("refuses a currency that is not a code, and a negative limit", async () => {
    const browser = await admin();
    for (const change of [
      { currency: "euro" },
      { currency: "eur" },
      { inviteLimit: -1 },
      { inviteLimit: 1.5 },
    ]) {
      expect((await browser.fail(API.updateAdminSettings, change)).code).toBe(
        "bad_request",
      );
    }
    expect(await browser.ok(API.getAdminSettings)).toEqual({
      currency: "EUR",
      inviteLimit: 2,
    });
  });

  it("lets a member read the currency, but not touch the settings", async () => {
    const { browser } = await server.member("Sara");
    expect((await browser.ok(API.getSite)).currency.code).toBe("EUR");
    expect(await browser.fail(API.getAdminSettings)).toEqual({
      status: 403,
      code: "forbidden",
    });
    expect(
      await browser.fail(API.updateAdminSettings, { inviteLimit: 99 }),
    ).toEqual({ status: 403, code: "forbidden" });
    expect((await (await admin()).ok(API.getAdminSettings)).inviteLimit).toBe(
      2,
    );
  });

  it("shows the admin who the members are", async () => {
    const browser = await admin();
    const { browser: sara, user: saraUser } = await server.member("Sara");
    // Sara: one invite that was used, one open, one taken back.
    await sara.ok(API.createInvite, { email: "omid@example.com" });
    const { user: omid } = await server.client().ok(API.signUp, {
      token: linkToken(server.mailer.last("omid@example.com")),
      name: "Omid",
      password: "omid password",
      locale: "fa",
    });
    // (With 2 invites, the one she takes back makes room for the next.)
    const { invite } = await sara.ok(API.createInvite, {
      email: "typo@example.com",
    });
    await sara.ok(API.revokeInvite, undefined, { inviteId: invite.id });
    await sara.ok(API.createInvite, { email: "open@example.com" });

    const { members } = await browser.ok(API.listMembers);
    const adminId = members[0]!.id;
    expect(members).toEqual([
      {
        id: adminId,
        name: "Ali",
        email: ADMIN.email,
        role: "admin",
        joinedAt: expect.any(Number),
        invitedBy: null,
        // The admin has no limit.
        allowance: {
          limit: null,
          own: null,
          used: 1,
          left: null,
          renewedAt: null,
        },
        invitesUsed: 1,
      },
      {
        id: saraUser.id,
        name: "Sara",
        email: "sara@example.com",
        role: "member",
        joinedAt: expect.any(Number),
        invitedBy: { id: adminId, name: "Ali" },
        allowance: { limit: 2, own: null, used: 2, left: 0, renewedAt: null },
        invitesUsed: 2,
      },
      {
        id: omid.id,
        name: "Omid",
        email: "omid@example.com",
        role: "member",
        joinedAt: expect.any(Number),
        invitedBy: { id: saraUser.id, name: "Sara" },
        allowance: { limit: 2, own: null, used: 0, left: 2, renewedAt: null },
        invitesUsed: 0,
      },
    ]);
    // The list holds no password.
    expect(JSON.stringify(members)).not.toContain("argon2");
    // It is only for the admin.
    expect(await sara.fail(API.listMembers)).toEqual({
      status: 403,
      code: "forbidden",
    });
    expect((await server.client().fail(API.listMembers)).code).toBe(
      "unauthorized",
    );
  });

  it("shows nothing to a person who is not logged in", async () => {
    const stranger = server.client();
    for (const endpoint of [API.getSite, API.getAdminSettings]) {
      expect(await stranger.fail(endpoint)).toEqual({
        status: 401,
        code: "unauthorized",
      });
    }
    expect(
      await stranger.fail(API.updateAdminSettings, { currency: "USD" }),
    ).toEqual({ status: 401, code: "unauthorized" });
  });
});
