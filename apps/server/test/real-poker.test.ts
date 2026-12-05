import type { PokerLegal, PokerView } from "@charbarg/engine";
import {
  API,
  type CreateTableRequest,
  type TableAccountsResponse,
  type TableInfo,
} from "@charbarg/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultGames } from "../src/tables/registry.ts";
import type { StoredSheet } from "../src/tables/sheet.ts";
import { playHands } from "./helpers/play.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/** The buy-in in chips. One chip is one euro: 100 cents. */
const BUY_IN = 2000;
const CHIP = 100;
/** No extra time to show the end of a hand. */
const QUICK = { pokerHandEnd: { boardCardMs: 0, showdownMs: 0 } };
const pokerTable = (
  changes: Partial<CreateTableRequest> = {},
): CreateTableRequest => ({
  game: "poker",
  variant: "holdem",
  name: "Poker night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: BUY_IN * CHIP,
  options: { smallBlind: 10, bigBlind: 20 },
  seats: 6,
  ...changes,
});

const can = (view: PokerView, type: PokerLegal["type"]) =>
  view.legalActions.find((entry) => entry.type === type);
/** Never folds and never raises. */
const caller = (view: PokerView): unknown => {
  if (can(view, "check")) return { type: "check" };
  return can(view, "call") ? { type: "call" } : { type: "fold" };
};
/** Puts in all the chips the rules allow, every time. */
const shover = (view: PokerView): unknown => {
  for (const type of ["raise", "bet"] as const) {
    const range = can(view, type) as { max: number } | undefined;
    if (range) return { type, amount: range.max };
  }
  return caller(view);
};

/**
 * Real poker tables, played through the table host over real sockets
 * until the last person leaves and the table closes. Then the slip of
 * the table, the accounts, the stats and the history are read and
 * checked against the score sheet that the table host kept.
 */
