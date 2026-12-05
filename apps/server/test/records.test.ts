import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseKind } from "../src/db/database.ts";
import type { UserRow } from "../src/db/schema.ts";
import { recordGame, Records } from "../src/records/record.ts";
import { holdReadsTogether } from "./helpers/gate.ts";
import {
  addEndedGame,
  addTable,
  addUser,
  botFor,
  teamWon,
} from "./helpers/records.ts";
import { startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

describe("the record of ended games", () => {
  let server: TestServer;
  let ali: UserRow;
  let babak: UserRow;
  let shirin: UserRow;
  let mina: UserRow;

  beforeEach(async () => {
    server = await startTestServer();
    ali = await addUser(server.db, "Ali");
    babak = await addUser(server.db, "Babak");
    shirin = await addUser(server.db, "Shirin");
    mina = await addUser(server.db, "Mina");
  });
  afterEach(() => server.close());

  const rows = async () => ({
    records: await server.db.selectFrom("game_records").selectAll().execute(),
    results: await server.db
      .selectFrom("game_results")
      .selectAll()
      .orderBy("game_id")
      .orderBy("seat")
      .execute(),
    lines: await server.db
      .selectFrom("account_lines")
      .selectAll()
      .orderBy("game_id")
      .orderBy("from_id")
      .execute(),
  });
  const hokmGame = async (winner: 0 | 1 = 0) =>
    addEndedGame(
      server.db,
      await addTable(server.db, ali),
      [ali, babak, shirin, botFor(mina)],
      { result: teamWon(winner), endedAt: 5000 },
    );

  it("writes the record, what the game was for each person, and who owes whom", async () => {
    const gameId = await hokmGame();
    expect(await recordGame(server.db, gameId, 7000)).toBe(true);

    const { records, results, lines } = await rows();
    expect(records).toEqual([
      { game_id: gameId, winner: 0, score: "[7,3]", recorded_at: 7000 },
    ]);
    const result = (user: UserRow, seat: number, won: boolean) => ({
      game_id: gameId,
      user_id: user.id,
      game: "hokm",
      seat,
      side: seat % 2,
      outcome: won ? "won" : "lost",
      net: won ? 2000 : -2000,
      ended_at: 5000,
    });
    expect(results).toEqual([
      result(ali, 0, true),
      result(babak, 1, false),
      result(shirin, 2, true),
      // A bot played for Mina at the end. The result is still hers.
      result(mina, 3, false),
    ]);
    const tableId = (
      await server.db
        .selectFrom("tables")
        .select("id")
        .executeTakeFirstOrThrow()
    ).id;
    // The order of the two lines does not matter: look at each one.
    expect(lines).toHaveLength(2);
    for (const [from, to] of [
      [babak, ali],
      [mina, shirin],
    ] as const) {
      const { id, ...line } = lines.find((l) => l.from_id === from.id)!;
      expect(id).toBeTruthy();
      expect(line).toEqual({
        kind: "game",
        from_id: from.id,
        to_id: to.id,
        amount: 2000,
        game_id: gameId,
        table_id: tableId,
        marked_by: null,
        // The line has the time the game ended, not the time it was
        // counted.
        at: 5000,
      });
    }
  });

  it("counts a game once, however often it is asked", async () => {
    const gameId = await hokmGame();
    expect(await recordGame(server.db, gameId, 7000)).toBe(true);
    const first = await rows();
    expect(await recordGame(server.db, gameId, 8000)).toBe(false);
    const records = new Records(server.ctx);
    await records.catchUp();
    await records.catchUp();
    expect(await rows()).toEqual(first);
  });

  it("counts a game once when its end is handled twice at the same moment", async () => {
    const gameId = await hokmGame();
    // On PostgreSQL, make the two calls overlap for sure: each one is
    // held after its check ("this game was not counted yet") until both
    // have done that check. Without the rule in recordGame both then
    // write: the lines are there twice, or one call fails. SQLite runs
    // one transaction at a time: the calls cannot overlap there, so on
    // SQLite this test cannot fail and only shows the result.
    const db =
      databaseKind(server.database.url) === "postgres"
        ? server.db.withPlugin(holdReadsTogether("game_records", 2))
        : server.db;
    const outcomes = await Promise.all([
      recordGame(db, gameId, 7000),
      recordGame(db, gameId, 7001),
    ]);
    expect(outcomes.sort()).toEqual([false, true]);
    const { records, results, lines } = await rows();
    expect(records).toHaveLength(1);
    expect(results).toHaveLength(4);
    expect(lines).toHaveLength(2);
  });

  it("counts every game that ended and was not counted, also after a restart", async () => {
    const table = await addTable(server.db, ali);
    const four = [ali, babak, shirin, mina];
    const first = await addEndedGame(server.db, table, four, {
      result: teamWon(0),
    });
    await new Records(server.ctx).catchUp();
    // Two more games end. The server stops before anyone looks.
    const second = await addEndedGame(server.db, table, four, {
      result: teamWon(1),
    });
    const third = await addEndedGame(server.db, table, four, {
      reason: "table_closed",
    });
    await server.stop();
    server = await startTestServer({ database: server.database });

    await new Records(server.ctx).catchUp();
    const { records, results, lines } = await rows();
    expect(records.map((r) => r.game_id).sort()).toEqual(
      [first, second, third].sort(),
    );
    // The game that was not played to its end counts for nobody.
    expect(results.filter((r) => r.game_id === third)).toEqual([]);
    expect(lines.filter((l) => l.game_id === third)).toEqual([]);
    expect(results).toHaveLength(8);
    expect(lines).toHaveLength(4);
  });

  it("leaves a game in play alone", async () => {
    const gameId = await hokmGame();
    await server.db
      .updateTable("games")
      .set({ status: "active", end_reason: null, ended_at: null, result: null })
      .where("id", "=", gameId)
      .execute();
    expect(await recordGame(server.db, gameId, 7000)).toBe(false);
    await new Records(server.ctx).catchUp();
    expect((await rows()).records).toEqual([]);
  });

  it("skips a game it cannot read, counts the others, and says so in the log", async () => {
    const table = await addTable(server.db, ali);
    const four = [ali, babak, shirin, mina];
    const broken = await addEndedGame(server.db, table, four, {
      result: { lastSeat: 2, plays: 9 },
    });
    const good = await addEndedGame(server.db, table, four, {
      result: teamWon(1),
    });
    const errors: string[] = [];
    const records = new Records({
      ...server.ctx,
      log: { ...server.ctx.log, error: (message) => errors.push(message) },
    });
    await records.catchUp();
    await records.catchUp();

    expect((await rows()).records.map((r) => r.game_id)).toEqual([good]);
    // It is said once, not at every look.
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(broken);

    // The game is not lost. Once it can be read, it is counted.
    await server.db
      .updateTable("games")
      .set({ result: JSON.stringify(teamWon(0)) })
      .where("id", "=", broken)
      .execute();
    await new Records(server.ctx).catchUp();
    expect((await rows()).records).toHaveLength(2);
  });
});
