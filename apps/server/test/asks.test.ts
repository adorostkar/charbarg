import {
  API,
  type CreateTableRequest,
  INVITE_ADDRESS_PARAM,
  inviteFormPath,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseKind } from "../src/db/database.ts";
import { askHostForInvite } from "../src/tables/asks.ts";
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
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};
const HOST = "admin@example.com";
const MINA = "mina@example.com";

describe("a guest asks the host for an invite", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;

  beforeEach(async () => {
    server = await startTestServer({ env: { BOT_DELAY_MS: "0" } });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
  });
  afterEach(() => server.close());

  /** A new private table of a member, and a guest who came in from a link. */
  const guestOf = async (
    host: Client,
    email = MINA,
    name = "Mina",
    ip?: string,
  ) => {
    const tableId = (await host.ok(API.createTable, hokmTable)).table.id;
    await host.ok(API.inviteToTable, { email }, { tableId });
    await server.idle();
    const guest = server.client(ip);
    await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last(email)),
      name,
      locale: "en",
    });
    return { tableId, guest };
  };
  /** The mails that went out after this point. */
  const mailsFrom = (count: number) => server.mailer.outbox.slice(count);
  const asks = () => server.db.selectFrom("invite_asks").selectAll().execute();

  it("sends the host one mail, in their language, with a link to the invite form", async () => {
    await ali.ok(API.updateMe, { locale: "fa" });
    const { tableId, guest } = await guestOf(ali);
    await guest.ok(API.sitDown, {}, { tableId });
    // The guest leaves the table. It stays open: the host sits there.
    await guest.ok(API.leaveTable, undefined, { tableId });
    const before = server.mailer.outbox.length;

    // The answer says only that the mail went out.
    expect(await guest.ok(API.askHostForInvite)).toEqual({ sent: true });
    const mails = mailsFrom(before);
    expect(mails).toHaveLength(1);
    const [mail] = mails;
    // To the host, and to nobody else.
    expect(mail!.to).toBe(HOST);
    expect(mail!.subject).toBe("Mina از شما دعوت‌نامه می‌خواهد");
    expect(mail!.text).toContain(`Mina (${MINA})`);
    expect(mail!.text).toContain("«Friday night»");
    expect(mail!.html).toContain('dir="rtl"');
    // She sat down but no game was played: the mail does not say she played.
    expect(mail!.text).toContain("مهمان میز حکم شما");
    // The link opens the lobby with the invite form and her address.
    const link = `https://cards.example.com/?invite=mina%40example.com`;
    expect(inviteFormPath(MINA)).toBe("/?invite=mina%40example.com");
    expect(mail!.text).toContain(link);
    expect(mail!.html).toContain(`href="${link}"`);
    expect(new URL(link).searchParams.get(INVITE_ADDRESS_PARAM)).toBe(MINA);

    // Asking again sends no second mail, and says so.
    expect(await guest.ok(API.askHostForInvite)).toEqual({ sent: false });
    expect(mailsFrom(before)).toHaveLength(1);
    expect(await asks()).toHaveLength(1);
  });

  it("lets a guest ask from the goodbye page after the table closed and the login ended", async () => {
    const { tableId, guest } = await guestOf(ali);
    await guest.ok(API.sitDown, {}, { tableId });
    await ali.ok(API.startGame, undefined, { tableId });
    // The guest leaves in the match, then the host: the table closes
    // and the guest is logged out.
    await guest.ok(API.leaveTable, undefined, { tableId });
    await ali.ok(API.leaveTable, undefined, { tableId });
    // (Bots play the match to its end for the two first.)
    await expect
      .poll(
        async () => server.db.selectFrom("tables").select("status").execute(),
        { timeout: 30_000 },
      )
      .toEqual([{ status: "closed" }]);
    const cookie = guest.cookie;
    expect(cookie).not.toBeNull();
    // The cookie is no login any more: nothing else works with it. The
    // browser keeps it, so that the goodbye page can still ask.
    expect((await guest.ok(API.getSession)).user).toBeNull();
    expect((await guest.fail(API.getTable, undefined, { tableId })).code).toBe(
      "unauthorized",
    );
    expect((await guest.fail(API.getAccounts)).code).toBe("unauthorized");
    expect(guest.cookie).toBe(cookie);
    expect(
      await server.db.selectFrom("sessions").select("user_id").execute(),
    ).not.toContainEqual({
      user_id: (
        await server.db
          .selectFrom("users")
          .select("id")
          .where("role", "=", "guest")
          .executeTakeFirstOrThrow()
      ).id,
    });

    const before = server.mailer.outbox.length;
    expect(await guest.ok(API.askHostForInvite)).toEqual({ sent: true });
    const [mail] = mailsFrom(before);
    expect(mailsFrom(before)).toHaveLength(1);
    expect(mail!.to).toBe(HOST);
    expect(mail!.subject).toBe("Mina asks for an invite");
    // She played in a match at the table.
    expect(mail!.text).toContain(
      `Mina (${MINA}) played as a guest at your Hokm table "Friday night" and asks for an invite.`,
    );
    expect(await guest.ok(API.askHostForInvite)).toEqual({ sent: false });
    expect(guest.cookie).toBe(cookie);

    // A day later the note of the ended login is gone: the cookie is
    // nothing at all, and the server tells the browser to drop it.
    server.advance(24 * HOUR + 1000);
    expect(await guest.fail(API.askHostForInvite)).toEqual({
      status: 401,
      code: "unauthorized",
    });
    expect(guest.cookie).toBeNull();
  });

  it("is for guests only, and for nobody who is not known", async () => {
    await guestOf(ali);
    const before = server.mailer.outbox.length;
    expect(await server.client().fail(API.askHostForInvite)).toEqual({
      status: 401,
      code: "unauthorized",
    });
    const stranger = server.client();
    stranger.cookie = "charbarg_session=made-up-value-of-a-cookie";
    expect((await stranger.fail(API.askHostForInvite)).code).toBe(
      "unauthorized",
    );
    for (const member of [ali, sara]) {
      expect(await member.fail(API.askHostForInvite)).toEqual({
        status: 403,
        code: "forbidden",
      });
    }
    expect(mailsFrom(before)).toEqual([]);
    expect(await asks()).toEqual([]);
  });

  it("takes one ask of a guest to a host in 24 hours, also from another table", async () => {
    const first = await guestOf(ali);
    expect(await first.guest.ok(API.askHostForInvite)).toEqual({ sent: true });
    // The same host invites her to a new table the same day.
    await ali.ok(API.leaveTable, undefined, { tableId: first.tableId });
    server.advance(HOUR);
    const second = await guestOf(ali);
    const before = server.mailer.outbox.length;
    expect(await second.guest.ok(API.askHostForInvite)).toEqual({
      sent: false,
    });
    expect(mailsFrom(before)).toEqual([]);

    // Another host is another matter: Sara invites her too.
    await ali.ok(API.leaveTable, undefined, { tableId: second.tableId });
    const third = await guestOf(sara);
    const beforeSara = server.mailer.outbox.length;
    expect(await third.guest.ok(API.askHostForInvite)).toEqual({ sent: true });
    expect(mailsFrom(beforeSara).map((mail) => mail.to)).toEqual([
      "sara@example.com",
    ]);

    // A day after the first ask she may ask the first host again. The
    // old ask is not kept.
    server.advance(23 * HOUR + 1000);
    await sara.ok(API.leaveTable, undefined, { tableId: third.tableId });
    const fourth = await guestOf(ali);
    expect(await fourth.guest.ok(API.askHostForInvite)).toEqual({ sent: true });
    expect(server.mailer.outbox.at(-1)).toMatchObject({
      to: HOST,
      subject: "Mina asks for an invite",
    });
    const rows = await asks();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.table_id).sort()).toEqual(
      [third.tableId, fourth.tableId].sort(),
    );
  });

  it("does not count an ask whose mail could not be sent", async () => {
    const { guest } = await guestOf(ali);
    const send = server.mailer.send.bind(server.mailer);
    server.mailer.send = async () => {
      throw new Error("mail server is down");
    };
    expect(await guest.fail(API.askHostForInvite)).toEqual({
      status: 502,
      code: "mail_failed",
    });
    expect(await asks()).toEqual([]);
    // The guest tries again, and now it works.
    server.mailer.send = send;
    expect(await guest.ok(API.askHostForInvite)).toEqual({ sent: true });
  });

  it("limits the asks from one address and the mails to one host", async () => {
    // Twelve guests of one host, each at a table of their own. A person
    // sits at one table at a time, so the host leaves each one.
    const guests: Client[] = [];
    for (let n = 0; n < 12; n++) {
      const { tableId, guest } = await guestOf(
        ali,
        `guest${n}@example.com`,
        `Guest ${n}`,
        `10.3.0.${n}`,
      );
      guests.push(guest);
      await ali.ok(API.leaveTable, undefined, { tableId });
    }
    const before = server.mailer.outbox.length;
    // The host gets ten of these mails in an hour, and no more.
    for (const guest of guests.slice(0, 10)) {
      expect(await guest.ok(API.askHostForInvite)).toEqual({ sent: true });
    }
    expect(await guests[10]!.fail(API.askHostForInvite)).toEqual({
      status: 429,
      code: "rate_limited",
    });
    expect(mailsFrom(before)).toHaveLength(10);
    // A refused ask is not kept: an hour later it goes through.
    server.advance(HOUR + 1000);
    expect(await guests[10]!.ok(API.askHostForInvite)).toEqual({ sent: true });

    // One address may call ten times in an hour, whoever it is.
    const busy = guests[11]!;
    expect(await busy.ok(API.askHostForInvite)).toEqual({ sent: true });
    for (let n = 0; n < 9; n++) {
      expect(await busy.ok(API.askHostForInvite)).toEqual({ sent: false });
    }
    expect((await busy.fail(API.askHostForInvite)).code).toBe("rate_limited");
  });

  it("sends one mail when the same guest asks twice at the same moment", async () => {
    const { tableId } = await guestOf(ali);
    const guest = await server.db
      .selectFrom("users")
      .selectAll()
      .where("role", "=", "guest")
      .executeTakeFirstOrThrow();
    const before = server.mailer.outbox.length;
    // On PostgreSQL the gate holds both calls until each has read that
    // nobody asked yet. On SQLite the writes run one after the other
    // inside the database anyway.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("invite_asks", 2))
        : server.db;
    const answers = await Promise.all(
      [0, 1].map(() =>
        askHostForInvite({ ...server.ctx, db }, { guest, tableId }),
      ),
    );
    expect(answers.map((answer) => answer.sent).sort()).toEqual([false, true]);
    expect(mailsFrom(before)).toHaveLength(1);
    expect(await asks()).toHaveLength(1);
  });
});
