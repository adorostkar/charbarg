import {
  API,
  type CreateTableRequest,
  GAME_IDS,
  seatRange,
  type TableInfo,
  tableSides,
} from "@charbarg/protocol";
import { randomInt } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sideOf } from "../src/records/ended-game.ts";
import { defaultGames } from "../src/tables/registry.ts";
import { randomOrder } from "../src/util/shuffle.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { LobbySocket, TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type TableMessage = Extract<TableSocket["messages"][number], { type: "table" }>;

const hokmTable = (
  changes: Partial<CreateTableRequest> = {},
): CreateTableRequest => ({
  game: "hokm",
  variant: null,
  name: "Hokm night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 2000,
  options: {},
  ...changes,
});
/** No waits for people: a whole match takes a moment. */
const QUICK = {
  afterTrickMs: 0,
  afterHandMs: 0,
  hakemSearch: { startMs: 0, cardMs: 0, doneMs: 0 },
  trumpScene: { shownMs: 0, moveMs: 0 },
  deal: { roundMs: 0, endMs: 0 },
};
const env = { BOT_DELAY_MS: "0", SEAT_GRACE_SECONDS: "600" };

/** Who is on each seat: the name of a person, or what else is there. */
const names = (table: Pick<TableInfo, "seats">) =>
  table.seats.map((seat) => (seat.kind === "person" ? seat.user.name : null));

/** Who plays with whom at a table with these seats, each side sorted. */
const sides = (table: Pick<TableInfo, "game" | "seats">) =>
  tableSides(table.game, table.seats.length)!.map((side) =>
    side.map((seat) => names(table)[seat]!).sort(),
  );

/**
 * Before a match the host can arrange the seats: make two seats change
 * places, move a person to a free seat, and mix all seats at random.
 */
