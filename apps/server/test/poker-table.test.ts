import {
  API,
  type AccountsResponse,
  type CreateTableRequest,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseKind } from "../src/db/database.ts";
import type { TableRow, UserRow } from "../src/db/schema.ts";
import { recordPokerTable } from "../src/records/poker-table.ts";
import { Records } from "../src/records/record.ts";
import { holdReadsTogether } from "./helpers/gate.ts";
import {
  addEndedGame,
  addPokerVisit,
  addTable,
  teamWon,
} from "./helpers/records.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
/** One stay: who, what they bought in for, what they left with. */
type Stay = [user: UserRow, boughtIn: number, leftWith: number];

/**
 * Who owes whom from poker. The tables and the stays are written to the
 * database as the table host writes them: a stay when a person leaves,
 * and the last stays together with the close of the table.
 */
describe("a poker table that closed", () => {
  let server: TestServer;
  /** The browser of each person. */
  let as: Record<string, Client>;
  let ali: UserRow;
  let sara: UserRow;
  let omid: UserRow;
  let mina: UserRow;
  let closedAt: number;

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
    closedAt = 100_000;
  });
  afterEach(() => server.close());

  /**
   * A poker table with the stays of its people. One chip is 100 of the
   * smallest unit. Without changes it is closed, a little later than
   * the table before.
   */
  const pokerTable = async (stays: Stay[], changes: Partial<TableRow> = {}) => {
    const table = await addTable(server.db, ali, {
      game: "poker",
      variant: "holdem",
      name: "Slow Hold'em",
      stake: 10000,
      chip_value: 100,
      seat_count: 6,
      closed_at: (closedAt += 1000),
      ...changes,
    });
    for (const [user, boughtIn, leftWith] of stays) {
      await addPokerVisit(server.db, table, user, {
        boughtIn,
        leftWith,
        leftAt: table.closed_at ?? closedAt,
      });
    }
    return table;
  };
  const marks = () =>
    server.db.selectFrom("table_records").selectAll().execute();
  const lineRows = () =>
    server.db
      .selectFrom("account_lines")
      .selectAll()
      .orderBy("amount", "desc")
      .execute();
  const accounts = (name: string) => as[name]!.ok(API.getAccounts);
  const account = (name: string, other: UserRow) =>
    as[name]!.ok(API.getAccount, undefined, { userId: other.id });
  const slip = (name: string, table: TableRow) =>
    as[name]!.ok(API.getTableAccounts, undefined, { tableId: table.id });
  const person = (user: UserRow, guest = false) => ({
    id: user.id,
    name: user.name,
    guest,
  });
  /** An account in short: "Sara 2000 (2)". */
  const short = (list: AccountsResponse) =>
    list.accounts.map((a) => `${a.user.name} ${a.balance} (${a.games})`);

  /**
   * What must hold for everyone: every total is the sum of its lines,
   * two people see the same account from both sides, and all the money
   * of the site adds up to zero.
   */
  const checkTheBooks = async (names = Object.keys(as)) => {
    let site = 0;
    for (const name of names) {
      const mine = await accounts(name);
      const me = (await as[name]!.ok(API.getSession)).user!;
      let owedToMe = 0;
      let iOwe = 0;
      for (const summary of mine.accounts) {
        const full = await as[name]!.ok(API.getAccount, undefined, {
          userId: summary.user.id,
        });
        const sum = full.lines.reduce((total, line) => total + line.amount, 0);
        expect(full.balance).toBe(sum);
        expect(summary.balance).toBe(sum);
        expect(summary.games).toBe(
          full.lines.filter((line) => line.kind !== "payment").length,
        );
        if (sum > 0) owedToMe += sum;
        else iOwe -= sum;
        const other = as[summary.user.name];
        if (other) {
          const theirs = await other.ok(API.getAccount, undefined, {
            userId: me.id,
          });
          expect(theirs.balance + sum).toBe(0);
          expect(theirs.lines.map((line) => line.id)).toEqual(
            full.lines.map((line) => line.id),
          );
        }
      }
      expect(mine).toMatchObject({ owedToMe, iOwe, net: owedToMe - iOwe });
      site += mine.net;
    }
    expect(site).toBe(0);
  };

  describe("in the records", () => {
    it("writes who owes whom once, with the time the table closed", async () => {
      // Ali won 6500. Sara lost 4000 and Omid 2500.
      const table = await pokerTable([
        [ali, 10000, 16500],
        [sara, 10000, 6000],
        [omid, 10000, 7500],
      ]);
      expect(await recordPokerTable(server.db, table.id, 900_000)).toBe(true);

      expect(await marks()).toEqual([
        { table_id: table.id, recorded_at: 900_000 },
      ]);
      const lines = await lineRows();
      expect(
        lines.map(({ id, ...line }) => {
          expect(id).toBeTruthy();
          return line;
        }),
      ).toEqual(
        [
          { from_id: sara.id, amount: 4000 },
          { from_id: omid.id, amount: 2500 },
        ].map((line) => ({
          ...line,
          kind: "table",
          to_id: ali.id,
          // The line is from the table, not from one hand of it.
          game_id: null,
          table_id: table.id,
          marked_by: null,
          at: table.closed_at,
        })),
      );

      // Asked again, in every way: nothing more.
      expect(await recordPokerTable(server.db, table.id, 950_000)).toBe(false);
      const records = new Records(server.ctx);
      await records.catchUp();
      await records.catchUp();
      expect(await lineRows()).toEqual(lines);
      expect(await marks()).toHaveLength(1);
    });

    it("settles a table once when its close is handled twice at the same moment", async () => {
      const table = await pokerTable([
        [ali, 10000, 16500],
        [sara, 10000, 6000],
        [omid, 10000, 7500],
      ]);
      // On PostgreSQL, make the two calls overlap for sure: each one is
      // held after its check ("this table was not settled yet") until
      // both have done that check. Without the rule in recordPokerTable
      // both then write: the lines are there twice, or one call fails.
      // SQLite runs one transaction at a time: the calls cannot overlap
      // there, so on SQLite this test cannot fail and only shows the
      // result.
      const db =
        databaseKind(server.database.url) === "postgres"
          ? server.db.withPlugin(holdReadsTogether("table_records", 2))
          : server.db;
      const outcomes = await Promise.all([
        recordPokerTable(db, table.id, 7000),
        recordPokerTable(db, table.id, 7001),
      ]);
      expect(outcomes.sort()).toEqual([false, true]);
      expect(await marks()).toHaveLength(1);
      expect((await lineRows()).map((line) => line.amount)).toEqual([
        4000, 2500,
      ]);
    });

    it("settles the tables that closed while nobody looked, also after a restart", async () => {
      const first = await pokerTable([
        [ali, 10000, 12000],
        [sara, 10000, 8000],
      ]);
      await new Records(server.ctx).catchUp();
      // Two more tables close. The server stops before anyone looks.
      const second = await pokerTable([
        [omid, 10000, 13000],
        [mina, 10000, 7000],
      ]);
      const playChips = await pokerTable(
        [
          [ali, 0, 0],
          [sara, 0, 0],
        ],
        { stake: 0, chip_value: 0 },
      );
      // What is left alone: a poker table that is still open, though
      // Mina left it with a loss, and a table of another game.
      const open = await pokerTable([[mina, 10000, 2000]], {
        status: "waiting",
        closed_at: null,
      });
      const hokm = await addTable(server.db, ali);
      await server.stop();
      server = await startTestServer({ database: server.database });

      await new Records(server.ctx).catchUp();
      // A table with play chips is marked as settled too, with no lines.
      expect((await marks()).map((mark) => mark.table_id).sort()).toEqual(
        [first.id, second.id, playChips.id].sort(),
      );
      const lines = await lineRows();
      expect(lines.map((l) => [l.table_id, l.amount, l.at])).toEqual([
        [second.id, 3000, second.closed_at],
        [first.id, 2000, first.closed_at],
      ]);
      expect(await recordPokerTable(server.db, open.id, 1)).toBe(false);
      expect(await recordPokerTable(server.db, hokm.id, 1)).toBe(false);
      expect(await recordPokerTable(server.db, "no-such-table", 1)).toBe(false);

      // The open table closes, with the last stays in the same change.
      await addPokerVisit(server.db, open, ali, {
        boughtIn: 10000,
        leftWith: 18000,
      });
      await server.db
        .updateTable("tables")
        .set({ status: "closed", closed_at: 500_000 })
        .where("id", "=", open.id)
        .execute();
      await new Records(server.ctx).catchUp();
      expect(
        (await lineRows()).filter((line) => line.table_id === open.id),
      ).toMatchObject([
        { from_id: mina.id, to_id: ali.id, amount: 8000, at: 500_000 },
      ]);
    });

    it("skips a table it cannot read, settles the others, and says so in the log", async () => {
      const broken = await pokerTable(
        [
          [ali, 10000, 12000],
          [sara, 10000, 8000],
        ],
        { closed_at: null },
      );
      const good = await pokerTable([
        [omid, 10000, 13000],
        [mina, 10000, 7000],
      ]);
      const errors: string[] = [];
      const records = new Records({
        ...server.ctx,
        log: { ...server.ctx.log, error: (message) => errors.push(message) },
      });
      await records.catchUp();
      await records.catchUp();
      expect((await marks()).map((mark) => mark.table_id)).toEqual([good.id]);
      // It is said once, not at every look.
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(broken.id);

      // The table is not lost. Once it can be read, it is settled.
      await server.db
        .updateTable("tables")
        .set({ closed_at: 600_000 })
        .where("id", "=", broken.id)
        .execute();
      await new Records(server.ctx).catchUp();
      expect(await marks()).toHaveLength(2);
      expect(await lineRows()).toHaveLength(2);
    });
  });

  describe("through the calls", () => {
    it("shows the lines of a poker table in the accounts, like the lines of a match", async () => {
      // A match of Hokm first: Ali lost the stake of 2000 to Sara.
      const match = await addEndedGame(
        server.db,
        await addTable(server.db, ali, { name: "Hokm night" }),
        [ali, sara, null, null],
        { result: teamWon(1), endedAt: 50_000 },
      );
      // Then a poker table: Ali won 6500. Sara lost 4000 and Omid 2500.
      const table = await pokerTable([
        [ali, 10000, 16500],
        [sara, 10000, 6000],
        [omid, 10000, 7500],
      ]);

      const mine = await accounts("Ali");
      expect(mine).toMatchObject({ owedToMe: 4500, iOwe: 0, net: 4500 });
      // A poker table counts as one game of the account.
      expect(short(mine)).toEqual(["Omid 2500 (1)", "Sara 2000 (2)"]);
      expect(mine.accounts[0]!.lastAt).toBe(table.closed_at);
      // Mina sees it among the others. Sara owes Ali 4000 from poker
      // and is owed 2000 from Hokm: one line of 2000.
      expect(
        (await accounts("Mina")).others.map(
          (d) => `${d.from.name}>${d.to.name} ${d.amount}`,
        ),
      ).toEqual(["Omid>Ali 2500", "Sara>Ali 2000"]);

      const withSara = await account("Ali", sara);
      expect(withSara).toMatchObject({ user: person(sara), balance: 2000 });
      expect(
        withSara.lines.map(({ id, ...line }) => {
          expect(id).toBeTruthy();
          return line;
        }),
      ).toEqual([
        {
          kind: "table",
          at: table.closed_at,
          amount: 4000,
          tableId: table.id,
          game: "poker",
          tableName: "Slow Hold'em",
        },
        {
          kind: "game",
          at: 50_000,
          amount: -2000,
          gameId: match,
          game: "hokm",
          tableName: "Hokm night",
        },
      ]);
      // Sara sees the same line from her side.
      expect((await account("Sara", ali)).lines[0]).toMatchObject({
        kind: "table",
        id: withSara.lines[0]!.id,
        amount: -4000,
      });

      // A debt from poker is marked as paid like any other.
      expect(
        (await as.Sara!.fail(API.markPaid, { amount: 1 }, { userId: ali.id }))
          .code,
      ).toBe("more_than_owed");
      const paid = await as.Ali!.ok(
        API.markPaid,
        { amount: 2500 },
        { userId: omid.id },
      );
      expect(paid.balance).toBe(0);
      expect(paid.lines.map((line) => [line.kind, line.amount])).toEqual([
        ["payment", -2500],
        ["table", 2500],
      ]);
      await checkTheBooks();
    });

    it("gives the slip of a table: what each person won or lost, and who owes whom", async () => {
      const table = await pokerTable([
        // Ali came twice: he lost a buy-in, came back and won.
        [ali, 20000, 0],
        [sara, 10000, 6000],
        [omid, 10000, 7500],
        [ali, 10000, 36500],
      ]);
      expect(await slip("Mina", table)).toEqual({
        tableId: table.id,
        game: "poker",
        tableName: "Slow Hold'em",
        closedAt: table.closed_at,
        chipValue: 100,
        players: [
          {
            user: person(ali),
            buyIns: 2,
            boughtIn: 30000,
            leftWith: 36500,
            net: 6500,
            settled: 6500,
          },
          {
            user: person(omid),
            buyIns: 1,
            boughtIn: 10000,
            leftWith: 7500,
            net: -2500,
            settled: -2500,
          },
          {
            user: person(sara),
            buyIns: 1,
            boughtIn: 10000,
            leftWith: 6000,
            net: -4000,
            settled: -4000,
          },
        ],
        lines: [
          { from: person(sara), to: person(ali), amount: 4000 },
          { from: person(omid), to: person(ali), amount: 2500 },
        ],
      });

      // A table with play chips: a slip with nothing on it.
      const forFun = await pokerTable(
        [
          [ali, 0, 0],
          [sara, 0, 0],
        ],
        { stake: 0, chip_value: 0, name: "For fun" },
      );
      expect(await slip("Ali", forFun)).toMatchObject({
        tableName: "For fun",
        chipValue: 0,
        players: [
          { user: person(ali), net: 0, settled: 0 },
          { user: person(sara), net: 0, settled: 0 },
        ],
        lines: [],
      });

      // No slip: a table that is still open, a table of another game,
      // a table nobody knows, and for a person who is not logged in.
      const open = await pokerTable([[mina, 10000, 2000]], {
        status: "waiting",
        closed_at: null,
      });
      const hokm = await addTable(server.db, ali);
      for (const tableId of [open.id, hokm.id, "no-such-table"]) {
        expect(
          await as.Ali!.fail(API.getTableAccounts, undefined, { tableId }),
        ).toEqual({ status: 404, code: "not_found" });
      }
      expect(
        (
          await server
            .client()
            .fail(API.getTableAccounts, undefined, { tableId: table.id })
        ).code,
      ).toBe("unauthorized");
      // The open table added nothing: Mina owes nobody yet.
      expect((await accounts("Mina")).accounts).toEqual([]);
    });

    it("settles only what people lost to people when bots won or lost, and the stats keep each person's own money", async () => {
      // The bots won 4000: Ali won 6000, Sara lost 8000, Omid lost 2000.
      const botsWon = await pokerTable(
        [
          [ali, 10000, 16000],
          [sara, 10000, 2000],
          [omid, 10000, 8000],
        ],
        { name: "Bots won" },
      );
      // The bots lost 6000: Ali won 9000, Mina won 3000, Omid lost 6000.
      const botsLost = await pokerTable(
        [
          [ali, 10000, 19000],
          [mina, 10000, 13000],
          [omid, 10000, 4000],
        ],
        { name: "Bots lost" },
      );
      // Only bots to play against: Mina won 5000 from them.
      const alone = await pokerTable([[mina, 10000, 15000]], {
        name: "Alone",
      });

      const first = await slip("Ali", botsWon);
      expect(first.players.map((p) => [p.user.name, p.net, p.settled])).toEqual(
        [
          ["Ali", 6000, 6000],
          // The 6000 that move are paid 8000 to 2000.
          ["Omid", -2000, -1200],
          ["Sara", -8000, -4800],
        ],
      );
      expect(first.lines).toEqual([
        { from: person(sara), to: person(ali), amount: 4800 },
        { from: person(omid), to: person(ali), amount: 1200 },
      ]);
      const second = await slip("Ali", botsLost);
      expect(
        second.players.map((p) => [p.user.name, p.net, p.settled]),
      ).toEqual([
        // The 6000 that move are shared 9000 to 3000.
        ["Ali", 9000, 4500],
        ["Mina", 3000, 1500],
        ["Omid", -6000, -6000],
      ]);
      expect((await slip("Ali", alone)).lines).toEqual([]);

      // The stats say what each person won or lost at poker, bots and
      // all. The accounts say what people owe each other. With bots at
      // the table the two are not the same.
      const slips = [first, second, await slip("Ali", alone)];
      const expected = {
        Ali: { stats: 15000, owed: 10500 },
        Sara: { stats: -8000, owed: -4800 },
        Omid: { stats: -8000, owed: -7200 },
        Mina: { stats: 8000, owed: 1500 },
      };
      for (const [name, { stats, owed }] of Object.entries(expected)) {
        const mine = slips.flatMap((one) =>
          one.players.filter((player) => player.user.name === name),
        );
        expect(mine.reduce((sum, player) => sum + player.net, 0)).toBe(stats);
        expect((await as[name]!.ok(API.getStats)).games.poker?.net).toBe(stats);
        expect(mine.reduce((sum, player) => sum + player.settled, 0)).toBe(
          owed,
        );
        expect((await accounts(name)).net).toBe(owed);
        // The history has one line per stay, with the person's own money.
        const history = (await as[name]!.ok(API.getHistory)).games;
        expect(history.reduce((sum, game) => sum + game.net, 0)).toBe(stats);
      }
      // On every slip, what the people get and pay adds up to zero.
      for (const one of slips) {
        expect(one.players.reduce((sum, p) => sum + p.settled, 0)).toBe(0);
        for (const player of one.players) {
          const fromLines = one.lines.reduce(
            (sum, line) =>
              sum +
              (line.to.id === player.user.id ? line.amount : 0) -
              (line.from.id === player.user.id ? line.amount : 0),
            0,
          );
          expect(fromLines).toBe(player.settled);
        }
      }
      await checkTheBooks();
    });

    it("agrees with the stats when no bot played: a person's poker money is what they are owed", async () => {
      await pokerTable([
        [ali, 10000, 16500],
        [sara, 10000, 6000],
        [omid, 10000, 7500],
      ]);
      await pokerTable([
        [ali, 10000, 3000],
        [mina, 20000, 21000],
        [omid, 10000, 16000],
      ]);
      for (const name of Object.keys(as)) {
        const stats = (await as[name]!.ok(API.getStats)).games.poker!;
        expect((await accounts(name)).net).toBe(stats.net);
      }
      await checkTheBooks();
    });

    it("counts a guest like everyone, and keeps their lines when they sign up", async () => {
      // Nima has no account. Ali invites him to a table by email.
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
      const tableId = (await as.Ali!.ok(API.createTable, hokmTable)).table.id;
      await as.Ali!.ok(
        API.inviteToTable,
        { email: "nima@example.com" },
        { tableId },
      );
      const guest = server.client();
      const nima = await row(
        (
          await guest.ok(API.joinAsGuest, {
            token: linkToken(server.mailer.last("nima@example.com")),
            name: "Nima",
            locale: "en",
          })
        ).user.id,
      );
      as.Nima = guest;

      // Nima won 3000: 2000 from Sara and 1000 from Ali.
      const played = await pokerTable([
        [nima, 10000, 13000],
        [sara, 10000, 8000],
        [ali, 10000, 9000],
      ]);
      const notHis = await pokerTable([
        [omid, 10000, 13000],
        [mina, 10000, 7000],
      ]);

      const his = await accounts("Nima");
      expect(his).toMatchObject({ owedToMe: 3000, iOwe: 0, others: [] });
      expect(short(his)).toEqual(["Ali 1000 (1)", "Sara 2000 (1)"]);
      // The slip of the table he played at, and of no other table.
      expect((await slip("Nima", played)).lines).toEqual([
        { from: person(sara), to: person(nima, true), amount: 2000 },
        { from: person(ali), to: person(nima, true), amount: 1000 },
      ]);
      expect(
        (
          await guest.fail(API.getTableAccounts, undefined, {
            tableId: notHis.id,
          })
        ).code,
      ).toBe("not_found");
      // A member reads the slip of any table, with the guest marked.
      expect((await slip("Mina", played)).players[0]!.user).toEqual(
        person(nima, true),
      );
      await checkTheBooks(["Ali", "Sara", "Omid", "Mina", "Nima"]);

      // Nima joins the site with the address of his guest invite.
      await as.Ali!.ok(API.createInvite, { email: "nima@example.com" });
      const member = server.client();
      const { user } = await member.ok(API.signUp, {
        token: linkToken(server.mailer.last("nima@example.com")),
        name: "Nima",
        password: "Nima password",
        locale: "en",
      });
      expect(user).toMatchObject({ id: nima.id, role: "member" });
      as.Nima = member;
      expect(short(await accounts("Nima"))).toEqual(short(his));
      expect((await slip("Nima", notHis)).lines).toHaveLength(1);
      expect((await slip("Ali", played)).players[0]!.user).toEqual(
        person(nima),
      );
    });

    it("settles a table at the first look after it closed, and once, also after a restart", async () => {
      const table = await pokerTable([
        [ali, 10000, 16500],
        [sara, 10000, 6000],
        [omid, 10000, 7500],
      ]);
      // The server stops before anyone looked.
      await server.stop();
      server = await startTestServer({ database: server.database });
      const again = server.client();
      again.cookie = as.Ali!.cookie;
      for (let look = 0; look < 3; look++) {
        expect(short(await again.ok(API.getAccounts))).toEqual([
          "Omid 2500 (1)",
          "Sara 4000 (1)",
        ]);
      }
      expect(await lineRows()).toHaveLength(2);
      expect(await marks()).toMatchObject([{ table_id: table.id }]);
    });
  });
});
