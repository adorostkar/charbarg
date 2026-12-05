import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseKind } from "../src/db/database.ts";
import { joinAsGuest } from "../src/tables/invites.ts";
import { holdReadsTogether } from "./helpers/gate.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const HOUR = 60 * 60 * 1000;

const hokmTable: CreateTableRequest = {
  game: "hokm",
  variant: null,
  name: "Friday night",
  visibility: "private",
  botsAllowed: true,
  voice: true,
  turnSeconds: null,
  stake: 0,
  options: {},
};

describe("table invites and guests", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let tableId: string;
  beforeEach(async () => {
    server = await startTestServer();
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    tableId = (await ali.ok(API.createTable, hokmTable)).table.id;
  });
  afterEach(() => server.close());

  const id = () => ({ tableId });
  const names = async (who: Client) =>
    (await who.ok(API.listTables)).tables.map((table) => table.name);
  /** Invite an email with no account and come in with the link. */
  const guest = async (email: string, name: string) => {
    await ali.ok(API.inviteToTable, { email }, id());
    const browser = server.client();
    const { user } = await browser.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last(email)),
      name,
      locale: "en",
    });
    return { browser, user };
  };

  it("shows a private table to a member who was invited, and to no other member", async () => {
    expect(await names(sara)).toEqual([]);
    expect((await sara.fail(API.getTable, undefined, id())).code).toBe(
      "not_found",
    );

    await ali.ok(API.inviteToTable, { email: "Sara@Example.com" }, id());
    const mail = server.mailer.last("sara@example.com")!;
    expect(mail.subject).toBe("Ali invites you to a Hokm table");
    expect(mail.text).toContain(`https://cards.example.com/tables/${tableId}`);

    expect(await names(sara)).toEqual(["Friday night"]);
    const seated = await sara.ok(API.sitDown, {}, id());
    expect(seated.table.you.seat).toBe(1);

    // Omid was not invited: the table does not exist for him.
    expect(await names(omid)).toEqual([]);
    for (const refused of [
      await omid.fail(API.getTable, undefined, id()),
      await omid.fail(API.sitDown, {}, id()),
      await omid.fail(API.inviteToTable, { email: "x@example.com" }, id()),
    ]) {
      expect(refused).toEqual({ status: 404, code: "not_found" });
    }
  });

  it("writes to a member in the language of that member", async () => {
    await sara.ok(API.updateMe, { locale: "fa" });
    await ali.ok(
      API.inviteToTable,
      { email: "sara@example.com", locale: "en" },
      id(),
    );
    expect(server.mailer.last("sara@example.com")!.subject).toContain("حکم");
  });

  it("lets the host and the people at the table invite, and nobody else", async () => {
    const open = (
      await sara.ok(API.createTable, { ...hokmTable, visibility: "open" })
    ).table;
    expect(open.you.canInvite).toBe(true);
    // Omid sees the open table but does not sit at it.
    const seen = (await omid.ok(API.getTable, undefined, { tableId: open.id }))
      .table;
    expect(seen.you.canInvite).toBe(false);
    expect(
      await omid.fail(
        API.inviteToTable,
        { email: "x@example.com" },
        { tableId: open.id },
      ),
    ).toEqual({ status: 403, code: "forbidden" });
    // Once he sits down, he may.
    const seated = (await omid.ok(API.sitDown, {}, { tableId: open.id })).table;
    expect(seated.you.canInvite).toBe(true);
    await omid.ok(
      API.inviteToTable,
      { email: "x@example.com" },
      { tableId: open.id },
    );

    expect(
      await server
        .client()
        .fail(API.inviteToTable, { email: "x@example.com" }, id()),
    ).toEqual({ status: 401, code: "unauthorized" });
  });

  it("opens nothing when the mail cannot be sent", async () => {
    const send = server.mailer.send.bind(server.mailer);
    server.mailer.send = async () => {
      throw new Error("mail server is down");
    };
    expect(
      await ali.fail(API.inviteToTable, { email: "sara@example.com" }, id()),
    ).toEqual({ status: 502, code: "mail_failed" });
    expect(
      (await ali.fail(API.inviteToTable, { email: "new@example.com" }, id()))
        .code,
    ).toBe("mail_failed");
    server.mailer.send = send;
    expect(await names(sara)).toEqual([]);
    expect(
      await server.db.selectFrom("table_invites").selectAll().execute(),
    ).toEqual([]);
  });

  it("stops one person from sending many invites: 30 an hour", async () => {
    // Site invites and table invites count together. Ali sent two site
    // invites already, for Sara and Omid.
    for (let i = 0; i < 28; i++) {
      await ali.ok(
        API.inviteToTable,
        { email: `friend${i}@example.com` },
        id(),
      );
    }
    expect(
      await ali.fail(
        API.inviteToTable,
        { email: "one-more@example.com" },
        id(),
      ),
    ).toEqual({ status: 429, code: "rate_limited" });
    expect(server.mailer.last("one-more@example.com")).toBeUndefined();
    expect(
      (await ali.fail(API.createInvite, { email: "site@example.com" })).code,
    ).toBe("rate_limited");
  });

  it("lets a person with no account in as a guest", async () => {
    await ali.ok(
      API.inviteToTable,
      { email: "mina@example.com", locale: "fa" },
      id(),
    );
    const mail = server.mailer.last("mina@example.com")!;
    expect(mail.subject).toContain("حکم");
    expect(mail.text).toContain("https://cards.example.com/guest/");
    const token = linkToken(mail);

    const browser = server.client();
    // Looking at the link does not use it up.
    for (let i = 0; i < 2; i++) {
      expect(await browser.ok(API.checkGuestInvite, { token })).toEqual({
        table: { id: tableId, name: "Friday night", game: "hokm" },
        invitedBy: "Ali",
      });
    }
    const { user } = await browser.ok(API.joinAsGuest, {
      token,
      name: " Mina ",
      locale: "fa",
    });
    expect(user).toMatchObject({
      name: "Mina",
      email: null,
      role: "guest",
      locale: "fa",
      guestTableId: tableId,
    });
    expect((await browser.ok(API.getSession)).user).toEqual(user);

    // The guest sees the table, sits down, and shows as a guest.
    expect(await names(browser)).toEqual(["Friday night"]);
    const { table } = await browser.ok(API.sitDown, {}, id());
    expect(table.you).toMatchObject({ seat: 1, canInvite: false });
    expect(table.seats[1]).toMatchObject({
      kind: "person",
      user: { name: "Mina" },
      guest: true,
    });
  });

  it("keeps a guest away from every other table and from the rest of the site", async () => {
    const other = (
      await sara.ok(API.createTable, {
        ...hokmTable,
        visibility: "open",
        name: "Open one",
      })
    ).table;
    const secret = (
      await omid.ok(API.createTable, { ...hokmTable, name: "Secret" })
    ).table;
    const { browser: mina } = await guest("mina@example.com", "Mina");

    // Members see the open table. The guest sees only the one of the invite.
    expect((await names(ali)).sort()).toEqual(["Friday night", "Open one"]);
    expect(await names(mina)).toEqual(["Friday night"]);
    for (const table of [other, secret]) {
      const at = { tableId: table.id };
      for (const refused of [
        await mina.fail(API.getTable, undefined, at),
        await mina.fail(API.sitDown, {}, at),
        await mina.fail(API.sitDown, { seat: 1 }, at),
        await mina.fail(API.leaveTable, undefined, at),
      ]) {
        expect(refused).toEqual({ status: 404, code: "not_found" });
      }
    }
    expect(JSON.stringify(await mina.ok(API.listTables))).not.toContain(
      "Open one",
    );

    // Not for guests: open a table, invite to a table, invite to the site,
    // and the pages of the admin.
    for (const refused of [
      await mina.fail(API.createTable, { ...hokmTable, visibility: "open" }),
      await mina.fail(API.inviteToTable, { email: "x@example.com" }, id()),
      await mina.fail(
        API.inviteToTable,
        { email: "x@example.com" },
        { tableId: other.id },
      ),
      await mina.fail(API.createInvite, { email: "x@example.com" }),
      await mina.fail(API.listInvites),
      await mina.fail(API.listMembers),
      await mina.fail(API.getAdminSettings),
    ]) {
      expect(refused).toEqual({ status: 403, code: "forbidden" });
    }
    // A guest has no password: there is no way in but the link.
    expect(
      (
        await server
          .client()
          .fail(API.login, { email: "mina@example.com", password: "x" })
      ).code,
    ).toBe("invalid_credentials");
    const mailsBefore = server.mailer.outbox.length;
    await server.client().ok(API.forgotPassword, { email: "mina@example.com" });
    await server.idle();
    expect(server.mailer.outbox).toHaveLength(mailsBefore);
  });

  it("lets a guest link work only once", async () => {
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, id());
    const token = linkToken(server.mailer.last("mina@example.com"));
    await server
      .client()
      .ok(API.joinAsGuest, { token, name: "Mina", locale: "en" });
    const again = server.client();
    expect(
      await again.fail(API.joinAsGuest, { token, name: "Thief", locale: "en" }),
    ).toEqual({ status: 400, code: "invalid_token" });
    expect((await again.fail(API.checkGuestInvite, { token })).code).toBe(
      "invalid_token",
    );
    expect(again.cookie).toBeNull();
  });

  it("makes one guest when one link is used twice at the same moment", async () => {
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, id());
    const token = linkToken(server.mailer.last("mina@example.com"));
    // Called directly, in the same tick. On PostgreSQL both calls are also
    // held after they looked the link up, until both have done so. So both
    // have seen an unused link before either of them takes it. On SQLite
    // the two calls run one after the other inside the database anyway.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("table_invites", 2))
        : server.db;
    const outcomes = await Promise.allSettled(
      ["Mina", "Thief"].map((name) =>
        joinAsGuest({ ...server.ctx, db }, server.lobby, {
          token,
          name,
          locale: "en",
        }),
      ),
    );
    expect(outcomes.map((o) => o.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const refused = outcomes.find(
      (o) => o.status === "rejected",
    ) as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({
      name: "ApiFailure",
      code: "invalid_token",
    });
    const guests = await server.db
      .selectFrom("users")
      .select("name")
      .where("role", "=", "guest")
      .execute();
    expect(guests).toHaveLength(1);
  });

  it("refuses a guest link after 24 hours, and a made-up one", async () => {
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, id());
    const token = linkToken(server.mailer.last("mina@example.com"));
    const browser = server.client();
    expect(
      (
        await browser.fail(API.joinAsGuest, {
          token: "x".repeat(43),
          name: "X",
          locale: "en",
        })
      ).code,
    ).toBe("invalid_token");
    server.advance(24 * HOUR + 1000);
    expect((await browser.fail(API.checkGuestInvite, { token })).code).toBe(
      "invalid_token",
    );
    expect(
      await browser.fail(API.joinAsGuest, {
        token,
        name: "Mina",
        locale: "en",
      }),
    ).toEqual({ status: 400, code: "invalid_token" });
    expect(browser.cookie).toBeNull();
  });

  it("keeps only a hash of the guest link in the database", async () => {
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, id());
    const token = linkToken(server.mailer.last("mina@example.com"));
    const rows = await server.db
      .selectFrom("table_invites")
      .selectAll()
      .execute();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("stops guessing of guest links: 20 tries per address", async () => {
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, id());
    const token = linkToken(server.mailer.last("mina@example.com"));
    const attacker = server.client("10.9.9.9");
    for (let i = 0; i < 20; i++) {
      await attacker.fail(API.checkGuestInvite, {
        token: `${i}`.padStart(43, "g"),
      });
    }
    expect(await attacker.fail(API.checkGuestInvite, { token })).toEqual({
      status: 429,
      code: "rate_limited",
    });
    expect(
      (
        await attacker.fail(API.joinAsGuest, {
          token,
          name: "Mina",
          locale: "en",
        })
      ).code,
    ).toBe("rate_limited");
    await server
      .client("10.1.1.1")
      .ok(API.joinAsGuest, { token, name: "Mina", locale: "en" });
  });

  it("ends a guest link and the login of a guest when the table closes", async () => {
    const { browser: mina } = await guest("mina@example.com", "Mina");
    await ali.ok(API.inviteToTable, { email: "reza@example.com" }, id());
    const unused = linkToken(server.mailer.last("reza@example.com"));

    // The host is the only person seated. He leaves: the table closes.
    await ali.ok(API.leaveTable, undefined, id());
    expect(await mina.ok(API.getSession)).toEqual({ user: null });
    expect((await mina.fail(API.listTables)).code).toBe("unauthorized");
    expect(
      (
        await server
          .client()
          .fail(API.joinAsGuest, { token: unused, name: "Reza", locale: "en" })
      ).code,
    ).toBe("invalid_token");
    expect(
      (await server.client().fail(API.checkGuestInvite, { token: unused }))
        .code,
    ).toBe("invalid_token");
  });

  it("keeps invites and guests over a restart", async () => {
    await ali.ok(API.inviteToTable, { email: "sara@example.com" }, id());
    const { browser: mina } = await guest("mina@example.com", "Mina");
    await mina.ok(API.sitDown, { seat: 2 }, id());
    await server.stop();

    const again = await startTestServer({ database: server.database });
    server = again;
    const use = (old: Client) => {
      const browser = again.client();
      browser.cookie = old.cookie;
      return browser;
    };
    // The invited member still sees the private table. Omid still does not.
    expect(await names(use(sara))).toEqual(["Friday night"]);
    expect(await names(use(omid))).toEqual([]);
    // The guest still has the seat, and still shows as a guest.
    const { table } = await use(mina).ok(API.getTable, undefined, id());
    expect(table.you.seat).toBe(2);
    expect(table.seats[2]).toMatchObject({
      kind: "person",
      user: { name: "Mina" },
      guest: true,
    });
    expect(table.seats[0]).toMatchObject({ kind: "person", guest: false });
  });
});
