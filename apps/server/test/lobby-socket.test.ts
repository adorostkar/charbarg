import { API, CLOSE_CODES, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testGames } from "./helpers/games.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { LobbySocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const base: CreateTableRequest = {
  game: "spades",
  variant: null,
  name: "Open table",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};

describe("the socket of the lobby", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: LobbySocket[];

  beforeEach(async () => {
    server = await startTestServer({
      games: testGames(),
      env: { BOT_DELAY_MS: "0" },
      listen: true,
    });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const lobbyOf = (
    browser: Client | null,
    headers?: Record<string, string>,
  ) => {
    const socket = new LobbySocket(server.address!, browser, headers);
    sockets.push(socket);
    return socket;
  };
  const open = async (who: Client, changes: Partial<CreateTableRequest> = {}) =>
    (await who.ok(API.createTable, { ...base, ...changes })).table.id;
  /** Wait until the newest list of a socket has these table names. */
  const shows = (socket: LobbySocket, names: string[]) =>
    socket.waitFor(
      () =>
        JSON.stringify(socket.names()) === JSON.stringify([...names].sort()),
    );

  it("sends the tables at once, and again after every change", async () => {
    await open(ali);
    const lobby = lobbyOf(sara);
    const first = await lobby.waitFor((m) => m.type === "tables");
    expect(first.tables).toHaveLength(1);
    expect(first.tables[0]).toMatchObject({
      name: "Open table",
      status: "waiting",
      host: { name: "Ali" },
      you: { seat: null, canSit: true },
    });

    // A new table shows up.
    const second = await open(omid, { name: "Second" });
    await shows(lobby, ["Open table", "Second"]);

    // Sara sits down: her own list says so.
    await sara.ok(API.sitDown, {}, { tableId: second });
    const seated = await lobby.waitFor(
      (m) => m.tables.find((t) => t.name === "Second")?.you.seat === 1,
    );
    expect(seated.tables.find((t) => t.name === "Open table")!.you.canSit).toBe(
      false,
    );

    // A game starts: the lobby says "in play", with the bots.
    await omid.ok(API.startGame, undefined, { tableId: second });
    const playing = await lobby.waitFor(
      (m) => m.tables.find((t) => t.name === "Second")?.status === "playing",
    );
    expect(
      playing.tables.find((t) => t.name === "Second")!.seats.map((s) => s.kind),
    ).toEqual(["person", "person", "bot"]);

    // The last person leaves the first table: it is gone from the list.
    const firstId = first.tables[0]!.id;
    await ali.ok(API.leaveTable, undefined, { tableId: firstId });
    await shows(lobby, ["Second"]);
  });

  it("is only for people who are logged in, and not for other sites", async () => {
    const stranger = lobbyOf(null);
    expect(await stranger.closed).toBe(CLOSE_CODES.unauthorized);
    expect(stranger.raw).toEqual([]);
    const other = lobbyOf(ali, { origin: "https://evil.example" });
    expect(await other.closed).toBe(-1);
    expect(other.refusal).toContain("403");
  });

  it("shows a private table only to the people who may see it", async () => {
    const aliLobby = lobbyOf(ali);
    const saraLobby = lobbyOf(sara);
    const omidLobby = lobbyOf(omid);
    await Promise.all(
      [aliLobby, saraLobby, omidLobby].map((l) =>
        l.waitFor((m) => m.type === "tables"),
      ),
    );

    const secret = await open(ali, { visibility: "private", name: "Secret" });
    await shows(aliLobby, ["Secret"]);
    // An open table that everyone sees comes after it. Up to then, and
    // after, the private table never reached Sara or Omid.
    await open(sara, { name: "For all" });
    await shows(saraLobby, ["For all"]);
    await shows(omidLobby, ["For all"]);
    await shows(aliLobby, ["For all", "Secret"]);
    for (const lobby of [saraLobby, omidLobby]) {
      expect(lobby.raw.join("")).not.toContain("Secret");
      expect(lobby.raw.join("")).not.toContain(secret);
    }

    // Ali invites Sara: now it shows in her lobby. Still not in Omid's.
    await ali.ok(
      API.inviteToTable,
      { email: "sara@example.com" },
      { tableId: secret },
    );
    await shows(saraLobby, ["For all", "Secret"]);
    // One more change for everyone, to be sure Omid got a newer list.
    await omid.ok(
      API.sitDown,
      {},
      {
        tableId: (await omid.ok(API.listTables)).tables[0]!.id,
      },
    );
    await omidLobby.waitFor((m) => m.tables[0]?.you.seat === 1);
    expect(omidLobby.raw.join("")).not.toContain("Secret");
    expect(omidLobby.raw.join("")).not.toContain(secret);
  });

  it("shows a guest only the table of the invite", async () => {
    const mine = await open(ali, {
      visibility: "private",
      name: "Guest table",
    });
    await open(sara, { name: "For members" });
    await ali.ok(
      API.inviteToTable,
      { email: "mina@example.com" },
      { tableId: mine },
    );
    const mina = server.client();
    await mina.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("mina@example.com")),
      name: "Mina",
      locale: "en",
    });
    const lobby = lobbyOf(mina);
    await shows(lobby, ["Guest table"]);
    await open(omid, { name: "Another" });
    // A change the guest may see comes after it.
    await mina.ok(API.sitDown, {}, { tableId: mine });
    await lobby.waitFor((m) => m.tables[0]?.you.seat === 1);
    expect(lobby.names()).toEqual(["Guest table"]);
    expect(lobby.raw.join("")).not.toContain("For members");
    expect(lobby.raw.join("")).not.toContain("Another");
  });

  it("sends one list for many changes in a row", async () => {
    const lobby = lobbyOf(omid);
    await lobby.waitFor((m) => m.type === "tables");
    // Ten changes at once, straight in the server.
    const table = server.lobby.get(await open(ali))!;
    await shows(lobby, ["Open table"]);
    const before = lobby.messages.length;
    for (let i = 0; i < 10; i++) table.announce();
    await open(sara, { name: "Marker" });
    await shows(lobby, ["Marker", "Open table"]);
    expect(lobby.messages.length - before).toBeLessThanOrEqual(2);
  });

  it("closes a lobby socket that sends anything", async () => {
    const lobby = lobbyOf(ali);
    await lobby.waitFor((m) => m.type === "tables");
    lobby.send({ type: "chat", text: "hello" });
    expect(await lobby.closed).toBe(CLOSE_CODES.rateLimited);
  });
});
