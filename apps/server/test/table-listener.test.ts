import { API, CLOSE_CODES, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Table } from "../src/tables/table.ts";
import { testGames } from "./helpers/games.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const GRACE_MS = 600;
const base: CreateTableRequest = {
  // In these tests "spades" is a match for 3, with a bot.
  game: "spades",
  variant: null,
  name: "Listened to",
  visibility: "open",
  botsAllowed: true,
  voice: true,
  turnSeconds: null,
  stake: 0,
  options: {},
};

/** What a listener can read from a table when it is told of a change. */
const snapshot = (table: Table) => ({
  id: table.id,
  status: table.status,
  seats: table.seats.map((seat) =>
    seat.kind === "person"
      ? seat.user.name
      : seat.kind === "bot"
        ? seat.standsInFor
          ? `bot for ${seat.standsInFor.name}`
          : "bot"
        : null,
  ),
  watchers: table.publicInfo().watchers.map((watcher) => watcher.name),
});

describe("hearing the changes of a table", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: TableSocket[];
  let seen: ReturnType<typeof snapshot>[];

  beforeEach(async () => {
    server = await startTestServer({
      games: testGames(),
      env: {
        // The bots do not play in these tests: the game stands still.
        BOT_DELAY_MS: "600000",
        SEAT_GRACE_SECONDS: String(GRACE_MS / 1000),
      },
      listen: true,
    });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    sockets = [];
    seen = [];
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
  /** Wait until the newest thing the listener heard is this. */
  const hears = (expected: Partial<ReturnType<typeof snapshot>>) =>
    vi.waitFor(() => expect(seen.at(-1)).toMatchObject(expected), {
      timeout: 4000,
      interval: 10,
    });

  it("tells of every change of who sits and who watches, also with a listener that fails", async () => {
    // Two listeners that fail, each in its own way, before the good one.
    server.lobby.onTableChanged(() => {
      throw new Error("this listener is broken");
    });
    server.lobby.onTableChanged(async () => {
      await Promise.resolve();
      throw new Error("this listener fails a moment later");
    });
    const stop = server.lobby.onTableChanged((table) => {
      seen.push(snapshot(table));
    });

    // A new table, with its host.
    const tableId = (await ali.ok(API.createTable, base)).table.id;
    const here = { tableId };
    await hears({
      id: tableId,
      status: "waiting",
      seats: ["Ali", null, null],
      watchers: [],
    });
    await connect(tableId, ali);

    // A person who watches, and who stops watching.
    const watching = await connect(tableId, omid);
    await hears({ watchers: ["Omid"] });
    await watching.close();
    await hears({ watchers: [] });

    // Sara sits down and never opens the table: her seat is freed.
    await sara.ok(API.sitDown, {}, here);
    await hears({ seats: ["Ali", "Sara", null] });
    await hears({ seats: ["Ali", null, null] });

    // She comes again, with her page open. The game starts: a bot fills
    // the last seat.
    await sara.ok(API.sitDown, {}, here);
    const hers = await connect(tableId, sara);
    await ali.ok(API.startGame, undefined, here);
    await hears({ status: "playing", seats: ["Ali", "Sara", "bot"] });

    // She leaves in the game: a bot takes over. She takes the seat back.
    await sara.ok(API.leaveTable, undefined, here);
    await hears({ seats: ["Ali", "bot for Sara", "bot"], watchers: ["Sara"] });
    await sara.ok(API.sitDown, {}, here);
    await hears({ seats: ["Ali", "Sara", "bot"], watchers: [] });

    // Her page closes and stays closed: after the wait a bot plays for
    // her again.
    await hers.close();
    await hears({ seats: ["Ali", "bot for Sara", "bot"] });

    // The failing listeners broke nothing: every call above worked, and
    // the table answers as ever.
    const { table } = await ali.ok(API.getTable, undefined, here);
    expect(table.seats.map((seat) => seat.kind)).toEqual([
      "person",
      "bot",
      "bot",
    ]);

    // A listener that was taken off hears nothing more.
    stop();
    const heard = seen.length;
    await connect(tableId, omid);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seen).toHaveLength(heard);
  });

  it("tells of a table that closes: nobody is at it, and its guest is logged out", async () => {
    server.lobby.onTableChanged((table) => {
      seen.push(snapshot(table));
    });
    const tableId = (await ali.ok(API.createTable, base)).table.id;
    const here = { tableId };
    await connect(tableId, ali);
    // A guest comes in by a link and watches.
    await ali.ok(API.inviteToTable, { email: "mina@example.com" }, here);
    const guest = server.client();
    await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("mina@example.com")!),
      name: "Mina",
      locale: "en",
    });
    const guestSocket = await connect(tableId, guest);
    await hears({ seats: ["Ali", null, null], watchers: ["Mina"] });

    // The last person leaves. The table closes.
    await ali.ok(API.leaveTable, undefined, here);
    await hears({
      id: tableId,
      status: "closed",
      seats: [null, null, null],
      watchers: [],
    });
    // When the listener hears it, the table is gone from the lobby, the
    // socket of the guest is closed, and the guest is logged out.
    expect(server.lobby.get(tableId)).toBeUndefined();
    expect(await guestSocket.closed).toBe(CLOSE_CODES.tableClosed);
    expect((await guest.ok(API.getSession)).user).toBeNull();
    // Nothing is told about this table after that.
    const heard = seen.length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seen).toHaveLength(heard);
  });
});