describe("the records of a real poker table", () => {
  let server: TestServer;
  let sockets: TableSocket[] = [];
  let agents: { stop(): Promise<void> }[] = [];
  /** The browser and the id of each person. */
  let who: Record<string, { browser: Client; id: string }>;

  const start = async (
    env: Record<string, string> = {},
    database?: TestServer["database"],
  ) => {
    server = await startTestServer({
      games: defaultGames(QUICK),
      env: {
        BOT_DELAY_MS: "0",
        SEAT_GRACE_SECONDS: "600",
        NEXT_HAND_SECONDS: "0.05",
        ...env,
      },
      listen: true,
      ...(database ? { database } : {}),
    });
  };
  /** Start a server with the admin Ali and these members. */
  const open = async (members: string[], env: Record<string, string> = {}) => {
    await start(env);
    const admin = await server.admin();
    who = {
      Ali: { browser: admin, id: (await admin.ok(API.getSession)).user!.id },
    };
    for (const name of members) {
      const { browser, user } = await server.member(name);
      who[name] = { browser, id: user.id };
    }
  };
  const quiet = async () => {
    await Promise.all(agents.map((agent) => agent.stop()));
    await Promise.all(sockets.map((socket) => socket.close()));
    agents = [];
    sockets = [];
  };
  afterEach(async () => {
    await quiet();
    await server.close();
  });

  const call = (name: string) => who[name]!.browser;
  const person = (name: string) => ({ id: who[name]!.id, name, guest: false });
  const connect = (tableId: string, name: string) => {
    const socket = new TableSocket(server.address!, tableId, call(name));
    sockets.push(socket);
    return socket;
  };
  const play = (socket: TableSocket, how: (view: PokerView) => unknown) => {
    const agent = playHands(socket, server.advance, how as never);
    agents.push(agent);
    return agent;
  };
  const until = <T>(check: () => T | Promise<T>) =>
    vi.waitFor(check, { timeout: 30_000, interval: 10 });
  const rounds = (socket: TableSocket) =>
    socket.messages.filter((m) => m.type === "gameOver").length;
  const info = async (tableId: string): Promise<TableInfo> =>
    (await call("Ali").ok(API.getTable, undefined, { tableId })).table;

  /**
   * While people play: a person with no chips buys in again, and the
   * host starts again when the table had too few players.
   */
  const keepGoing = (tableId: string) => {
    let looking = true;
    const loop = (async () => {
      while (looking) {
        const table = await info(tableId);
        for (const seat of table.seats) {
          if (seat.kind !== "person" || seat.chips !== 0) continue;
          await call(seat.user.name).ok(API.buyIn, undefined, { tableId });
        }
        const now = await info(tableId);
        if (now.status === "waiting" && now.you.canStart) {
          await call("Ali").ok(API.startGame, undefined, { tableId });
        }
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    })();
    return async () => {
      looking = false;
      await loop;
    };
  };

  /**
   * What the table host says each person won or lost at a closed table,
   * in money, and the same for all its bots together. It comes from the
   * score sheet of the table, not from the records.
   */
  const fromSheet = async (tableId: string) => {
    const table = await server.db
      .selectFrom("tables")
      .select(["sheet", "status", "closed_at"])
      .where("id", "=", tableId)
      .executeTakeFirstOrThrow();
    expect(table.status).toBe("closed");
    const sheet = JSON.parse(table.sheet!) as StoredSheet;
    expect(sheet.leaving).toEqual([]);
    const people: Record<string, number> = {};
    for (const line of sheet.gone) {
      people[line.user.name] = (line.leftWith - line.boughtIn) * CHIP;
    }
    return {
      people,
      bots: (sheet.bots.leftWith - sheet.bots.boughtIn) * CHIP,
      closedAt: table.closed_at!,
      hands: sheet.handCount,
    };
  };

  /** What must hold for the slip of any table. */
  const checkSlip = (slip: TableAccountsResponse) => {
    expect(slip.players.reduce((sum, p) => sum + p.settled, 0)).toBe(0);
    for (const player of slip.players) {
      expect(player.net).toBe(player.leftWith - player.boughtIn);
      const fromLines = slip.lines.reduce(
        (sum, line) =>
          sum +
          (line.to.id === player.user.id ? line.amount : 0) -
          (line.from.id === player.user.id ? line.amount : 0),
        0,
      );
      expect(fromLines).toBe(player.settled);
      // Nobody gets more than they won or pays more than they lost.
      expect(Math.abs(player.settled)).toBeLessThanOrEqual(
        Math.abs(player.net),
      );
      expect(player.settled * player.net).toBeGreaterThanOrEqual(0);
    }
    for (const line of slip.lines) expect(line.amount).toBeGreaterThan(0);
  };

  it("settles a table of three people when the last one leaves, also when the server stops right after", async () => {
    await open(["Sara", "Omid"]);
    const three = ["Ali", "Sara", "Omid"];
    const tableId = (await call("Ali").ok(API.createTable, pokerTable())).table
      .id;
    const here = { tableId };
    await call("Sara").ok(API.sitDown, { seat: 1 }, here);
    await call("Omid").ok(API.sitDown, { seat: 2 }, here);
    const socket = Object.fromEntries(
      three.map((name) => [name, connect(tableId, name)]),
    );
    await Promise.all(
      three.map((name) => socket[name]!.waitFor((m) => m.type === "table")),
    );

    await call("Ali").ok(API.startGame, undefined, here);
    let rest = keepGoing(tableId);
    play(socket.Ali!, caller);
    // Sara puts all her chips in, in every hand: chips move fast.
    const saraPlays = play(socket.Sara!, shover);
    play(socket.Omid!, caller);
    await until(() => expect(rounds(socket.Ali!)).toBeGreaterThanOrEqual(5));

    // Sara leaves. Her stay is over once the hand she left in is over.
    await saraPlays.stop();
    await rest();
    await call("Sara").ok(API.leaveTable, undefined, here);
    rest = keepGoing(tableId);
    await until(async () =>
      expect(
        await server.db.selectFrom("poker_visits").select("user_id").execute(),
      ).toEqual([{ user_id: who.Sara!.id }]),
    );
    // The table is still open: nothing is owed yet, and it has no slip.
    // The stats of Sara have her stay already.
    for (const name of three) {
      expect((await call(name).ok(API.getAccounts)).accounts).toEqual([]);
    }
    expect(
      (await call("Sara").fail(API.getTableAccounts, undefined, here)).code,
    ).toBe("not_found");
    expect((await call("Sara").ok(API.getStats)).games.poker?.played).toBe(1);
    expect(
      await server.db.selectFrom("table_records").selectAll().execute(),
    ).toEqual([]);

    // The other two play three more hands. Then they leave too, and
    // the table closes.
    const sofar = rounds(socket.Ali!);
    await until(() =>
      expect(rounds(socket.Ali!)).toBeGreaterThanOrEqual(sofar + 3),
    );
    await rest();
    await quiet();
    await call("Omid").ok(API.leaveTable, undefined, here);
    await call("Ali").ok(API.leaveTable, undefined, here);
    expect((await call("Ali").ok(API.listTables)).tables).toEqual([]);

    // The server stops before anyone asked for the accounts, and starts
    // again.
    const database = server.database;
    await server.stop();
    await start({}, database);
    for (const name of three) {
      const again = server.client();
      again.cookie = who[name]!.browser.cookie;
      who[name]!.browser = again;
    }

    const sheet = await fromSheet(tableId);
    expect(sheet.hands).toBeGreaterThanOrEqual(8);
    // No bots: what the three won and lost adds up to zero.
    expect(sheet.bots).toBe(0);
    expect(Object.keys(sheet.people).sort()).toEqual([...three].sort());
    expect(Object.values(sheet.people).reduce((a, b) => a + b, 0)).toBe(0);
    expect(Object.values(sheet.people).some((net) => net !== 0)).toBe(true);

    const slip = await call("Sara").ok(API.getTableAccounts, undefined, here);
    checkSlip(slip);
    expect(slip).toMatchObject({
      tableId,
      game: "poker",
      tableName: "Poker night",
      closedAt: sheet.closedAt,
      chipValue: CHIP,
    });
    // The slip has the numbers of the score sheet. With no bots,
    // everyone gets or pays all of their own money.
    expect(
      Object.fromEntries(slip.players.map((p) => [p.user.name, p.net])),
    ).toEqual(sheet.people);
    for (const player of slip.players) {
      expect(player.settled).toBe(player.net);
      expect(player.boughtIn).toBe(player.buyIns * BUY_IN * CHIP);
    }
    // Three people need two payments at the most, from losers to winners.
    expect(slip.lines.length).toBeGreaterThanOrEqual(1);
    expect(slip.lines.length).toBeLessThanOrEqual(2);
    for (const line of slip.lines) {
      expect(sheet.people[line.from.name]).toBeLessThan(0);
      expect(sheet.people[line.to.name]).toBeGreaterThan(0);
    }

    // For each of the three: the accounts, the stats and the history
    // say the same as the score sheet. Asked twice, nothing changes.
    for (let look = 0; look < 2; look++) {
      for (const name of three) {
        const net = sheet.people[name]!;
        const accounts = await call(name).ok(API.getAccounts);
        expect(accounts.net).toBe(net);
        for (const account of accounts.accounts) {
          const full = await call(name).ok(API.getAccount, undefined, {
            userId: account.user.id,
          });
          expect(full.balance).toBe(account.balance);
          // One line, from this table, with the time it closed.
          expect(full.lines).toHaveLength(1);
          expect(full.lines[0]).toMatchObject({
            kind: "table",
            at: sheet.closedAt,
            amount: account.balance,
            tableId,
            game: "poker",
            tableName: "Poker night",
          });
          const line = slip.lines.find(
            (one) =>
              [one.from.id, one.to.id].sort().join() ===
              [who[name]!.id, account.user.id].sort().join(),
          )!;
          expect(Math.abs(account.balance)).toBe(line.amount);
          expect(account.balance > 0).toBe(line.to.id === who[name]!.id);
        }
        expect(accounts.accounts).toHaveLength(
          slip.lines.filter(
            (line) =>
              line.from.id === who[name]!.id || line.to.id === who[name]!.id,
          ).length,
        );
        const stats = (await call(name).ok(API.getStats)).games.poker!;
        expect(stats).toEqual({
          played: 1,
          won: net > 0 ? 1 : 0,
          lost: net < 0 ? 1 : 0,
          net,
        });
        const history = (await call(name).ok(API.getHistory)).games;
        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({ kind: "poker", net });
      }
    }
    // In the database: the table is marked once, and its lines are the
    // lines of the slip.
    expect(
      (await server.db.selectFrom("table_records").selectAll().execute()).map(
        (mark) => mark.table_id,
      ),
    ).toEqual([tableId]);
    const rows = await server.db
      .selectFrom("account_lines")
      .selectAll()
      .execute();
    expect(rows).toHaveLength(slip.lines.length);
    for (const one of rows) {
      expect(one).toMatchObject({
        kind: "table",
        game_id: null,
        table_id: tableId,
        at: sheet.closedAt,
      });
    }
  }, 120_000);

  it("settles only what the people lost to each other at a table with a bot", async () => {
    // A longer wait between two hands, so that the people can leave
    // between two hands: then the last hand counts for sure.
    await open(["Sara"], { NEXT_HAND_SECONDS: "0.7" });
    let withBots = 0;
    // A bot that broke even is like no bot. So play tables until the
    // bot won or lost at one. Every table is checked.
    for (let table = 0; table < 4 && withBots === 0; table++) {
      const tableId = (await call("Ali").ok(API.createTable, pokerTable()))
        .table.id;
      const here = { tableId };
      await call("Sara").ok(API.sitDown, { seat: 1 }, here);
      await call("Ali").ok(API.addBot, { seat: 3 }, here);
      const ali = connect(tableId, "Ali");
      const sara = connect(tableId, "Sara");
      await Promise.all(
        [ali, sara].map((s) => s.waitFor((m) => m.type === "table")),
      );
      await call("Ali").ok(API.startGame, undefined, here);
      play(ali, caller);
      play(sara, shover);

      // After each hand: is the line of the bots up or down? Then
      // both people leave, before the next hand starts.
      for (let hand = 1; ; hand++) {
        await until(() => expect(rounds(ali)).toBeGreaterThanOrEqual(hand));
        const now = await until(async () => {
          const seen = await info(tableId);
          expect(seen.sheet!.hands).toHaveLength(Math.min(hand, 10));
          return seen;
        });
        const bots = now.sheet!.players.find((line) => line.user === null);
        const broke = now.seats.some(
          (seat) => seat.kind === "person" && seat.chips === 0,
        );
        if ((bots && bots.net !== 0) || broke || hand >= 8) break;
      }
      await quiet();
      await call("Sara").ok(API.leaveTable, undefined, here);
      await call("Ali").ok(API.leaveTable, undefined, here);

      const sheet = await fromSheet(tableId);
      const { Ali: a, Sara: s } = sheet.people as { Ali: number; Sara: number };
      expect(a + s + sheet.bots).toBe(0);
      if (sheet.bots !== 0) withBots += 1;

      // Two people: one line at the most, from the one who lost to the
      // one who won, for the smaller of the two amounts. That is all of
      // one person's money, and less than the money of the other when
      // the bot won or lost the rest.
      const moves = a * s < 0 ? Math.min(Math.abs(a), Math.abs(s)) : 0;
      const [winner, loser] = a > 0 ? ["Ali", "Sara"] : ["Sara", "Ali"];
      const slip = await call("Ali").ok(API.getTableAccounts, undefined, here);
      checkSlip(slip);
      expect(slip.lines).toEqual(
        moves === 0
          ? []
          : [{ from: person(loser!), to: person(winner!), amount: moves }],
      );
      expect(
        Object.fromEntries(slip.players.map((p) => [p.user.name, p.net])),
      ).toEqual({ Ali: a, Sara: s });
      expect(
        Object.fromEntries(slip.players.map((p) => [p.user.name, p.settled])),
      ).toEqual(
        moves === 0
          ? { Ali: 0, Sara: 0 }
          : { [winner!]: moves, [loser!]: 0 - moves },
      );
    }
    expect(withBots).toBe(1);

    // Over all the tables: the stats have each person's own money, bots
    // and all. The accounts have what the two owe each other.
    const tables = await server.db.selectFrom("tables").select("id").execute();
    let aliOwn = 0;
    let aliOwed = 0;
    for (const { id } of tables) {
      const slip = await call("Sara").ok(API.getTableAccounts, undefined, {
        tableId: id,
      });
      const mine = slip.players.find((p) => p.user.name === "Ali")!;
      aliOwn += mine.net;
      aliOwed += mine.settled;
    }
    expect((await call("Ali").ok(API.getStats)).games.poker?.net).toBe(aliOwn);
    expect((await call("Ali").ok(API.getAccounts)).net).toBe(aliOwed);
    expect((await call("Sara").ok(API.getAccounts)).net).toBe(0 - aliOwed);
    // One line in the accounts per table that moved money.
    const account = await call("Ali")
      .ok(API.getAccount, undefined, { userId: who.Sara!.id })
      .catch(() => null);
    expect(account?.balance ?? 0).toBe(aliOwed);
    for (const line of account?.lines ?? []) {
      expect(line).toMatchObject({ kind: "table", game: "poker" });
    }
  }, 180_000);

  it("adds nothing for a table with play chips", async () => {
    await open(["Sara"]);
    const tableId = (
      await call("Ali").ok(
        API.createTable,
        pokerTable({ stake: 0, name: "For fun" }),
      )
    ).table.id;
    const here = { tableId };
    await call("Sara").ok(API.sitDown, { seat: 1 }, here);
    const ali = connect(tableId, "Ali");
    const sara = connect(tableId, "Sara");
    await Promise.all(
      [ali, sara].map((s) => s.waitFor((m) => m.type === "table")),
    );
    await call("Ali").ok(API.startGame, undefined, here);
    const rest = keepGoing(tableId);
    play(ali, caller);
    play(sara, shover);
    await until(() => expect(rounds(ali)).toBeGreaterThanOrEqual(3));
    await rest();
    await quiet();
    await call("Sara").ok(API.leaveTable, undefined, here);
    await call("Ali").ok(API.leaveTable, undefined, here);

    const slip = await call("Sara").ok(API.getTableAccounts, undefined, here);
    expect(slip).toMatchObject({ tableName: "For fun", chipValue: 0 });
    expect(slip.lines).toEqual([]);
    expect(slip.players.map((p) => [p.user.name, p.net, p.settled])).toEqual([
      ["Ali", 0, 0],
      ["Sara", 0, 0],
    ]);
    for (const name of ["Ali", "Sara"]) {
      expect((await call(name).ok(API.getAccounts)).accounts).toEqual([]);
    }
    // The table is marked, so it is not looked at again.
    expect(
      await server.db.selectFrom("table_records").select("table_id").execute(),
    ).toEqual([{ table_id: tableId }]);
    expect(
      await server.db.selectFrom("account_lines").selectAll().execute(),
    ).toEqual([]);
  }, 60_000);
});
