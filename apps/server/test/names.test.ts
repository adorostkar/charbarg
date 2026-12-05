import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { nameKey } from "../src/accounts/names.ts";
import { updateUser } from "../src/accounts/users.ts";
import { databaseKind } from "../src/db/database.ts";
import { holdReadsTogether } from "./helpers/gate.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const TAKEN = { status: 409, code: "name_taken" };
const table: CreateTableRequest = {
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

describe("what a name is compared by", () => {
  const same = (a: string, b: string) => expect(nameKey(a)).toBe(nameKey(b));
  const apart = (a: string, b: string) =>
    expect(nameKey(a)).not.toBe(nameKey(b));

  it("takes capitals, spaces and forms of one character as the same", () => {
    same("Mina", "mINA");
    same("Ali Reza", "  ali   reza ");
    same("Ali Reza", "Ali\u00A0Reza");
    // Wide letters, and a letter with its mark as one sign or as two.
    same("Ｍｉｎａ", "Mina");
    same("Zo\u00EB", "Zoe\u0308");
    same("ÉLODIE", "élodie");
  });

  it("takes the letters of an Arabic and of a Persian keyboard as the same", () => {
    // Yeh and kaf: ي ى ك are ی ک.
    same("علي", "علی");
    same("على", "علی");
    same("كيان", "کیان");
    // With and without the joiner, the vowel marks and the long stroke.
    same("می\u200Cنا", "مینا");
    same("عَلی", "علی");
    same("مـیـنا", "مینا");
    // Joined forms of the letters.
    same("\uFEE3\uFBFF\uFEE8\uFE8E", "مینا");
    // Digits of the three kinds.
    same("Ali ۲", "Ali 2");
    same("Ali ٢", "Ali 2");
  });

  it("does not count what is not seen", () => {
    same("Mi\u200Bna", "Mina");
    same("Mi\u00ADna", "Mina");
    same("\u200EMina\u200F", "Mina");
    same("\uFEFFMina", "Mina");
  });

  it("keeps other letters apart", () => {
    apart("Zoë", "Zoe");
    apart("فاطمه", "فاطمة");
    apart("احمد", "أحمد");
    apart("Mina", "Mina 2");
    apart("Ali Reza", "AliReza");
    // A Cyrillic letter that looks like the Latin one is another letter.
    apart("Mina", "Min\u0430");
  });
});

describe("one name for one person", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;

  beforeEach(async () => {
    server = await startTestServer();
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
  });
  afterEach(() => server.close());

  const row = (email: string) =>
    server.db
      .selectFrom("users")
      .selectAll()
      .where("email", "=", email)
      .executeTakeFirstOrThrow();
  /** The link of a new invite to the site, sent by the admin. */
  const siteLink = async (email: string) => {
    await ali.ok(API.createInvite, { email });
    await server.idle();
    return linkToken(server.mailer.last(email));
  };
  /** A private table of the admin, and a guest link to it. */
  const guestLink = async (email: string, tableId?: string) => {
    const id = tableId ?? (await ali.ok(API.createTable, table)).table.id;
    await ali.ok(API.inviteToTable, { email }, { tableId: id });
    await server.idle();
    return { tableId: id, token: linkToken(server.mailer.last(email)) };
  };

  it("refuses a change to the name of another person, in any writing of it", async () => {
    for (const name of ["Ali", "ali", " ALI ", "A\u200Bli", "Ａｌｉ"]) {
      expect(await sara.fail(API.updateMe, { name }), name).toEqual(TAKEN);
    }
    await ali.ok(API.updateMe, { name: "علی کیانی" });
    for (const name of [
      "علی کیانی",
      // The same name from an Arabic keyboard, and with marks.
      "علي كياني",
      "عَلی  کیانی",
      "علی\u200C کیانی",
    ]) {
      expect(await sara.fail(API.updateMe, { name }), name).toEqual(TAKEN);
    }
    // Nothing was changed by the refused calls.
    expect((await sara.ok(API.getSession)).user!.name).toBe("Sara");
    expect(await ali.fail(API.updateMe, { name: "sARA" })).toEqual(TAKEN);

    // A name that is given up is free for others.
    expect((await sara.ok(API.updateMe, { name: "Ali" })).user.name).toBe(
      "Ali",
    );
    expect(await ali.fail(API.updateMe, { name: "ali" })).toEqual(TAKEN);
    expect((await ali.ok(API.updateMe, { name: "Sara" })).user.name).toBe(
      "Sara",
    );
  });

  it("lets me write my own name another way, and change my language", async () => {
    expect((await sara.ok(API.updateMe, { name: "SARA" })).user.name).toBe(
      "SARA",
    );
    expect(
      (await sara.ok(API.updateMe, { name: "sara", locale: "fa" })).user,
    ).toMatchObject({ name: "sara", locale: "fa" });
  });

  it("leaves two people who had the same name before, until one of them changes it", async () => {
    const omid = (await server.member("Omid")).browser;
    // As it could be in a database from before this rule.
    await server.db
      .updateTable("users")
      .set({ name: "Sara" })
      .where("email", "=", "omid@example.com")
      .execute();
    // Each of them can go on: change the language, send the same name
    // again, write it with other capitals.
    for (const browser of [sara, omid]) {
      await browser.ok(API.updateMe, { locale: "fa" });
      await browser.ok(API.updateMe, { name: "Sara", locale: "en" });
      await browser.ok(API.updateMe, { name: "SARA" });
    }
    // One of them takes another name. There is no way back to the old
    // one: the other person has it.
    await omid.ok(API.updateMe, { name: "Omid" });
    expect(await omid.fail(API.updateMe, { name: "Sara" })).toEqual(TAKEN);
    expect(await omid.fail(API.updateMe, { name: "Ali" })).toEqual(TAKEN);
  });

  it("refuses a sign-up with a name that is taken, and leaves the link good", async () => {
    const token = await siteLink("mina@example.com");
    const signUp = (name: string) => ({
      token,
      name,
      password: "Mina password",
      locale: "en" as const,
    });
    const browser = server.client();
    expect(await browser.fail(API.signUp, signUp("sara"))).toEqual(TAKEN);
    expect(await browser.fail(API.signUp, signUp("ALI"))).toEqual(TAKEN);
    expect(
      await server.db
        .selectFrom("users")
        .select("id")
        .where("email", "=", "mina@example.com")
        .execute(),
    ).toEqual([]);
    // The link was not used up. With a free name it works.
    const { user } = await browser.ok(API.signUp, signUp("Mina"));
    expect(user.name).toBe("Mina");
    expect(await sara.fail(API.updateMe, { name: "mina" })).toEqual(TAKEN);
  });

  it("counts a guest only while their table is open", async () => {
    const { tableId, token } = await guestLink("mina@example.com");
    const join = (name: string) => ({ token, name, locale: "en" as const });
    const mina = server.client();
    // A guest cannot take the name of a member. The link stays good.
    expect(await mina.fail(API.joinAsGuest, join("Sara"))).toEqual(TAKEN);
    expect(await mina.fail(API.joinAsGuest, join("ali"))).toEqual(TAKEN);
    expect((await mina.ok(API.joinAsGuest, join("Mina"))).user.name).toBe(
      "Mina",
    );

    // While the guest is at the table, nobody else gets that name: not
    // a member, not a person who signs up, not another guest.
    expect(await sara.fail(API.updateMe, { name: "MINA" })).toEqual(TAKEN);
    const newcomer = await siteLink("new@example.com");
    expect(
      await server.client().fail(API.signUp, {
        token: newcomer,
        name: "Mina",
        password: "long enough",
        locale: "en",
      }),
    ).toEqual(TAKEN);
    const second = await guestLink("second@example.com", tableId);
    expect(
      await server
        .client()
        .fail(API.joinAsGuest, { ...join("mina"), token: second.token }),
    ).toEqual(TAKEN);
    // The guest cannot take the name of a member later either, and can
    // take a free one.
    expect(await mina.fail(API.updateMe, { name: "Sara" })).toEqual(TAKEN);
    expect((await mina.ok(API.updateMe, { name: "Minoo" })).user.name).toBe(
      "Minoo",
    );
    await mina.ok(API.updateMe, { name: "Mina" });

    // The table closes: the guest is gone, and the name is free.
    await ali.ok(API.leaveTable, undefined, { tableId });
    expect((await sara.ok(API.updateMe, { name: "Mina" })).user.name).toBe(
      "Mina",
    );

    // The same person is invited again. Their old name is taken now.
    const again = await guestLink("mina@example.com");
    const back = { token: again.token, locale: "en" as const };
    expect(
      await server.client().fail(API.joinAsGuest, { ...back, name: "Mina" }),
    ).toEqual(TAKEN);
    await server.client().ok(API.joinAsGuest, { ...back, name: "Mina J" });
  });

  it("lets a guest keep their own name when they come in again and when they sign up", async () => {
    const first = await guestLink("mina@example.com");
    await server
      .client()
      .ok(API.joinAsGuest, { token: first.token, name: "Mina", locale: "en" });
    // A second link to the same table, for the same person.
    const second = await guestLink("mina@example.com", first.tableId);
    await server.client().ok(API.joinAsGuest, {
      token: second.token,
      name: "mina",
      locale: "en",
    });
    // The guest gets an account. The name of the guest is their own.
    const { user } = await server.client().ok(API.signUp, {
      token: await siteLink("mina@example.com"),
      name: "Mina",
      password: "Mina password",
      locale: "en",
    });
    expect(user).toMatchObject({ name: "Mina", role: "member" });
  });

  it("gives a name to one of two people who ask for it at the same moment", async () => {
    await server.member("Omid");
    const people = [
      await row("sara@example.com"),
      await row("omid@example.com"),
    ];
    // On PostgreSQL the gate holds both calls until each has read that
    // the name is free. On SQLite the two run one after the other
    // inside the database anyway.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("users", 2))
        : server.db;
    const outcomes = await Promise.allSettled(
      people.map((person, index) =>
        updateUser(db, person, { name: index === 0 ? "Roya" : "ROYA" }),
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
      code: "name_taken",
    });
    // One of the two has the name. The other kept the old one.
    const names = (
      await server.db
        .selectFrom("users")
        .select("name")
        .where("role", "=", "member")
        .execute()
    ).map((person) => person.name.toLowerCase());
    expect(names.filter((name) => name === "roya")).toHaveLength(1);
    expect(
      names.filter((name) => ["sara", "omid"].includes(name)),
    ).toHaveLength(1);
  });
});
