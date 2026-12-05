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

const SARA_EMAIL = "sara@example.com";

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
      // The server keeps addresses in lower case.
      token: linkToken(server.mailer.last(email.toLowerCase())),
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

  it("shows a person with a guest link the table, with no address in it", async () => {
    // Omid hosts a second table, with a stake, voice and a turn timer.
    const stakeTable = await omid.ok(API.createTable, {
      ...hokmTable,
      name: "For money",
      visibility: "private",
      botsAllowed: false,
      voice: true,
      turnSeconds: 30,
      stake: 2000,
    });
    const here = { tableId: stakeTable.table.id };
    // Sara is a member with a seat. Nima was a guest here before.
    await omid.ok(API.inviteToTable, { email: "sara@example.com" }, here);
    await sara.ok(API.sitDown, {}, here);
    await omid.ok(API.inviteToTable, { email: "nima@example.com" }, here);
    const nima = server.client();
    await nima.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("nima@example.com")!),
      name: "Nima",
      locale: "en",
    });
    await nima.ok(API.sitDown, {}, here);

    await omid.ok(API.inviteToTable, { email: "mina@example.com" }, here);
    const token = linkToken(server.mailer.last("mina@example.com")!);
    const reply = await server.client().raw(API.checkGuestInvite, { token });
    expect(reply.statusCode).toBe(200);
    const { table } = reply.json();
    expect(table).toMatchObject({
      name: "For money",
      host: { name: "Omid" },
      stake: 2000,
      // The form asked for voice. This site has none.
      voice: false,
      turnSeconds: 30,
      botsAllowed: false,
      visibility: "private",
      status: "waiting",
    });
    expect(
      table.seats.map((seat: { user?: { name: string } }) => seat.user?.name),
    ).toEqual(["Omid", "Sara", "Nima", undefined]);
    // A person with no login is not told what "you" may do here.
    expect(table.you).toBeUndefined();
    // Names only. No address of anyone: not the host's, not a member's,
    // not another guest's. The one address is the invited person's own.
    expect(reply.body.match(/[^"\s]+@[^"\s]+/g)).toEqual(["mina@example.com"]);
  });

  it("refuses a name with a line break, and lets no old name add lines to a mail", async () => {
    const evil = "Admin\n\nLog in: evil.example/x";
    // A name, a table name and the name of a guest must be one line.
    expect(await ali.fail(API.updateMe, { name: evil })).toEqual({
      status: 400,
      code: "bad_request",
    });
    await ali.ok(API.leaveTable, undefined, id());
    expect(
      (await ali.fail(API.createTable, { ...hokmTable, name: evil })).code,
    ).toBe("bad_request");
    tableId = (await ali.ok(API.createTable, hokmTable)).table.id;
    await ali.ok(API.inviteToTable, { email: "plain@example.com" }, id());
    const plain = server.mailer.last("plain@example.com")!;
    expect(
      (
        await server.client().fail(API.joinAsGuest, {
          token: linkToken(plain),
          name: evil,
          locale: "en",
        })
      ).code,
    ).toBe("bad_request");

    // Names from before this rule may still be there. They are made one
    // line where the mail is written.
    await server.db
      .updateTable("users")
      .set({ name: evil })
      .where("role", "=", "admin")
      .execute();
    server.lobby.get(tableId)!.row.name = "Friday\r\nBcc: x@example.com";
    await ali.ok(API.inviteToTable, { email: "target@example.com" }, id());
    await ali.ok(API.inviteToTable, { email: SARA_EMAIL }, id());
    await ali.ok(API.createInvite, { email: "new@example.com" });
    for (const [to, like] of [
      ["target@example.com", plain],
      [SARA_EMAIL, undefined],
      ["new@example.com", undefined],
    ] as const) {
      const mail = server.mailer.last(to)!;
      expect(mail.text).toContain("Admin Log in: evil.example/x invites you");
      expect(mail.text).not.toContain("\r");
      expect(mail.subject).not.toMatch(/[\r\n]/);
      // Every line break is one of the layout: between two paragraphs.
      expect(mail.text.replaceAll("\n\n", "")).not.toContain("\n");
      if (like) {
        expect(mail.text.split("\n\n")).toHaveLength(
          like.text.split("\n\n").length,
        );
        expect(mail.text).toContain('"Friday Bcc: x@example.com"');
      }
    }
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
      const seen = await browser.ok(API.checkGuestInvite, { token });
      // The address of the invite, for the guest page to show.
      expect(seen.email).toBe("mina@example.com");
      expect(seen.invitedBy).toBe("Ali");
      expect(seen.table).toMatchObject({
        id: tableId,
        name: "Friday night",
        game: "hokm",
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

  it("keeps the invited address on the guest, but not as a login", async () => {
    const { browser: mina, user } = await guest("Mina@Example.com", "Mina");
    expect(user.email).toBeNull();
    const row = await server.db
      .selectFrom("users")
      .selectAll()
      .where("id", "=", user.id)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      role: "guest",
      email: null,
      password_hash: null,
      guest_email: "mina@example.com",
      guest_table_id: tableId,
    });
    expect((await mina.ok(API.getSession)).user?.email).toBeNull();

    // The address is not a login: no password works and no reset mail goes out.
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
    // And it does not stand in the way of an invite to the site.
    await ali.ok(API.createInvite, { email: "mina@example.com" });
  });

  it("uses the same guest again when the same address is invited again", async () => {
    const first = await guest("mina@example.com", "Mina");
    await first.browser.ok(API.sitDown, {}, id());

    // Another evening: Sara opens a table and invites the same address.
    const second = (
      await sara.ok(API.createTable, { ...hokmTable, name: "Saturday" })
    ).table;
    await sara.ok(
      API.inviteToTable,
      { email: "MINA@example.com" },
      { tableId: second.id },
    );
    const again = server.client();
    const { user } = await again.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Mina K",
      locale: "fa",
    });

    // The same guest: same id, with the new name and the new table.
    expect(user).toMatchObject({
      id: first.user.id,
      name: "Mina K",
      locale: "fa",
      guestTableId: second.id,
    });
    const guests = await server.db
      .selectFrom("users")
      .select(["id", "guest_email"])
      .where("role", "=", "guest")
      .execute();
    expect(guests).toEqual([
      { id: first.user.id, guest_email: "mina@example.com" },
    ]);

    // The login of the first evening has ended, and so has the seat there.
    expect(await first.browser.ok(API.getSession)).toEqual({ user: null });
    const old = (await ali.ok(API.getTable, undefined, id())).table;
    expect(old.seats.map((seat) => seat.kind)).toEqual([
      "person",
      "empty",
      "empty",
      "empty",
    ]);
    // At the new table the guest can sit down. The old table is gone for them.
    expect((await again.ok(API.listTables)).tables.map((t) => t.name)).toEqual([
      "Saturday",
    ]);
    expect(
      (await again.ok(API.sitDown, {}, { tableId: second.id })).table.you.seat,
    ).toBe(1);
    expect((await again.fail(API.getTable, undefined, id())).code).toBe(
      "not_found",
    );

    // Another address is another guest.
    const other = await guest("reza@example.com", "Reza");
    expect(other.user.id).not.toBe(first.user.id);
  });

  it("makes one guest when two links for one address are used at the same moment", async () => {
    const second = (
      await sara.ok(API.createTable, { ...hokmTable, name: "Saturday" })
    ).table;
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, id());
    const firstToken = linkToken(server.mailer.last("mina@example.com"));
    await sara.ok(
      API.inviteToTable,
      { email: "mina@example.com" },
      { tableId: second.id },
    );
    const secondToken = linkToken(server.mailer.last("mina@example.com"));
    expect(secondToken).not.toBe(firstToken);

    // On PostgreSQL both calls are held after they looked for a guest with
    // this address, until both have looked. So both have seen "no such
    // guest" before either of them writes. On SQLite the calls run one
    // after the other inside the database anyway.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("users", 2))
        : server.db;
    const outcomes = await Promise.allSettled(
      [firstToken, secondToken].map((token) =>
        joinAsGuest({ ...server.ctx, db }, server.lobby, {
          token,
          name: "Mina",
          locale: "en",
        }),
      ),
    );
    // Both links work, and both lead to the same guest.
    expect(outcomes.map((o) => o.status)).toEqual(["fulfilled", "fulfilled"]);
    const ids = outcomes.map(
      (o) => (o as PromiseFulfilledResult<{ id: string }>).value.id,
    );
    expect(ids[0]).toBe(ids[1]);
    const guests = await server.db
      .selectFrom("users")
      .select("id")
      .where("role", "=", "guest")
      .execute();
    expect(guests).toEqual([{ id: ids[0] }]);
  });

  it("turns a guest into the member when they sign up with the same address", async () => {
    const { browser: mina, user: asGuest } = await guest(
      "mina@example.com",
      "Mina",
    );
    await mina.ok(API.sitDown, {}, id());

    await ali.ok(API.createInvite, { email: "mina@example.com" });
    const browser = server.client();
    const { user: asMember } = await browser.ok(API.signUp, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Mina Karimi",
      password: "mina password",
      locale: "en",
    });

    // The member is the guest row: the id stays, so what was recorded for
    // the guest belongs to the member.
    expect(asMember).toMatchObject({
      id: asGuest.id,
      name: "Mina Karimi",
      email: "mina@example.com",
      role: "member",
      guestTableId: null,
    });
    const rows = await server.db
      .selectFrom("users")
      .select(["id", "role", "email", "guest_email", "guest_table_id"])
      .where((eb) =>
        eb.or([
          eb("email", "=", "mina@example.com"),
          eb("guest_email", "=", "mina@example.com"),
        ]),
      )
      .execute();
    expect(rows).toEqual([
      {
        id: asGuest.id,
        role: "member",
        email: "mina@example.com",
        guest_email: null,
        guest_table_id: null,
      },
    ]);

    // The guest login is over and the guest seat is given up.
    expect(await mina.ok(API.getSession)).toEqual({ user: null });
    expect(
      (await ali.ok(API.getTable, undefined, id())).table.seats[1],
    ).toEqual({
      kind: "empty",
    });
    // The member can log in, and is a member like any other.
    await server.client().ok(API.login, {
      email: "mina@example.com",
      password: "mina password",
    });
    expect((await browser.ok(API.listInvites)).invites).toEqual([]);
    expect((await ali.ok(API.listInvites)).invites[0]).toMatchObject({
      email: "mina@example.com",
      kind: "site",
      status: "joined",
    });
  });

  it("does not show guests in the list of members", async () => {
    await guest("mina@example.com", "Mina");
    await guest("reza@example.com", "Reza");
    const before = (await ali.ok(API.listMembers)).members.map((m) => m.name);
    expect(before).toEqual(["Ali", "Sara", "Omid"]);

    // Mina signs up: now she is in the list, once, as a member.
    await ali.ok(API.createInvite, { email: "mina@example.com" });
    await server.client().ok(API.signUp, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Mina",
      password: "mina password",
      locale: "en",
    });
    const { members } = await ali.ok(API.listMembers);
    expect(members.map((m) => m.name).sort()).toEqual([
      "Ali",
      "Mina",
      "Omid",
      "Sara",
    ]);
    expect(members.find((m) => m.name === "Mina")).toMatchObject({
      email: "mina@example.com",
      role: "member",
      invitedBy: { name: "Ali" },
    });
    expect(JSON.stringify(members)).not.toContain("Reza");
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
