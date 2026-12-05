import { API } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createInvite } from "../src/accounts/invites.ts";
import { databaseKind } from "../src/db/database.ts";
import { holdNthReadTogether, holdReadsTogether } from "./helpers/gate.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const DAY = 24 * 60 * 60 * 1000;

describe("invites and sign-up", () => {
  let server: TestServer;
  let admin: Client;
  beforeEach(async () => {
    server = await startTestServer();
    admin = await server.admin();
  });
  afterEach(() => server.close());

  const newcomer = {
    name: "Sara",
    password: "sara password",
    locale: "fa",
  } as const;
  const invite = async (email: string, from: Client = admin) => {
    await from.ok(API.createInvite, { email });
    return linkToken(server.mailer.last(email));
  };

  it("refuses a sign-up without a valid invite", async () => {
    const stranger = server.client();
    const madeUp = "x".repeat(43);
    expect(
      await stranger.fail(API.signUp, { ...newcomer, token: madeUp }),
    ).toEqual({ status: 400, code: "invalid_token" });
    expect((await stranger.fail(API.signUp, newcomer)).code).toBe(
      "bad_request",
    );
    expect((await stranger.fail(API.checkInvite, { token: madeUp })).code).toBe(
      "invalid_token",
    );
    expect(stranger.cookie).toBeNull();
    const users = await server.db.selectFrom("users").select("role").execute();
    expect(users).toEqual([{ role: "admin" }]);
  });

  it("makes a member from an invite, with the email of the invite", async () => {
    const token = await invite("sara@example.com");
    const browser = server.client();
    expect(await browser.ok(API.checkInvite, { token })).toEqual({
      email: "sara@example.com",
      invitedBy: "Ali",
    });
    const { user } = await browser.ok(API.signUp, { ...newcomer, token });
    expect(user).toMatchObject({
      email: "sara@example.com",
      name: "Sara",
      role: "member",
      locale: "fa",
    });
    // The new member is logged in at once, and can log in later.
    expect((await browser.ok(API.getSession)).user).toEqual(user);
    await server.client().ok(API.login, {
      email: "sara@example.com",
      password: newcomer.password,
    });
    expect((await admin.ok(API.listInvites)).invites[0]).toMatchObject({
      email: "sara@example.com",
      kind: "site",
      table: null,
      status: "joined",
    });
  });

  it("lets a sign-up link work only once", async () => {
    const token = await invite("sara@example.com");
    await server.client().ok(API.signUp, { ...newcomer, token });
    const again = server.client();
    expect(
      await again.fail(API.signUp, { ...newcomer, name: "Thief", token }),
    ).toEqual({ status: 400, code: "invalid_token" });
    expect((await again.fail(API.checkInvite, { token })).code).toBe(
      "invalid_token",
    );
  });

  it("makes one account when one link is used twice at the same moment", async () => {
    const token = await invite("sara@example.com");
    const results = await Promise.allSettled([
      server.client().ok(API.signUp, { ...newcomer, token }),
      server.client().ok(API.signUp, { ...newcomer, token }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const members = await server.db
      .selectFrom("users")
      .select("id")
      .where("role", "=", "member")
      .execute();
    expect(members).toHaveLength(1);
  });

  it("refuses a sign-up link after 7 days", async () => {
    const token = await invite("sara@example.com");
    server.advance(7 * DAY + 1000);
    const browser = server.client();
    expect((await browser.fail(API.checkInvite, { token })).code).toBe(
      "invalid_token",
    );
    expect((await browser.fail(API.signUp, { ...newcomer, token })).code).toBe(
      "invalid_token",
    );
    expect((await admin.ok(API.listInvites)).invites[0]!.status).toBe(
      "expired",
    );
  });

  it("refuses a sign-up link that was taken back", async () => {
    const token = await invite("sara@example.com");
    const [sent] = (await admin.ok(API.listInvites)).invites;
    await admin.ok(API.revokeInvite, undefined, { inviteId: sent!.id });
    expect(
      (await server.client().fail(API.signUp, { ...newcomer, token })).code,
    ).toBe("invalid_token");
    expect((await admin.ok(API.listInvites)).invites[0]!.status).toBe(
      "revoked",
    );
    // It cannot be taken back twice.
    expect(
      (await admin.fail(API.revokeInvite, undefined, { inviteId: sent!.id }))
        .code,
    ).toBe("not_found");
  });

  it("keeps only a hash of the link in the database", async () => {
    const token = await invite("sara@example.com");
    const rows = await server.db.selectFrom("invites").selectAll().execute();
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("stops guessing of links: 20 tries per address", async () => {
    const token = await invite("sara@example.com");
    const attacker = server.client("10.9.9.9");
    for (let i = 0; i < 20; i++) {
      const guess = `${i}`.padStart(43, "g");
      expect(
        (await attacker.fail(API.checkInvite, { token: guess })).code,
      ).toBe("invalid_token");
    }
    // Blocked now, even with the real link, for check and for sign-up.
    expect(await attacker.fail(API.checkInvite, { token })).toEqual({
      status: 429,
      code: "rate_limited",
    });
    expect((await attacker.fail(API.signUp, { ...newcomer, token })).code).toBe(
      "rate_limited",
    );
    // The invited person, at another address, is not touched.
    await server.client("10.1.1.1").ok(API.signUp, { ...newcomer, token });
  });

  it("lets a member invite up to the limit the admin sets", async () => {
    await admin.ok(API.updateAdminSettings, { inviteLimit: 2 });
    const { browser: sara } = await server.member("Sara");
    await invite("one@example.com", sara);
    await invite("two@example.com", sara);
    expect(
      await sara.fail(API.createInvite, { email: "three@example.com" }),
    ).toEqual({ status: 409, code: "invite_limit_reached" });
    expect(await sara.ok(API.listInvites)).toMatchObject({ limit: 2, used: 2 });
    expect(server.mailer.last("three@example.com")).toBeUndefined();

    // A raised limit gives more invites.
    await admin.ok(API.updateAdminSettings, { inviteLimit: 3 });
    await invite("three@example.com", sara);
    // A limit of zero stops all invites by members.
    await admin.ok(API.updateAdminSettings, { inviteLimit: 0 });
    const { browser: omid } = await server.member("Omid");
    expect(
      (await omid.fail(API.createInvite, { email: "x@example.com" })).code,
    ).toBe("invite_limit_reached");
  });

  it("counts used invites, and frees invites that ran out or were taken back", async () => {
    await admin.ok(API.updateAdminSettings, { inviteLimit: 2 });
    const { browser: sara } = await server.member("Sara");
    const used = await invite("one@example.com", sara);
    // Another name than the one of the member who invites.
    await server
      .client()
      .ok(API.signUp, { ...newcomer, name: "Soraya", token: used });
    await invite("two@example.com", sara);
    expect(
      (await sara.fail(API.createInvite, { email: "x@example.com" })).code,
    ).toBe("invite_limit_reached");

    // Taking one back frees a place. The used one stays counted.
    const pending = (await sara.ok(API.listInvites)).invites.find(
      (i) => i.status === "waiting",
    )!;
    await sara.ok(API.revokeInvite, undefined, { inviteId: pending.id });
    expect((await sara.ok(API.listInvites)).used).toBe(1);
    await invite("three@example.com", sara);
    expect(
      (await sara.fail(API.createInvite, { email: "x@example.com" })).code,
    ).toBe("invite_limit_reached");

    // An invite that ran out frees its place too.
    server.advance(8 * DAY);
    expect((await sara.ok(API.listInvites)).used).toBe(1);
    await invite("four@example.com", sara);
  });

  it("holds the limit when many invites are sent at the same moment", async () => {
    await admin.ok(API.updateAdminSettings, { inviteLimit: 2 });
    const { user } = await server.member("Sara");
    const sara = await server.db
      .selectFrom("users")
      .selectAll()
      .where("id", "=", user.id)
      .executeTakeFirstOrThrow();
    const emails = [1, 2, 3, 4, 5, 6].map((n) => `friend${n}@example.com`);

    // On PostgreSQL, make the six calls overlap for sure. A member's call
    // reads the invites twice before it writes: is there an open invite
    // for this email, and how many invites did I use. Each call is held
    // after its count until all six have counted. So all six have seen
    // "0 used" before any of them writes. Without the rule in createInvite
    // all six then go through. SQLite runs one transaction at a time: the
    // calls cannot overlap there, so on SQLite this test cannot fail and
    // only shows the result.
    const gated =
      databaseKind(server.database.url) === "postgres"
        ? holdNthReadTogether("invites", 2, emails.length)
        : null;
    const outcomes = await Promise.allSettled(
      emails.map((email) =>
        createInvite(
          {
            ...server.ctx,
            db: gated ? server.db.withPlugin(gated()) : server.db,
          },
          sara,
          email,
          "en",
        ),
      ),
    );
    const codes = outcomes
      .map((o) =>
        o.status === "fulfilled" ? "ok" : (o.reason as { code?: string }).code,
      )
      .sort();
    expect(codes).toEqual([
      ...Array(4).fill("invite_limit_reached"),
      "ok",
      "ok",
    ]);
    const saraBrowser = server.client();
    await saraBrowser.ok(API.login, {
      email: "sara@example.com",
      password: "Sara password",
    });
    expect(await saraBrowser.ok(API.listInvites)).toMatchObject({
      limit: 2,
      used: 2,
    });
  });

  it("makes one open invite when several people invite one email at the same moment", async () => {
    for (const name of ["Sara", "Omid", "Mina"]) await server.member(name);
    const inviters = await server.db.selectFrom("users").selectAll().execute();
    expect(inviters).toHaveLength(4);

    // On PostgreSQL, make the four calls overlap for sure: each one is held
    // after its check ("no open invite for this email") until all four
    // have done that check. Without the rule in createInvite all four then
    // write. Through HTTP, or just called together, the calls do not
    // overlap enough, and the test would pass with or without the rule.
    // SQLite runs one transaction at a time: the calls cannot overlap
    // there, so on SQLite this test cannot fail and only shows the result.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("invites", inviters.length))
        : server.db;
    const outcomes = await Promise.allSettled(
      inviters.map((inviter) =>
        createInvite({ ...server.ctx, db }, inviter, "new@example.com", "en"),
      ),
    );

    const codes = outcomes
      .map((o) =>
        o.status === "fulfilled" ? "ok" : (o.reason as { code?: string }).code,
      )
      .sort();
    expect(codes).toEqual([
      "already_invited",
      "already_invited",
      "already_invited",
      "ok",
    ]);
    const open = await server.db
      .selectFrom("invites")
      .select("id")
      .where("email", "=", "new@example.com")
      .execute();
    expect(open).toHaveLength(1);
  });

  it("gives the admin no limit", async () => {
    await admin.ok(API.updateAdminSettings, { inviteLimit: 1 });
    for (const name of ["a", "b", "c"]) await invite(`${name}@example.com`);
    expect(await admin.ok(API.listInvites)).toMatchObject({
      limit: null,
      used: 3,
    });
  });

  it("refuses an invite for a member, and a second open invite", async () => {
    await server.member("Sara");
    expect(
      await admin.fail(API.createInvite, { email: "SARA@example.com" }),
    ).toEqual({ status: 409, code: "already_member" });
    await invite("new@example.com");
    expect(
      (await admin.fail(API.createInvite, { email: "new@example.com" })).code,
    ).toBe("already_invited");
  });

  it("lets a member take back only their own invites", async () => {
    await invite("new@example.com");
    const [sent] = (await admin.ok(API.listInvites)).invites;
    const { browser: sara } = await server.member("Sara");
    expect(
      (await sara.fail(API.revokeInvite, undefined, { inviteId: sent!.id }))
        .code,
    ).toBe("not_found");
    expect((await sara.ok(API.listInvites)).invites).toEqual([]);
  });

  it("needs a login to invite", async () => {
    const stranger = server.client();
    expect(
      await stranger.fail(API.createInvite, { email: "x@example.com" }),
    ).toEqual({ status: 401, code: "unauthorized" });
    expect((await stranger.fail(API.listInvites)).code).toBe("unauthorized");
  });

  it("writes the invite in the language of the sender, or the one asked for", async () => {
    await admin.ok(API.createInvite, { email: "en@example.com" });
    expect(server.mailer.last("en@example.com")!.subject).toBe(
      "Ali invites you to Charbarg",
    );
    await admin.ok(API.createInvite, { email: "fa@example.com", locale: "fa" });
    expect(server.mailer.last("fa@example.com")!.subject).toContain("چهاربرگ");
    await admin.ok(API.updateMe, { locale: "fa" });
    await admin.ok(API.createInvite, { email: "fa2@example.com" });
    const mail = server.mailer.last("fa2@example.com")!;
    expect(mail.subject).toContain("چهاربرگ");
    expect(mail.text).toContain("https://cards.example.com/join/");
  });

  it("uses up no invite when the mail cannot be sent", async () => {
    await admin.ok(API.updateAdminSettings, { inviteLimit: 1 });
    const { browser: sara } = await server.member("Sara");
    const send = server.mailer.send.bind(server.mailer);
    server.mailer.send = async () => {
      throw new Error("mail server is down");
    };
    expect(
      await sara.fail(API.createInvite, { email: "x@example.com" }),
    ).toEqual({
      status: 502,
      code: "mail_failed",
    });
    server.mailer.send = send;
    expect((await sara.ok(API.listInvites)).used).toBe(0);
    await invite("x@example.com", sara);
  });
});
