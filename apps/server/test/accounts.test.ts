import {
  API,
  type AccountResponse,
  type AccountsResponse,
  type CreateTableRequest,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseKind } from "../src/db/database.ts";
import type { UserRow } from "../src/db/schema.ts";
import { markPaid } from "../src/records/accounts.ts";
import { holdReadsTogether } from "./helpers/gate.ts";
import {
  addEndedGame,
  addTable,
  botFor,
  gone,
  type SeatInput,
  teamWon,
} from "./helpers/records.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/**
 * Who owes whom, through the real HTTP calls. The games are written to
 * the database as the table host writes them when a game is over. The
 * first call after that counts them.
 */
describe("who owes whom", () => {
  let server: TestServer;
  /** The browser of each person. */
  let as: Record<string, Client>;
  let ali: UserRow;
  let sara: UserRow;
  let omid: UserRow;
  let mina: UserRow;

  const row = (id: string) =>
    server.db
      .selectFrom("users")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirstOrThrow();

  beforeEach(async () => {
    server = await startTestServer();
    as = { Ali: await server.admin() };
    const made: UserRow[] = [];
    for (const name of ["Sara", "Omid", "Mina"]) {
      const { browser, user } = await server.member(name);
      as[name] = browser;
      made.push(await row(user.id));
    }
    ali = await server.db
      .selectFrom("users")
      .selectAll()
      .where("role", "=", "admin")
      .executeTakeFirstOrThrow();
    [sara, omid, mina] = made as [UserRow, UserRow, UserRow];
  });
  afterEach(() => server.close());

  /** A match at a new table. `winner` is the team that won. */
  const match = async (
    seats: SeatInput[],
    winner: 0 | 1,
    stake = 2000,
    name = "Hokm night",
  ) =>
    addEndedGame(
      server.db,
      await addTable(server.db, ali, { stake, name }),
      seats,
      { result: teamWon(winner) },
    );
  const accounts = (name: string) => as[name]!.ok(API.getAccounts);
  const account = (name: string, other: UserRow) =>
    as[name]!.ok(API.getAccount, undefined, { userId: other.id });
  const pay = (name: string, other: UserRow, amount: number) =>
    as[name]!.ok(API.markPaid, { amount }, { userId: other.id });
  const person = (user: UserRow, guest = false) => ({
    id: user.id,
    name: user.name,
    guest,
  });
  /** An account in short: "Sara 0 (2 games)". */
  const short = (list: AccountsResponse) =>
    list.accounts.map((a) => `${a.user.name} ${a.balance} (${a.games})`);
  const debts = (list: AccountsResponse) =>
    list.others.map((d) => `${d.from.name}>${d.to.name} ${d.amount}`);

  /**
   * What must hold for everyone, whatever happened: every total is the
   * sum of its lines, two people see the same account from both sides,
   * and all the money of the site adds up to zero.
   */
  const checkTheBooks = async (names = Object.keys(as)) => {
    let siteNet = 0;
    for (const name of names) {
      const mine = await accounts(name);
      const me = (await as[name]!.ok(API.getSession)).user!;
      let owedToMe = 0;
      let iOwe = 0;
      for (const summary of mine.accounts) {
        const full: AccountResponse = await as[name]!.ok(
          API.getAccount,
          undefined,
          { userId: summary.user.id },
        );
        const sum = full.lines.reduce((total, line) => total + line.amount, 0);
        expect(full.balance).toBe(sum);
        expect(summary.balance).toBe(sum);
        expect(summary.games).toBe(
          full.lines.filter((line) => line.kind === "game").length,
        );
        expect(summary.lastAt).toBe(full.lines[0]!.at);
        // Newest first.
        const times = full.lines.map((line) => line.at);
        expect(times).toEqual([...times].sort((a, b) => b - a));
        if (sum > 0) owedToMe += sum;
        else iOwe -= sum;

        // The other person sees the same account, turned around.
        const theirName = summary.user.name;
        if (as[theirName]) {
          const theirs = await as[theirName].ok(API.getAccount, undefined, {
            userId: me.id,
          });
          expect(theirs.balance + sum).toBe(0);
          expect(theirs.lines.map((line) => line.id)).toEqual(
            full.lines.map((line) => line.id),
          );
          theirs.lines.forEach((line, index) =>
            expect(line.amount + full.lines[index]!.amount).toBe(0),
          );
        }
      }
      expect(mine).toMatchObject({ owedToMe, iOwe, net: owedToMe - iOwe });
      siteNet += mine.net;
    }
    expect(siteNet).toBe(0);
  };

  it("wants a login, and shows nothing owed on a new site", async () => {
    const nobody = server.client();
    for (const call of [API.getAccounts, API.getAccount, API.getGameAccounts]) {
      expect(
        await nobody.fail(call, undefined, { userId: "x", gameId: "x" }),
      ).toEqual({ status: 401, code: "unauthorized" });
    }
    expect(
      await nobody.fail(API.markPaid, { amount: 1 }, { userId: "x" }),
    ).toEqual({ status: 401, code: "unauthorized" });
    expect(await accounts("Sara")).toEqual({
      owedToMe: 0,
      iOwe: 0,
      net: 0,
      accounts: [],
      others: [],
    });
  });

  it("adds up the stake games of everyone, and every total is the sum of its lines", async () => {
    // Seats 0 and 2 are team 0, seats 1 and 3 are team 1. A loser owes
    // the stake to the winner of their pair: seats 0-1 and seats 2-3.
    const first = await match([ali, sara, omid, mina], 0); // Sara>Ali, Mina>Omid
    const second = await match([ali, sara, omid, mina], 1); // Ali>Sara, Omid>Mina
    await match([ali, omid, sara, mina], 0); // Omid>Ali, Mina>Sara
    await match([ali, mina, sara, omid], 1, 500, "Small stakes"); // Ali>Mina, Sara>Omid

    const mine = await accounts("Ali");
    expect(mine).toMatchObject({ owedToMe: 2000, iOwe: 500, net: 1500 });
    // Newest first. An account that is even stays in the list.
    expect(short(mine)).toEqual([
      "Mina -500 (1)",
      "Omid 2000 (1)",
      "Sara 0 (2)",
    ]);
    expect(mine.accounts[0]!.user).toEqual(person(mina));
    // Between the others. Mina and Omid are even: no line.
    expect(debts(mine)).toEqual(["Mina>Sara 2000", "Sara>Omid 500"]);
    expect(debts(await accounts("Mina"))).toEqual([
      "Omid>Ali 2000",
      "Sara>Omid 500",
    ]);

    const withSara = await account("Ali", sara);
    expect(withSara).toMatchObject({ user: person(sara), balance: 0 });
    expect(
      withSara.lines.map(({ id, at, ...line }) => {
        expect(id).toBeTruthy();
        expect(at).toBeGreaterThan(0);
        return line;
      }),
    ).toEqual([
      {
        kind: "game",
        amount: -2000,
        gameId: second,
        game: "hokm",
        tableName: "Hokm night",
      },
      {
        kind: "game",
        amount: 2000,
        gameId: first,
        game: "hokm",
        tableName: "Hokm night",
      },
    ]);
    expect((await account("Ali", mina)).lines[0]).toMatchObject({
      amount: -500,
      tableName: "Small stakes",
    });
    await checkTheBooks();

    // Another currency converts nothing: the numbers stay.
    await as.Ali!.ok(API.updateAdminSettings, { currency: "JPY" });
    expect(await accounts("Ali")).toEqual(mine);
  });

  it("counts a game once: asking again and a restart add nothing", async () => {
    await match([ali, sara, omid, mina], 0);
    const before = await accounts("Ali");
    expect(short(before)).toEqual(["Sara 2000 (1)"]);
    expect(await accounts("Ali")).toEqual(before);

    // A game ends, and the server stops before anyone looks.
    await match([ali, sara, omid, mina], 0);
    await server.stop();
    server = await startTestServer({ database: server.database });
    const again = server.client();
    again.cookie = as.Ali!.cookie;
    expect(short(await again.ok(API.getAccounts))).toEqual(["Sara 4000 (2)"]);
    expect(short(await again.ok(API.getAccounts))).toEqual(["Sara 4000 (2)"]);
  });

  it("marks a part as paid, then the rest, and refuses more than is owed", async () => {
    await match([ali, omid, sara, mina], 0); // Omid>Ali, Mina>Sara
    expect((await account("Ali", omid)).balance).toBe(2000);

    server.advance(60_000);
    const part = await pay("Ali", omid, 500);
    expect(part.balance).toBe(1500);
    expect(part.lines).toHaveLength(2);
    expect(part.lines[0]).toMatchObject({
      kind: "payment",
      amount: -500,
      markedBy: person(ali),
    });
    // Omid sees the same payment from his side: he paid, and owes less.
    const omidSide = await account("Omid", ali);
    expect(omidSide.balance).toBe(-1500);
    expect(omidSide.lines[0]).toMatchObject({
      kind: "payment",
      id: part.lines[0]!.id,
      amount: 500,
      markedBy: person(ali),
    });
    // The payment is no game.
    expect(short(await accounts("Ali"))).toEqual(["Omid 1500 (1)"]);

    // One more than the rest is refused, and nothing is written.
    expect(
      await as.Ali!.fail(API.markPaid, { amount: 1501 }, { userId: omid.id }),
    ).toEqual({ status: 409, code: "more_than_owed" });
    expect(await account("Ali", omid)).toEqual(part);

    server.advance(60_000);
    const rest = await pay("Ali", omid, 1500);
    expect(rest.balance).toBe(0);
    expect(rest.lines.map((line) => line.amount)).toEqual([-1500, -500, 2000]);
    expect(await accounts("Ali")).toMatchObject({ owedToMe: 0, iOwe: 0 });
    expect(short(await accounts("Ali"))).toEqual(["Omid 0 (1)"]);
    // Even now: there is nothing left to mark.
    expect(
      (await as.Ali!.fail(API.markPaid, { amount: 1 }, { userId: omid.id }))
        .code,
    ).toBe("more_than_owed");
    await checkTheBooks();
  });

  it("lets only the person who is owed mark a debt as paid", async () => {
    await match([ali, omid, sara, mina], 0); // Omid>Ali, Mina>Sara
    const at = (user: UserRow) => ({ userId: user.id });
    // The one who owes cannot mark it: nothing is owed to him.
    expect(
      await as.Omid!.fail(API.markPaid, { amount: 2000 }, at(ali)),
    ).toEqual({
      status: 409,
      code: "more_than_owed",
    });
    expect(
      (await as.Omid!.fail(API.markPaid, { amount: 1 }, at(ali))).code,
    ).toBe("more_than_owed");
    // A third person has no say in the account of two others. They have
    // no account with Ali, and the reply is the same as for nobody.
    for (const [who, other] of [
      ["Sara", at(omid)],
      ["Mina", at(ali)],
      ["Ali", at(ali)],
      ["Ali", { userId: "no-such-person" }],
    ] as const) {
      expect(await as[who]!.fail(API.markPaid, { amount: 1 }, other)).toEqual({
        status: 404,
        code: "not_found",
      });
      expect((await as[who]!.fail(API.getAccount, undefined, other)).code).toBe(
        "not_found",
      );
    }
    // An amount must be a whole number above zero.
    for (const amount of [0, -5, 1.5, "10", null, undefined]) {
      expect(
        (await as.Ali!.fail(API.markPaid, { amount }, at(omid))).code,
      ).toBe("bad_request");
    }
    expect((await account("Ali", omid)).balance).toBe(2000);
    expect((await account("Ali", omid)).lines).toHaveLength(1);
  });

  it("holds the debt when it is marked as paid twice at the same moment", async () => {
    await match([ali, omid, sara, mina], 0); // Omid owes Ali 2000
    await accounts("Ali");

    // On PostgreSQL, make the two calls overlap for sure: each one is
    // held after it read the lines of the account until both have read
    // them. So both have seen "2000 is owed" before either writes.
    // Without the rule in markPaid both then write, and 3000 is paid off
    // a debt of 2000. SQLite runs one transaction at a time: the calls
    // cannot overlap there, so on SQLite this test cannot fail and only
    // shows the result.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("account_lines", 2))
        : server.db;
    const outcomes = await Promise.allSettled([
      markPaid({ ...server.ctx, db }, ali, omid.id, 1500),
      markPaid({ ...server.ctx, db }, ali, omid.id, 1500),
    ]);
    expect(
      outcomes
        .map((o) =>
          o.status === "fulfilled"
            ? "ok"
            : (o.reason as { code?: string }).code,
        )
        .sort(),
    ).toEqual(["more_than_owed", "ok"]);
    const after = await account("Ali", omid);
    expect(after.balance).toBe(500);
    expect(after.lines.filter((line) => line.kind === "payment")).toHaveLength(
      1,
    );
    await checkTheBooks();
  });

  it("shows what one game added: the slip at the end of a match", async () => {
    const played = await match(
      [ali, sara, omid, botFor(mina)],
      1,
      2000,
      "Friday",
    );
    expect(
      await as.Sara!.ok(API.getGameAccounts, undefined, { gameId: played }),
    ).toEqual({
      gameId: played,
      game: "hokm",
      tableName: "Friday",
      stake: 2000,
      reason: "finished",
      leftBy: null,
      // A bot played for Mina at the end. She is still owed.
      lines: [
        { from: person(ali), to: person(sara), amount: 2000 },
        { from: person(omid), to: person(mina), amount: 2000 },
      ],
    });

    // A player left a table with no bots. The table host marks the seat
    // of the one who left. They owe each player of the other team.
    const table = await addTable(server.db, ali, { bots_allowed: 0 });
    const left = await addEndedGame(
      server.db,
      table,
      [ali, sara, omid, gone(mina)],
      { reason: "player_left" },
    );
    expect(
      await as.Ali!.ok(API.getGameAccounts, undefined, { gameId: left }),
    ).toMatchObject({
      reason: "player_left",
      leftBy: person(mina),
      lines: [
        { from: person(mina), to: person(ali), amount: 2000 },
        { from: person(mina), to: person(omid), amount: 2000 },
      ],
    });
    // Her partner Sara owes nothing from it.
    expect(short(await accounts("Sara"))).toEqual(["Ali 2000 (1)"]);

    // A table with no stake adds nothing.
    const free = await match([ali, sara, omid, mina], 0, 0);
    expect(
      await as.Ali!.ok(API.getGameAccounts, undefined, { gameId: free }),
    ).toMatchObject({
      stake: 0,
      lines: [],
    });
    // A game in play has no slip yet, and neither has a game nobody knows.
    await server.db
      .updateTable("games")
      .set({ status: "active", end_reason: null, ended_at: null, result: null })
      .where("id", "=", free)
      .execute();
    for (const gameId of [free, "no-such-game"]) {
      expect(
        (await as.Ali!.fail(API.getGameAccounts, undefined, { gameId })).code,
      ).toBe("not_found");
    }
    await checkTheBooks();
  });

  describe("a guest", () => {
    const hokmTable: CreateTableRequest = {
      game: "hokm",
      variant: null,
      name: "Friday night",
      visibility: "private",
      botsAllowed: true,
      voice: false,
      turnSeconds: null,
      stake: 2000,
      options: {},
    };
    let nima: UserRow;

    beforeEach(async () => {
      // Nima has no account. Ali invites him to a table by email.
      const tableId = (await as.Ali!.ok(API.createTable, hokmTable)).table.id;
      await as.Ali!.ok(
        API.inviteToTable,
        { email: "nima@example.com" },
        { tableId },
      );
      const browser = server.client();
      const { user } = await browser.ok(API.joinAsGuest, {
        token: linkToken(server.mailer.last("nima@example.com")),
        name: "Nima",
        locale: "en",
      });
      as.Nima = browser;
      nima = await row(user.id);
      expect(nima.role).toBe("guest");
    });

    it("is in the accounts like everyone, and sees only what concerns them", async () => {
      const lost = await match([ali, nima, sara, omid], 0); // Nima>Ali, Omid>Sara
      const won = await match([nima, sara, ali, mina], 0); // Sara>Nima, Mina>Ali
      const notHis = await match([sara, omid, mina, ali], 0); // Omid>Sara, Ali>Mina

      const his = await accounts("Nima");
      expect(his).toMatchObject({ owedToMe: 2000, iOwe: 2000, net: 0 });
      expect(short(his)).toEqual(["Sara 2000 (1)", "Ali -2000 (1)"]);
      // Nothing about the accounts between other people.
      expect(his.others).toEqual([]);
      // The others see him, marked as a guest.
      expect(
        (await accounts("Ali")).accounts.map((a) => a.user),
      ).toContainEqual(person(nima, true));
      expect((await accounts("Mina")).others).toContainEqual({
        from: person(nima, true),
        to: person(ali),
        amount: 2000,
      });

      // The slip of a game he played in, and of no other game.
      for (const gameId of [lost, won]) {
        expect(
          (await as.Nima!.ok(API.getGameAccounts, undefined, { gameId })).lines,
        ).toHaveLength(2);
      }
      expect(
        (
          await as.Nima!.fail(API.getGameAccounts, undefined, {
            gameId: notHis,
          })
        ).code,
      ).toBe("not_found");
      // A member may look at any game.
      expect(
        (await as.Mina!.ok(API.getGameAccounts, undefined, { gameId: lost }))
          .lines[0],
      ).toEqual({ from: person(nima, true), to: person(ali), amount: 2000 });
      // He has no account with Omid, so there is nothing to read.
      expect(
        (await as.Nima!.fail(API.getAccount, undefined, { userId: omid.id }))
          .code,
      ).toBe("not_found");

      // The same rule for paying: he marks what he is owed, not what he owes.
      expect(
        (
          await as.Nima!.fail(
            API.markPaid,
            { amount: 2000 },
            { userId: ali.id },
          )
        ).code,
      ).toBe("more_than_owed");
      expect((await pay("Nima", sara, 800)).balance).toBe(1200);
      expect((await pay("Ali", nima, 2000)).lines[0]).toMatchObject({
        kind: "payment",
        amount: -2000,
      });
      await checkTheBooks();
    });

    it("keeps the accounts when the guest signs up later", async () => {
      await match([ali, nima, sara, omid], 0); // Nima>Ali, Omid>Sara
      await pay("Ali", nima, 500);
      const asGuest = await accounts("Nima");

      // Nima joins the site with the address of his guest invite.
      await as.Ali!.ok(API.createInvite, { email: "nima@example.com" });
      const browser = server.client();
      const { user } = await browser.ok(API.signUp, {
        token: linkToken(server.mailer.last("nima@example.com")),
        name: "Nima Member",
        password: "Nima password",
        locale: "en",
      });
      expect(user).toMatchObject({ id: nima.id, role: "member" });
      as.Nima = browser;

      // The same accounts, and now also what a member sees.
      const asMember = await accounts("Nima");
      expect(asMember).toEqual({
        ...asGuest,
        others: [{ from: person(omid), to: person(sara), amount: 2000 }],
      });
      expect((await account("Nima", ali)).balance).toBe(-1500);
      // The others see a member with the new name.
      expect((await account("Ali", nima)).user).toEqual({
        id: nima.id,
        name: "Nima Member",
        guest: false,
      });
      await checkTheBooks();
    });
  });
});
