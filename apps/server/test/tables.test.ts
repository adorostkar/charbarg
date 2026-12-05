import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultGames, GameRegistry } from "../src/tables/registry.ts";
import { type Client, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const hokmTable: CreateTableRequest = {
  game: "hokm",
  variant: null,
  name: "Friday night",
  visibility: "open",
  botsAllowed: true,
  voice: true,
  turnSeconds: 20,
  stake: 2000,
  options: {},
};

describe("tables in the lobby", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  beforeEach(async () => {
    server = await startTestServer();
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
  });
  afterEach(() => server.close());

  const open = async (who: Client, changes: Partial<CreateTableRequest> = {}) =>
    (await who.ok(API.createTable, { ...hokmTable, ...changes })).table;
  const seatKinds = (table: { seats: { kind: string }[] }) =>
    table.seats.map((seat) => seat.kind);

  it("tells that the site has no voice, and gives no new table voice then", async () => {
    // This server has no voice settings.
    expect((await sara.ok(API.getSite)).voice).toBe(false);
    // The form asks for voice. The table does not claim it.
    const table = await open(ali, { voice: true });
    expect(table.voice).toBe(false);
    expect((await sara.ok(API.listTables)).tables[0]!.voice).toBe(false);
    const [row] = await server.db
      .selectFrom("tables")
      .select("voice")
      .execute();
    expect(row!.voice).toBe(0);
  });

  it("tells how long the seat of a person who is away is kept", async () => {
    // The default of the setting SEAT_GRACE_SECONDS.
    expect((await sara.ok(API.getSite)).seatGraceSeconds).toBe(120);
  });

  it("tells which games the server hosts", async () => {
    expect((await sara.ok(API.getSite)).games).toEqual([
      "hokm",
      "shelem",
      "spades",
      "charbarg",
      "twenty-one",
      "poker",
    ]);
  });

  it("opens a table with the host in seat 0", async () => {
    const table = await open(ali);
    expect(table).toMatchObject({
      game: "hokm",
      variant: null,
      name: "Friday night",
      visibility: "open",
      botsAllowed: true,
      // The form asked for voice. This site has none.
      voice: false,
      turnSeconds: 20,
      stake: 2000,
      options: {},
      status: "waiting",
      host: { name: "Ali" },
      watchers: [],
      you: { seat: 0, isHost: true, canSit: false },
    });
    expect(seatKinds(table)).toEqual(["person", "empty", "empty", "empty"]);
    expect(table.seats[0]).toMatchObject({
      kind: "person",
      user: { name: "Ali" },
      guest: false,
    });

    // Another member sees it in the lobby, and may sit down.
    const seen = (await sara.ok(API.listTables)).tables;
    expect(seen.map((t) => t.id)).toEqual([table.id]);
    expect(seen[0]!.you).toMatchObject({
      seat: null,
      isHost: false,
      canSit: true,
    });
  });

  it("refuses a game the server does not host", async () => {
    // A server that hosts Hokm and nothing else.
    const small = await startTestServer({
      games: new GameRegistry().register(defaultGames().get("hokm")!),
    });
    const admin = await small.admin();
    expect((await admin.ok(API.getSite)).games).toEqual(["hokm"]);
    expect(
      await admin.fail(API.createTable, { ...hokmTable, game: "shelem" }),
    ).toEqual({ status: 409, code: "game_unavailable" });
    await admin.ok(API.createTable, hokmTable);
    await small.close();
  });

  it("refuses a form that breaks the rules", async () => {
    expect(
      (
        await ali.fail(API.createTable, {
          ...hokmTable,
          game: "twenty-one",
          botsAllowed: false,
          stake: 100,
        })
      ).code,
    ).toBe("bad_request");
    expect(
      (await ali.fail(API.createTable, { ...hokmTable, name: " " })).code,
    ).toBe("bad_request");
    expect((await ali.ok(API.listTables)).tables).toEqual([]);
  });

  it("needs a login for every table call", async () => {
    const table = await open(ali);
    const stranger = server.client();
    const id = { tableId: table.id };
    for (const refused of [
      await stranger.fail(API.listTables),
      await stranger.fail(API.createTable, hokmTable),
      await stranger.fail(API.getTable, undefined, id),
      await stranger.fail(API.sitDown, {}, id),
      await stranger.fail(API.leaveTable, undefined, id),
    ]) {
      expect(refused).toEqual({ status: 401, code: "unauthorized" });
    }
  });

  it("gives the first free seat, or the seat that was asked for", async () => {
    const { id } = await open(ali);
    const first = await sara.ok(API.sitDown, {}, { tableId: id });
    expect(first.table.you.seat).toBe(1);
    const chosen = await omid.ok(API.sitDown, { seat: 3 }, { tableId: id });
    expect(chosen.table.you.seat).toBe(3);
    expect(seatKinds(chosen.table)).toEqual([
      "person",
      "person",
      "empty",
      "person",
    ]);
    // Asking again for my own seat changes nothing.
    const again = await omid.ok(API.sitDown, { seat: 3 }, { tableId: id });
    expect(again.table.you.seat).toBe(3);
  });

  it("refuses a seat that is taken, a seat that does not exist and a full table", async () => {
    const { id } = await open(ali);
    expect(await sara.fail(API.sitDown, { seat: 0 }, { tableId: id })).toEqual({
      status: 409,
      code: "seat_taken",
    });
    expect(
      (await sara.fail(API.sitDown, { seat: 4 }, { tableId: id })).code,
    ).toBe("bad_request");
    await sara.ok(API.sitDown, {}, { tableId: id });
    await omid.ok(API.sitDown, {}, { tableId: id });
    await (
      await server.member("Mina")
    ).browser.ok(API.sitDown, {}, { tableId: id });
    const late = (await server.member("Reza")).browser;
    expect(await late.fail(API.sitDown, {}, { tableId: id })).toEqual({
      status: 409,
      code: "table_full",
    });
    expect(
      (await late.ok(API.getTable, undefined, { tableId: id })).table.you
        .canSit,
    ).toBe(false);
  });

  it("lets a person sit at one table at a time", async () => {
    const first = await open(ali);
    const second = await open(sara);
    // Ali sits at his own table: he cannot sit at Sara's or open another.
    expect(await ali.fail(API.sitDown, {}, { tableId: second.id })).toEqual({
      status: 409,
      code: "already_seated",
    });
    expect((await ali.fail(API.createTable, hokmTable)).code).toBe(
      "already_seated",
    );
    expect(
      (await ali.ok(API.getTable, undefined, { tableId: second.id })).table.you
        .canSit,
    ).toBe(false);

    // After he leaves, he can.
    await omid.ok(API.sitDown, {}, { tableId: first.id });
    await ali.ok(API.leaveTable, undefined, { tableId: first.id });
    const moved = await ali.ok(API.sitDown, {}, { tableId: second.id });
    expect(moved.table.you.seat).toBe(1);
  });

  it("gives one seat when a person asks for two tables at the same moment", async () => {
    const first = await open(ali);
    const second = await open(sara);
    const omidRow = await server.db
      .selectFrom("users")
      .selectAll()
      .where("name", "=", "Omid")
      .executeTakeFirstOrThrow();
    // Ask the two tables directly, in the same tick. Through HTTP the two
    // requests may not overlap, and then the test would show nothing.
    const outcomes = await Promise.allSettled(
      [first, second].map((table) =>
        server.lobby.find(omidRow, table.id).sit(omidRow, undefined),
      ),
    );
    expect(outcomes.map((o) => o.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const refused = outcomes.find(
      (o) => o.status === "rejected",
    ) as PromiseRejectedResult;
    // Refused by the rule, with its own code. Not by an error of the database.
    expect(refused.reason).toMatchObject({
      name: "ApiFailure",
      code: "already_seated",
    });

    const seated = (await omid.ok(API.listTables)).tables.filter(
      (t) => t.you.seat !== null,
    );
    expect(seated).toHaveLength(1);
    const rows = await server.db
      .selectFrom("table_seats")
      .select("user_id")
      .where("user_id", "=", omidRow.id)
      .execute();
    expect(rows).toHaveLength(1);
  });

  it("refuses a second seat for one person in the database itself", async () => {
    const first = await open(ali);
    const second = await open(sara);
    const aliSeat = await server.db
      .selectFrom("table_seats")
      .selectAll()
      .where("table_id", "=", first.id)
      .executeTakeFirstOrThrow();
    // Even code that forgot the rule cannot store two seats for one person,
    // or two people in one seat.
    await expect(
      server.db
        .insertInto("table_seats")
        .values({ ...aliSeat, table_id: second.id, seat: 3 })
        .execute(),
    ).rejects.toThrow();
    await expect(
      server.db
        .insertInto("table_seats")
        .values({ ...aliSeat, user_id: null, kind: "bot" })
        .execute(),
    ).rejects.toThrow();
  });

  it("gives a seat to one of two people who ask for it at the same moment", async () => {
    const { id } = await open(ali);
    const people = await server.db
      .selectFrom("users")
      .selectAll()
      .where("name", "in", ["Sara", "Omid"])
      .execute();
    // Asked directly, in the same tick: see the test above.
    const outcomes = await Promise.allSettled(
      people.map((person) => server.lobby.find(person, id).sit(person, 2)),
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
      code: "seat_taken",
    });
    const table = (await ali.ok(API.getTable, undefined, { tableId: id }))
      .table;
    expect(seatKinds(table)).toEqual(["person", "empty", "person", "empty"]);
  });

  it("frees a seat when a person leaves, and closes the table when nobody is left", async () => {
    const { id } = await open(ali);
    await sara.ok(API.sitDown, {}, { tableId: id });
    expect(await omid.fail(API.leaveTable, undefined, { tableId: id })).toEqual(
      {
        status: 409,
        code: "not_seated",
      },
    );

    await ali.ok(API.leaveTable, undefined, { tableId: id });
    const afterHostLeft = (
      await omid.ok(API.getTable, undefined, { tableId: id })
    ).table;
    expect(seatKinds(afterHostLeft)).toEqual([
      "empty",
      "person",
      "empty",
      "empty",
    ]);
    expect(afterHostLeft.status).toBe("waiting");

    await sara.ok(API.leaveTable, undefined, { tableId: id });
    expect((await omid.ok(API.listTables)).tables).toEqual([]);
    expect(await omid.fail(API.getTable, undefined, { tableId: id })).toEqual({
      status: 404,
      code: "not_found",
    });
    expect((await omid.fail(API.sitDown, {}, { tableId: id })).code).toBe(
      "not_found",
    );
    const [row] = await server.db.selectFrom("tables").selectAll().execute();
    expect(row).toMatchObject({ status: "closed" });
    expect(row!.closed_at).not.toBeNull();
  });

  it("hides a private table from members who do not sit at it", async () => {
    const hidden = await open(ali, { visibility: "private", name: "Secret" });
    expect((await ali.ok(API.listTables)).tables.map((t) => t.name)).toEqual([
      "Secret",
    ]);

    expect((await sara.ok(API.listTables)).tables).toEqual([]);
    const id = { tableId: hidden.id };
    for (const refused of [
      await sara.fail(API.getTable, undefined, id),
      await sara.fail(API.sitDown, {}, id),
      await sara.fail(API.sitDown, { seat: 1 }, id),
      await sara.fail(API.leaveTable, undefined, id),
    ]) {
      // The same answer as for a table that does not exist.
      expect(refused).toEqual({ status: 404, code: "not_found" });
    }
    expect(
      await sara.fail(API.getTable, undefined, { tableId: "no-such-table" }),
    ).toEqual({ status: 404, code: "not_found" });
    const mine = (await ali.ok(API.getTable, undefined, id)).table;
    expect(seatKinds(mine)).toEqual(["person", "empty", "empty", "empty"]);
  });

  it("keeps the tables and the seats over a restart", async () => {
    const { id } = await open(ali);
    await sara.ok(API.sitDown, { seat: 2 }, { tableId: id });
    await server.stop();

    const again = await startTestServer({ database: server.database });
    server = again;
    const aliAgain = again.client();
    aliAgain.cookie = ali.cookie;
    const [table] = (await aliAgain.ok(API.listTables)).tables;
    expect(table).toMatchObject({
      id,
      name: "Friday night",
      status: "waiting",
      host: { name: "Ali" },
      you: { seat: 0, isHost: true },
    });
    expect(table!.seats[2]).toMatchObject({
      kind: "person",
      user: { name: "Sara" },
    });
    // The rule "one table at a time" still knows who sits where.
    expect((await aliAgain.fail(API.createTable, hokmTable)).code).toBe(
      "already_seated",
    );
  });
});