describe("the host arranges the seats", () => {
  let server: TestServer;
  let sockets: (TableSocket | LobbySocket)[];
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let mina: Client;

  const start = async (
    database?: TestServer["database"],
    more: Record<string, string> = {},
  ) => {
    server = await startTestServer({
      games: defaultGames(QUICK),
      env: { ...env, ...more },
      listen: true,
      ...(database ? { database } : {}),
    });
    sockets = [];
  };
  const people = async () => {
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    mina = (await server.member("Mina")).browser;
  };
  beforeEach(async () => {
    await start();
    await people();
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const connect = async (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    await socket.waitFor((m) => m.type === "table");
    return socket;
  };
  const isTable = (m: TableSocket["messages"][number]): m is TableMessage =>
    m.type === "table";
  const seen = async (browser: Client, tableId: string) =>
    (await browser.ok(API.getTable, undefined, { tableId })).table;
  /** A table of the host with these people on seats 1, 2 and 3. */
  const open = async (
    others: Client[] = [sara, omid, mina],
    changes?: Partial<CreateTableRequest>,
  ) => {
    const tableId = (await ali.ok(API.createTable, hokmTable(changes))).table
      .id;
    for (const [index, browser] of others.entries()) {
      await browser.ok(API.sitDown, { seat: index + 1 }, { tableId });
    }
    return tableId;
  };
  const swap = async (tableId: string, a: number, b: number) =>
    (await ali.ok(API.swapSeats, { a, b }, { tableId })).table;
  const mix = async (tableId: string) =>
    (await ali.ok(API.shuffleSeats, undefined, { tableId })).table;

  it("makes two people change places, and everyone at the table and in the lobby sees it at once", async () => {
    const tableId = await open();
    const reza = (await server.member("Reza")).browser;
    const [aliSocket, saraSocket, omidSocket, watcher] = await Promise.all(
      [ali, sara, omid, reza].map((browser) => connect(tableId, browser)),
    );
    const lobby = new LobbySocket(server.address!, reza);
    sockets.push(lobby);
    await lobby.waitFor((m) => m.tables.length === 1);

    // The people who sit across from each other play together.
    const before = await seen(ali, tableId);
    expect(tableSides("hokm", 4)).toEqual([
      [0, 2],
      [1, 3],
    ]);
    expect(names(before)).toEqual(["Ali", "Sara", "Omid", "Mina"]);
    expect(sides(before)).toEqual([
      ["Ali", "Omid"],
      ["Mina", "Sara"],
    ]);
    expect(before.you).toMatchObject({ isHost: true, canArrange: true });

    // The host puts Sara across from himself.
    const after = await swap(tableId, 1, 2);
    expect(names(after)).toEqual(["Ali", "Omid", "Sara", "Mina"]);
    expect(sides(after)).toEqual([
      ["Ali", "Sara"],
      ["Mina", "Omid"],
    ]);
    // A seat goes with all that is on it.
    expect(after.seats[2]).toEqual(before.seats[1]);
    expect(after.seats[1]).toEqual(before.seats[2]);

    // Everyone gets the new seats, each with their own seat.
    const moved = (m: TableSocket["messages"][number]): m is TableMessage =>
      isTable(m) && names(m.table)[1] === "Omid";
    for (const [socket, seat] of [
      [aliSocket!, 0],
      [saraSocket!, 2],
      [omidSocket!, 1],
      [watcher!, null],
    ] as const) {
      const { table } = await socket.waitFor(moved);
      expect(names(table)).toEqual(["Ali", "Omid", "Sara", "Mina"]);
      expect(table.you.seat).toBe(seat);
      // Only the host may arrange.
      expect(table.you.canArrange).toBe(socket === aliSocket);
    }
    const listed = await lobby.waitFor(
      (m) => m.tables[0] !== undefined && names(m.tables[0])[1] === "Omid",
    );
    expect(names(listed.tables[0]!)).toEqual(["Ali", "Omid", "Sara", "Mina"]);

    // The seats are saved: they are the same after a restart.
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.stop();
    await start(server.database);
    const again = server.client();
    again.cookie = ali.cookie;
    expect(names(await seen(again, tableId))).toEqual([
      "Ali",
      "Omid",
      "Sara",
      "Mina",
    ]);
  });

  it("moves a person to a free seat, the host too, also a person who is away", async () => {
    const tableId = await open([sara]);
    const before = await seen(ali, tableId);
    expect(names(before)).toEqual(["Ali", "Sara", null, null]);
    // Sara has no page open: her seat is kept for her for a while.
    const kept = before.seats[1]!;
    expect(kept).toMatchObject({ connected: false });
    expect(kept.kind === "person" && kept.keptUntil).toEqual(
      expect.any(Number),
    );

    // Sara goes across from the host. She is moved with her clock.
    const across = await swap(tableId, 1, 2);
    expect(names(across)).toEqual(["Ali", null, "Sara", null]);
    expect(across.seats[2]).toEqual(kept);
    expect(across.seats[1]).toEqual({ kind: "empty" });
    expect((await seen(sara, tableId)).you.seat).toBe(2);
    // The free seat can be named first as well. The host moves himself.
    const moved = await swap(tableId, 3, 0);
    expect(names(moved)).toEqual([null, null, "Sara", "Ali"]);
    expect(moved.you).toMatchObject({ seat: 3, isHost: true });

    // The next person gets the first free seat, as before.
    expect((await omid.ok(API.sitDown, {}, { tableId })).table.you.seat).toBe(
      0,
    );
    // A person who sits picks a free seat for themselves only by
    // getting up first: asking for another seat is refused.
    expect((await omid.fail(API.sitDown, { seat: 1 }, { tableId })).code).toBe(
      "already_seated",
    );
  });

  it("refuses everyone but the host, a table of hands, a match in play, and seats that make no sense", async () => {
    const tableId = await open([sara]);
    // A guest who sits at the table.
    await ali.ok(API.inviteToTable, { email: "reza@example.com" }, { tableId });
    const guest = server.client();
    await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("reza@example.com")),
      name: "Reza",
      locale: "en",
    });
    await guest.ok(API.sitDown, {}, { tableId });
    const before = names(await seen(ali, tableId));
    expect(before).toEqual(["Ali", "Sara", "Reza", null]);

    const forbidden = { status: 403, code: "forbidden" };
    for (const browser of [sara, guest]) {
      expect(
        await browser.fail(API.swapSeats, { a: 0, b: 1 }, { tableId }),
      ).toEqual(forbidden);
      expect(
        await browser.fail(API.shuffleSeats, undefined, { tableId }),
      ).toEqual(forbidden);
      expect((await seen(browser, tableId)).you.canArrange).toBe(false);
    }
    // A member who does not sit at the table, a member who may not
    // see a table, and nobody at all.
    expect(await omid.fail(API.swapSeats, { a: 0, b: 1 }, { tableId })).toEqual(
      forbidden,
    );
    const hidden = (
      await mina.ok(API.createTable, hokmTable({ visibility: "private" }))
    ).table.id;
    expect(
      await omid.fail(API.swapSeats, { a: 0, b: 1 }, { tableId: hidden }),
    ).toEqual({ status: 404, code: "not_found" });
    expect(
      (await server.client().fail(API.shuffleSeats, undefined, { tableId }))
        .code,
    ).toBe("unauthorized");

    // Seats that make no sense, from the host.
    const bad = { status: 400, code: "bad_request" };
    for (const body of [
      { a: 0, b: 4 },
      { a: 7, b: 1 },
      { a: 1, b: 1 },
      { a: 3, b: 3 },
      { a: -1, b: 1 },
      { a: 0.5, b: 1 },
      { a: 0 },
      {},
    ]) {
      expect(await ali.fail(API.swapSeats, body, { tableId })).toEqual(bad);
    }
    // Two free seats: there is nothing to move.
    await guest.ok(API.leaveTable, undefined, { tableId });
    expect(await ali.fail(API.swapSeats, { a: 2, b: 3 }, { tableId })).toEqual(
      bad,
    );
    expect(names(await seen(ali, tableId))).toEqual([
      "Ali",
      "Sara",
      null,
      null,
    ]);

    // A table of hands: people come and go there as they like.
    const poker = (
      await omid.ok(
        API.createTable,
        hokmTable({
          game: "poker",
          variant: "holdem",
          stake: 0,
          options: { smallBlind: 1, bigBlind: 2 },
        }),
      )
    ).table;
    expect(poker.you).toMatchObject({ isHost: true, canArrange: false });
    expect(
      await omid.fail(API.swapSeats, { a: 0, b: 1 }, { tableId: poker.id }),
    ).toEqual(bad);
    expect(
      await omid.fail(API.shuffleSeats, undefined, { tableId: poker.id }),
    ).toEqual(bad);

    // A match in play: the seats are the sides, and they are fixed.
    await ali.ok(API.startGame, undefined, { tableId });
    const playing = await seen(ali, tableId);
    expect(playing.status).toBe("playing");
    expect(playing.you.canArrange).toBe(false);
    const inPlay = { status: 409, code: "game_in_progress" };
    expect(await ali.fail(API.swapSeats, { a: 0, b: 1 }, { tableId })).toEqual(
      inPlay,
    );
    expect(await ali.fail(API.shuffleSeats, undefined, { tableId })).toEqual(
      inPlay,
    );
    expect(names(await seen(ali, tableId)).slice(0, 2)).toEqual([
      "Ali",
      "Sara",
    ]);
  });

  it("lets a host who got up arrange the seats, and nobody in his place", async () => {
    const tableId = await open([sara, omid]);
    // The host gets up. He is still the host of the table.
    await ali.ok(API.leaveTable, undefined, { tableId });
    const table = await seen(ali, tableId);
    expect(names(table)).toEqual([null, "Sara", "Omid", null]);
    expect(table.you).toMatchObject({
      seat: null,
      isHost: true,
      canArrange: true,
    });
    expect(names(await swap(tableId, 1, 3))).toEqual([
      null,
      null,
      "Omid",
      "Sara",
    ]);
    expect(
      names(await mix(tableId))
        .filter(Boolean)
        .sort(),
    ).toEqual(["Omid", "Sara"]);
    // With the host away, a person at the table may start the match.
    // The seats are still only for the host.
    const hers = (await seen(sara, tableId)).you;
    expect(hers).toMatchObject({ canStart: true, canArrange: false });
    expect(
      (await sara.fail(API.swapSeats, { a: 0, b: 1 }, { tableId })).code,
    ).toBe("forbidden");
  });

  it("mixes all seats at random: everyone keeps a seat, the order always changes, and every seat comes up", async () => {
    // Two people and two free seats.
    const tableId = await open([sara]);
    const socket = await connect(tableId, sara);
    let before = names(await seen(ali, tableId));
    /** How often Ali came to each seat, and how often Sara sat across. */
    const seatsOfAli = [0, 0, 0, 0];
    let across = 0;
    const ROUNDS = 240;
    for (let round = 0; round < ROUNDS; round += 1) {
      const table = await mix(tableId);
      const now = names(table);
      // The same people, each once, and never the order of before.
      expect([...now].sort()).toEqual([...before].sort());
      expect(now).not.toEqual(before);
      const mine = now.indexOf("Ali");
      expect(table.you.seat).toBe(mine);
      seatsOfAli[mine]! += 1;
      if (Math.abs(mine - now.indexOf("Sara")) === 2) across += 1;
      before = now;
    }
    // Every seat comes up about as often as the next: 60 times each.
    for (const count of seatsOfAli) {
      expect(count).toBeGreaterThan(30);
      expect(count).toBeLessThan(95);
    }
    // Of the 12 ways two people can sit at four seats, 4 are across.
    expect(across).toBeGreaterThan(ROUNDS / 3 - 40);
    expect(across).toBeLessThan(ROUNDS / 3 + 40);
    // The person at the table saw the last mix.
    const last = await socket.waitFor(
      (m): m is TableMessage =>
        isTable(m) && names(m.table).join() === before.join(),
    );
    expect(last.table.you.seat).toBe(before.indexOf("Sara"));
    await socket.close();

    // A full table: four people, and the order changes every time.
    await omid.ok(API.sitDown, {}, { tableId });
    await mina.ok(API.sitDown, {}, { tableId });
    const partners = new Set<string>();
    for (let round = 0; round < 60; round += 1) {
      const table = await mix(tableId);
      const now = names(table);
      expect([...now].sort()).toEqual(["Ali", "Mina", "Omid", "Sara"]);
      expect(now).not.toEqual(before);
      partners.add(
        sides(table)
          .find((side) => side.includes("Ali"))!
          .join(),
      );
      before = now;
    }
    // Ali played with each of the three others.
    expect([...partners].sort()).toEqual(["Ali,Mina", "Ali,Omid", "Ali,Sara"]);
    // The seats in the database are the seats of the table.
    const rows = await server.db
      .selectFrom("table_seats")
      .innerJoin("users", "users.id", "table_seats.user_id")
      .select(["table_seats.seat", "users.name"])
      .where("table_seats.table_id", "=", tableId)
      .orderBy("table_seats.seat")
      .execute();
    expect(rows.map((row) => row.name)).toEqual(before);
  }, 120_000);

  it("names the sides as the records count them", () => {
    // The page shows who plays with whom from `tableSides`. The money
    // and the history go by `sideOf`. Both must say the same.
    for (const game of GAME_IDS) {
      const { min, max } = seatRange(game, null);
      for (let seats = min; seats <= max; seats += 1) {
        const pairs = tableSides(game, seats);
        const match = defaultGames().get(game)!.mode === "match";
        if (pairs === null) {
          // Every seat for itself: 21, poker, Charbarg with 2 or 3.
          expect(match && seats === 4, `${game} ${seats}`).toBe(false);
          continue;
        }
        expect(match, game).toBe(true);
        expect(pairs.flat().sort()).toEqual([0, 1, 2, 3]);
        for (const [side, members] of pairs.entries()) {
          for (const seat of members) {
            expect(sideOf(game, seats, seat), `${game} seat ${seat}`).toBe(
              side,
            );
          }
        }
      }
    }
    expect(tableSides("charbarg", 3)).toBeNull();
    expect(tableSides("charbarg", 4)).toEqual(tableSides("hokm", 4));
  });

  it("draws every order of four seats as often as the next", () => {
    // The mix of the table, with the random source of the system.
    const ROUNDS = 24_000;
    const counts = new Map<string, number>();
    for (let round = 0; round < ROUNDS; round += 1) {
      const order = randomOrder(4, (limit) => randomInt(limit)).join("");
      counts.set(order, (counts.get(order) ?? 0) + 1);
    }
    // All 24 orders, each about 1000 times. A fair mix is outside
    // these bounds less than once in 100,000 runs.
    expect(counts.size).toBe(24);
    for (const [order, count] of counts) {
      expect(count, order).toBeGreaterThan(840);
      expect(count, order).toBeLessThan(1160);
    }
  });

  it("repeats the mixes on a test server with TEST_DEAL_SEED", async () => {
    const story = {
      TEST_DEAL_SEED: "a story",
      PUBLIC_URL: "http://localhost:3000",
    };
    const mixes = async () => {
      await server.close();
      await start(undefined, story);
      await people();
      const tableId = await open();
      const orders: (string | null)[][] = [];
      for (let round = 0; round < 6; round += 1) {
        orders.push(names(await mix(tableId)));
      }
      return orders;
    };
    const first = await mixes();
    expect(await mixes()).toEqual(first);
    // Still a mix: the order changes each time.
    expect(new Set(first.map((order) => order.join())).size).toBeGreaterThan(1);
  });

  it("plays the match with the sides as the seats are at its start: the result, the money and the history", async () => {
    const tableId = await open();
    // Ali plays with Sara, against Omid and Mina.
    const arranged = await swap(tableId, 1, 2);
    expect(sides(arranged)).toEqual([
      ["Ali", "Sara"],
      ["Mina", "Omid"],
    ]);
    const browsers = { Ali: ali, Sara: sara, Omid: omid, Mina: mina };
    const playing = await Promise.all(
      Object.values(browsers).map((browser) => connect(tableId, browser)),
    );
    await ali.ok(API.startGame, undefined, { tableId });

    /** Play for a person until the match is over. */
    const playFor = async (socket: TableSocket) => {
      let answered = -1;
      let sent = 0;
      for (;;) {
        const next = await socket.waitFor(
          (m) =>
            m.type === "gameOver" ||
            (m.type === "game" &&
              m.seq > answered &&
              (m.view as { legalActions: unknown[] }).legalActions.length > 0),
          60_000,
        );
        if (next.type !== "game") return next;
        const newest = socket.last("game")!;
        answered = newest.seq;
        const [action] = (newest.view as { legalActions: unknown[] })
          .legalActions;
        if (action === undefined) continue;
        socket.send({
          type: "action",
          id: `seq-${newest.seq}`,
          gameId: newest.gameId,
          seq: newest.seq,
          action,
        });
        sent += 1;
        // A socket may send 40 messages in ten seconds. This loop is
        // faster than a person, so it moves the clock of the server on.
        if (sent % 30 === 0) server.advance(11_000);
      }
    };
    const first = await playing[0]!.waitFor((m) => m.type === "game");
    if (first.type !== "game") throw new Error("No game");
    // The game has the people in the order of the seats at the start.
    expect(first.seatMap).toEqual([0, 1, 2, 3]);
    expect(first.players.map((player) => player!.user!.name)).toEqual([
      "Ali",
      "Omid",
      "Sara",
      "Mina",
    ]);
    // While the match is in play nobody moves.
    expect(
      (await ali.fail(API.shuffleSeats, undefined, { tableId })).code,
    ).toBe("game_in_progress");
    const [over] = await Promise.all(playing.map(playFor));
    if (over?.type !== "gameOver") throw new Error("The match is not over");
    expect(over.reason).toBe("finished");
    const { winner } = over.result as { winner: number };
    const winners = sides(arranged)[winner]!;
    expect([
      ["Ali", "Sara"],
      ["Mina", "Omid"],
    ]).toContainEqual(winners);

    // The money and the history go by the same sides.
    for (const [name, browser] of Object.entries(browsers)) {
      const won = winners.includes(name);
      const [game] = (await browser.ok(API.getHistory)).games;
      if (game?.kind !== "match") throw new Error("No match in the history");
      expect(game.outcome).toBe(won ? "won" : "lost");
      expect(game.net).toBe(won ? 2000 : -2000);
      const sideOf = (who: string) =>
        game.players.find((player) => player.user?.name === who)!.side;
      expect(sideOf("Ali")).toBe(sideOf("Sara"));
      expect(sideOf("Omid")).toBe(sideOf("Mina"));
      expect(sideOf("Ali")).not.toBe(sideOf("Omid"));
      expect((await browser.ok(API.getAccounts)).net).toBe(won ? 2000 : -2000);
    }

    // The match is over: the host can arrange the seats for the next.
    const after = await seen(ali, tableId);
    expect(after.status).toBe("waiting");
    expect(names(after)).toEqual(["Ali", "Omid", "Sara", "Mina"]);
    expect(after.you.canArrange).toBe(true);
    expect(sides(await swap(tableId, 2, 3))).toEqual([
      ["Ali", "Mina"],
      ["Omid", "Sara"],
    ]);
  }, 120_000);
});
