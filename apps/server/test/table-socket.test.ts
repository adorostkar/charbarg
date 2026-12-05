import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  API,
  CLOSE_CODES,
  type CreateTableRequest,
  SOCKETS_PER_PERSON,
  type TableInfo,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRow } from "../src/db/schema.ts";
import { MAX_WAITING_BYTES, sender } from "../src/http/socket-routes.ts";
import { testGames } from "./helpers/games.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { LobbySocket, TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const base: CreateTableRequest = {
  game: "spades",
  variant: null,
  name: "Test table",
  visibility: "open",
  botsAllowed: false,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};

describe("the socket of a table", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: TableSocket[];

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

  const open = async (who: Client, changes: Partial<CreateTableRequest> = {}) =>
    (await who.ok(API.createTable, { ...base, ...changes })).table.id;
  const userRow = (name: string) =>
    server.db
      .selectFrom("users")
      .selectAll()
      .where("name", "=", name)
      .executeTakeFirstOrThrow();
  const connect = (
    tableId: string,
    browser: Client | null,
    headers?: Record<string, string>,
  ) => {
    const socket = new TableSocket(server.address!, tableId, browser, headers);
    sockets.push(socket);
    return socket;
  };

  describe("who may open it", () => {
    it("closes at once for a person who is not logged in", async () => {
      const tableId = await open(ali);
      const socket = connect(tableId, null);
      expect(await socket.closed).toBe(CLOSE_CODES.unauthorized);
      expect(socket.raw).toEqual([]);
    });

    it("closes for a table that does not exist, or that the person may not see", async () => {
      const hidden = await open(ali, { visibility: "private" });
      const unknown = connect("no-such-table", sara);
      const secret = connect(hidden, sara);
      // The same answer for both: nobody learns which tables there are.
      expect(await unknown.closed).toBe(CLOSE_CODES.notFound);
      expect(await secret.closed).toBe(CLOSE_CODES.notFound);
      expect(unknown.raw).toEqual([]);
      expect(secret.raw).toEqual([]);
    });

    it("closes for a guest at any table but the one of the invite", async () => {
      const mine = await open(ali, { visibility: "private" });
      const other = await open(sara);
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
      const refused = connect(other, mina);
      const missing = connect("no-such-table", mina);
      expect(await refused.closed).toBe(CLOSE_CODES.forbidden);
      expect(await missing.closed).toBe(CLOSE_CODES.forbidden);
      expect(refused.raw).toEqual([]);

      // At the table of the invite the guest is let in.
      const allowed = connect(mine, mina);
      const first = await allowed.waitFor((m) => m.type === "table");
      expect(first).toMatchObject({ type: "table", table: { id: mine } });
    });

    it("refuses a page of another site", async () => {
      const tableId = await open(ali);
      const socket = connect(tableId, ali, { origin: "https://evil.example" });
      // The server answers 403 before a socket exists.
      expect(await socket.closed).toBe(-1);
      expect(socket.refusal).toContain("403");
      expect(socket.raw).toEqual([]);

      // The site's own page is let in.
      const own = connect(tableId, ali, {
        origin: "https://cards.example.com",
      });
      await own.waitFor((m) => m.type === "table");
    });
  });

  describe("who is at the table", () => {
    it("shows a seated person as connected and others as watchers", async () => {
      const tableId = await open(ali);
      const at = { tableId };
      const before = (await sara.ok(API.getTable, undefined, at)).table;
      expect(before.seats[0]).toMatchObject({
        kind: "person",
        connected: false,
      });
      expect(before.watchers).toEqual([]);

      const aliSocket = connect(tableId, ali);
      const first = await aliSocket.waitFor((m) => m.type === "table");
      expect(first).toMatchObject({
        type: "table",
        table: { id: tableId, you: { seat: 0, isHost: true }, watchers: [] },
      });
      if (first.type === "table") {
        expect(first.table.seats[0]).toMatchObject({ connected: true });
      }

      // Sara opens the table without a seat: she watches.
      const saraSocket = connect(tableId, sara);
      const hers = await saraSocket.waitFor((m) => m.type === "table");
      expect(hers).toMatchObject({
        table: { you: { seat: null }, watchers: [{ name: "Sara" }] },
      });
      // Ali is told about the watcher.
      await aliSocket.waitFor(
        (m) => m.type === "table" && m.table.watchers.length === 1,
      );
      // Two tabs of one person count once.
      const second = connect(tableId, sara);
      await second.waitFor((m) => m.type === "table");
      expect(
        (await omid.ok(API.getTable, undefined, at)).table.watchers,
      ).toEqual([expect.objectContaining({ name: "Sara" })]);

      // She sits down: now she is a player, not a watcher.
      await sara.ok(API.sitDown, {}, at);
      const seated = await aliSocket.waitFor(
        (m) => m.type === "table" && m.table.seats[1]?.kind === "person",
      );
      expect(seated).toMatchObject({ table: { watchers: [] } });
      if (seated.type === "table") {
        expect(seated.table.seats[1]).toMatchObject({ connected: true });
      }

      // Both her tabs close: she keeps the seat but is not connected.
      await saraSocket.close();
      await second.close();
      const gone = await aliSocket.waitFor(
        (m) =>
          m.type === "table" &&
          m.table.seats[1]?.kind === "person" &&
          !m.table.seats[1].connected,
      );
      expect(gone).toMatchObject({ table: { watchers: [] } });
    });
  });

  describe("a whole game over the sockets", () => {
    /** Every token text in a piece of text. */
    const tokensIn = (text: string) => text.match(/tok-\d+-\d+/g) ?? [];

    it("plays to the end, and gives nobody the hidden tokens of another", async () => {
      const tableId = await open(ali);
      const at = { tableId };
      await sara.ok(API.sitDown, {}, at);
      await omid.ok(API.sitDown, {}, at);
      const mina = (await server.member("Mina")).browser;

      // Three players and a watcher, each with a real socket.
      const players = [
        { name: "Ali", socket: connect(tableId, ali) },
        { name: "Sara", socket: connect(tableId, sara) },
        { name: "Omid", socket: connect(tableId, omid) },
      ];
      const watcher = connect(tableId, mina);
      const everyone = [...players.map((p) => p.socket), watcher];
      await Promise.all(
        everyone.map((s) => s.waitFor((m) => m.type === "table")),
      );

      await ali.ok(API.startGame, undefined, at);
      const gameAt = (socket: TableSocket, seq: number) =>
        socket.waitFor(
          (m): m is Extract<typeof m, { type: "game" }> =>
            m.type === "game" && m.seq === seq,
        );
      await Promise.all(everyone.map((s) => gameAt(s, 0)));

      // What only the server knows: every hand, and the seed.
      const row = await server.db
        .selectFrom("games")
        .selectAll()
        .executeTakeFirstOrThrow();
      const hands = JSON.parse(row.state!).hands as string[][];
      expect(hands.flat()).toHaveLength(6);
      expect(new Set(hands.flat()).size).toBe(6);

      // Things that are refused do not change the game.
      const seat1 = await gameAt(players[1]!.socket, 0);
      players[1]!.socket.send({
        type: "action",
        id: "too-early",
        gameId: seat1.gameId,
        seq: 0,
        action: (seat1.view as { hand: string[] }).hand.map((token) => ({
          type: "play",
          token,
        }))[0],
      });
      watcher.send({
        type: "action",
        id: "not-a-player",
        gameId: seat1.gameId,
        seq: 0,
        action: { type: "play", token: hands[0]![0] },
      });
      players[0]!.socket.send("this is not JSON");
      expect(
        await players[1]!.socket.waitFor((m) => m.type === "error"),
      ).toMatchObject({ code: "illegal_action", replyTo: "too-early" });
      expect(await watcher.waitFor((m) => m.type === "error")).toMatchObject({
        code: "illegal_action",
        replyTo: "not-a-player",
      });
      expect(
        await players[0]!.socket.waitFor((m) => m.type === "error"),
      ).toMatchObject({ code: "bad_request", replyTo: null });

      // Play: each player, on their turn, sends one of the actions their
      // own last game message allows.
      for (let seq = 0; seq < 6; seq++) {
        const turn = players[seq % 3]!;
        const game = await gameAt(turn.socket, seq);
        // The table has no timer, so the time of a turn is far away.
        expect(game.turn).toEqual([
          { seat: seq % 3, deadline: expect.any(Number) },
        ]);
        const { legalActions } = game.view as { legalActions: unknown[] };
        expect(legalActions).toHaveLength(seq < 3 ? 2 : 1);
        turn.socket.send({
          type: "action",
          id: `step-${seq}`,
          gameId: game.gameId,
          seq,
          action: legalActions[0],
        });
        // Everyone, the watcher too, hears of every step.
        await Promise.all(everyone.map((s) => gameAt(s, seq + 1)));
      }

      // The game is over for everyone, with the result.
      for (const socket of everyone) {
        expect(await socket.waitFor((m) => m.type === "gameOver")).toEqual({
          type: "gameOver",
          gameId: row.id,
          reason: "finished",
          result: { lastSeat: 2, plays: 6 },
        });
        await socket.waitFor(
          (m) => m.type === "table" && m.table.status === "waiting",
        );
        expect(socket.messages.filter((m) => m.type === "error")).toHaveLength(
          socket === watcher ||
            socket === players[1]!.socket ||
            socket === players[0]!.socket
            ? 1
            : 0,
        );
      }
      const done = await server.db
        .selectFrom("games")
        .selectAll()
        .executeTakeFirstOrThrow();
      expect(done).toMatchObject({ status: "finished", seq: 6, state: null });

      // Now go through all that every connection received.
      const check = (
        socket: TableSocket,
        own: string[],
        viewer: number | string,
      ) => {
        // Tokens that were played are public from that message on.
        const open = new Set<string>();
        let lastSeq = -1;
        expect(socket.raw.length).toBeGreaterThan(8);
        for (const [index, text] of socket.raw.entries()) {
          const message = socket.messages[index]!;
          if (message.type === "game") {
            // No step is missing and none comes twice.
            expect(message.seq).toBe(lastSeq + 1);
            lastSeq = message.seq;
            expect((message.view as { viewer: unknown }).viewer).toBe(viewer);
            expect(message.seatMap).toEqual([0, 1, 2]);
            for (const event of message.events as { token: string }[]) {
              open.add(event.token);
            }
          }
          for (const token of tokensIn(text)) {
            // A token in a message is my own, or it was played.
            expect(
              own.includes(token) || open.has(token),
              `${token} in ${text}`,
            ).toBe(true);
          }
          // Nothing of the inside of the server.
          expect(text).not.toContain(row.seed);
          expect(text).not.toContain('"hands"');
          expect(text).not.toContain('"seed"');
          expect(text).not.toContain('"carry"');
        }
        expect(lastSeq).toBe(6);
        // In the end all six tokens were played, so all are public.
        expect(open.size).toBe(6);
      };
      players.forEach((player, seat) =>
        check(player.socket, hands[seat]!, seat),
      );
      check(watcher, [], "spectator");

      // The check itself must be able to see a token: each player did
      // get their own two tokens, and the watcher got none before a play.
      for (const [seat, player] of players.entries()) {
        const first = player.socket.messages.find((m) => m.type === "game")!;
        // A token is in the view twice: in the hand, and as an action.
        expect([...new Set(tokensIn(JSON.stringify(first)))].sort()).toEqual(
          [...hands[seat]!].sort(),
        );
      }
      const watched = watcher.messages.find((m) => m.type === "game")!;
      expect(tokensIn(JSON.stringify(watched))).toEqual([]);
    });
  });

  describe("the turn timer", () => {
    it("tells every connection when the time of the seat that must act is up", async () => {
      // The shortest turn timer a table can have. The test does not wait
      // for it: it reads what the server says.
      const TURN_MS = 5000;
      const tableId = await open(ali, { turnSeconds: TURN_MS / 1000 });
      await sara.ok(API.sitDown, {}, { tableId });
      await omid.ok(API.sitDown, {}, { tableId });
      const aliSocket = connect(tableId, ali);
      const saraSocket = connect(tableId, sara);
      await Promise.all(
        [aliSocket, saraSocket].map((s) =>
          s.waitFor((m) => m.type === "table"),
        ),
      );
      await ali.ok(API.startGame, undefined, { tableId });

      const gameAt = (socket: TableSocket, seq: number) =>
        socket.waitFor(
          (m): m is Extract<typeof m, { type: "game" }> =>
            m.type === "game" && m.seq === seq,
        );
      // The first message of the game: seat 0 must act, and has a whole turn.
      for (const socket of [aliSocket, saraSocket]) {
        const first = await gameAt(socket, 0);
        expect(first.turn).toHaveLength(1);
        expect(first.turn[0]!.seat).toBe(0);
        expect(first.turn[0]!.deadline).not.toBeNull();
        const time = first.turn[0]!.deadline! - first.now;
        // The clock started a moment before the message was built.
        expect(time).toBeLessThanOrEqual(TURN_MS);
        expect(time).toBeGreaterThan(TURN_MS - 100);
      }

      // After a step: the next seat, with its own whole turn.
      const mine = await gameAt(aliSocket, 0);
      aliSocket.send({
        type: "action",
        id: "a",
        gameId: mine.gameId,
        seq: 0,
        action: (mine.view as { legalActions: unknown[] }).legalActions[0],
      });
      for (const socket of [aliSocket, saraSocket]) {
        const next = await gameAt(socket, 1);
        expect(next.turn[0]!.seat).toBe(1);
        expect(next.turn[0]!.deadline).not.toBeNull();
        const time = next.turn[0]!.deadline! - next.now;
        // The clock started a moment before the message was built.
        expect(time).toBeLessThanOrEqual(TURN_MS);
        expect(time).toBeGreaterThan(TURN_MS - 100);
      }
      // A connection that opens later gets the same deadline, not a new one.
      const late = connect(tableId, omid);
      const seen = await gameAt(late, 1);
      expect(seen.turn[0]!.deadline).toBe(
        (await gameAt(saraSocket, 1)).turn[0]!.deadline,
      );
    });
  });

  describe("chat and reactions", () => {
    let tableId: string;
    let aliSocket: TableSocket;
    let saraSocket: TableSocket;
    let watcher: TableSocket;

    beforeEach(async () => {
      tableId = await open(ali);
      await sara.ok(API.sitDown, {}, { tableId });
      aliSocket = connect(tableId, ali);
      saraSocket = connect(tableId, sara);
      watcher = connect(tableId, omid);
      await Promise.all(
        [aliSocket, saraSocket, watcher].map((socket) =>
          socket.waitFor((m) => m.type === "chatHistory"),
        ),
      );
    });

    const chatOf = (socket: TableSocket) =>
      socket.messages.flatMap((m) =>
        m.type === "chat" ? [m.message.text] : [],
      );
    /** Wait until a line with this text arrived at every socket. */
    const everyoneGot = (
      text: string,
      sockets = [aliSocket, saraSocket, watcher],
    ) =>
      Promise.all(
        sockets.map((socket) =>
          socket.waitFor((m) => m.type === "chat" && m.message.text === text),
        ),
      );

    it("sends a line of a seated person to everyone at the table", async () => {
      const before = Date.now();
      saraSocket.send({ type: "chat", text: "  salam!  " });
      const [line] = await everyoneGot("salam!");
      expect(line).toMatchObject({
        type: "chat",
        message: { from: { name: "Sara" }, text: "salam!" },
      });
      if (line!.type === "chat") {
        expect(line!.message.at).toBeGreaterThanOrEqual(before);
        expect(line!.message.id).toMatch(/\S/);
      }
      // Everyone got the same line once, the sender too.
      for (const socket of [aliSocket, saraSocket, watcher]) {
        expect(chatOf(socket)).toEqual(["salam!"]);
      }
    });

    it("lets a watcher read, but not write or react", async () => {
      watcher.send({ type: "chat", text: "let me in" });
      watcher.send({ type: "reaction", reaction: "wow" });
      await watcher.waitFor(
        () => watcher.messages.filter((m) => m.type === "error").length === 2,
      );
      for (const refusal of watcher.messages.filter(
        (m) => m.type === "error",
      )) {
        expect(refusal).toMatchObject({ code: "not_seated", replyTo: null });
      }
      // A line of a player comes after it. Nothing of the watcher went out.
      aliSocket.send({ type: "chat", text: "hello" });
      await everyoneGot("hello");
      for (const socket of [aliSocket, saraSocket, watcher]) {
        expect(chatOf(socket)).toEqual(["hello"]);
        expect(socket.messages.some((m) => m.type === "reaction")).toBe(false);
      }
    });

    it("gives the earlier lines to a person who comes later, the last 50", async () => {
      for (let i = 1; i <= 3; i++) {
        aliSocket.send({ type: "chat", text: `line ${i}` });
        await everyoneGot(`line ${i}`);
      }
      const late = connect(tableId, (await server.member("Mina")).browser);
      const history = await late.waitFor((m) => m.type === "chatHistory");
      expect(history).toMatchObject({
        messages: [
          { text: "line 1", from: { name: "Ali" } },
          { text: "line 2" },
          { text: "line 3" },
        ],
      });

      // The table keeps 50 lines. Older ones fall out.
      const table = server.lobby.get(tableId)!;
      for (let i = 4; i <= 60; i++) {
        // Straight to the table: 60 lines over the socket would be a flood.
        server.advance(2000);
        await table.chat(
          { user: await userRow("Ali"), send: () => {}, close: () => {} },
          `line ${i}`,
        );
      }
      const later = connect(tableId, omid);
      const kept = await later.waitFor(
        (m): m is Extract<typeof m, { type: "chatHistory" }> =>
          m.type === "chatHistory",
      );
      expect(kept.messages).toHaveLength(50);
      expect(kept.messages[0]!.text).toBe("line 11");
      expect(kept.messages.at(-1)!.text).toBe("line 60");
    });

    it("sends a reaction to everyone, with the seat of the sender", async () => {
      saraSocket.send({ type: "reaction", reaction: "nice-one" });
      for (const socket of [aliSocket, saraSocket, watcher]) {
        expect(
          await socket.waitFor((m) => m.type === "reaction"),
        ).toMatchObject({
          type: "reaction",
          from: { name: "Sara" },
          seat: 1,
          reaction: "nice-one",
        });
      }
    });

    it("refuses a line or a reaction that the protocol does not allow", async () => {
      const broken = [
        { type: "chat", text: "   " },
        { type: "chat", text: "x".repeat(501) },
        { type: "chat" },
        { type: "reaction", reaction: "boo" },
        { type: "shout", text: "hi" },
      ];
      for (const message of broken) aliSocket.send(message);
      aliSocket.send({ type: "chat", text: "a good line" });
      await everyoneGot("a good line");
      const errors = aliSocket.messages.filter((m) => m.type === "error");
      expect(errors).toHaveLength(broken.length);
      for (const error of errors) {
        expect(error).toMatchObject({ code: "bad_request", replyTo: null });
      }
      for (const socket of [saraSocket, watcher]) {
        expect(chatOf(socket)).toEqual(["a good line"]);
        expect(socket.messages.some((m) => m.type === "reaction")).toBe(false);
      }
    });

    it("stops a person who talks too fast: 8 lines in ten seconds", async () => {
      for (let i = 1; i <= 8; i++) {
        aliSocket.send({
          type: i % 2 ? "chat" : "reaction",
          ...(i % 2 ? { text: `line ${i}` } : { reaction: "oof" }),
        });
      }
      aliSocket.send({ type: "chat", text: "one too many" });
      expect(await aliSocket.waitFor((m) => m.type === "error")).toMatchObject({
        code: "rate_limited",
      });
      // Sara is not held back by Ali's lines. The socket of Ali stays open.
      saraSocket.send({ type: "chat", text: "from Sara" });
      await everyoneGot("from Sara");
      expect(chatOf(watcher)).toEqual([
        "line 1",
        "line 3",
        "line 5",
        "line 7",
        "from Sara",
      ]);
      // Ten seconds later Ali can talk again.
      server.advance(11_000);
      aliSocket.send({ type: "chat", text: "back again" });
      await everyoneGot("back again");
    });

    it("closes a socket that floods the server", async () => {
      for (let i = 0; i < 45; i++) {
        saraSocket.send({ type: "reaction", reaction: "hurry-up" });
      }
      expect(await saraSocket.closed).toBe(CLOSE_CODES.rateLimited);
      // The others are still there.
      aliSocket.send({ type: "chat", text: "still here" });
      await everyoneGot("still here", [aliSocket, watcher]);
    });
  });

  describe("a table that closes", () => {
    it("tells everyone and closes their sockets", async () => {
      const tableId = await open(ali, { botsAllowed: true });
      const player = connect(tableId, ali);
      const watcher = connect(tableId, sara);
      await Promise.all(
        [player, watcher].map((s) => s.waitFor((m) => m.type === "table")),
      );
      // A game with bots is in play when the only person leaves.
      await ali.ok(API.startGame, undefined, { tableId });
      await watcher.waitFor((m) => m.type === "game");
      await ali.ok(API.leaveTable, undefined, { tableId });

      for (const socket of [player, watcher]) {
        expect(await socket.closed).toBe(CLOSE_CODES.tableClosed);
        const over = socket.messages.findIndex((m) => m.type === "gameOver");
        const closed = socket.messages.findIndex(
          (m) => m.type === "table" && m.table.status === "closed",
        );
        // First the end of the game, then the table as closed. Never a
        // picture of the table as waiting in between.
        expect(socket.messages[over]).toMatchObject({
          reason: "table_closed",
          result: null,
        });
        expect(closed).toBeGreaterThan(over);
        expect(closed).toBe(socket.messages.length - 1);
        expect(
          socket.messages
            .slice(over)
            .some((m) => m.type === "table" && m.table.status === "waiting"),
        ).toBe(false);
      }
      // It is gone: a new socket finds no such table.
      expect(await connect(tableId, sara).closed).toBe(CLOSE_CODES.notFound);
    });
  });

  describe("many sockets of one person", () => {
    let more: (TableSocket | LobbySocket)[];
    beforeEach(() => {
      more = [];
    });
    afterEach(() => Promise.all(more.map((socket) => socket.close())));
    const lobbySocket = (browser: Client, address = server.address!) => {
      const socket = new LobbySocket(address, browser);
      more.push(socket);
      return socket;
    };
    const isOpen = async (socket: TableSocket | LobbySocket) =>
      (await Promise.race([socket.closed, Promise.resolve("open")])) === "open";

    it("keeps the newest three at a table, and tells the oldest that it was replaced", async () => {
      const tableId = await open(ali);
      const other = await open(omid);
      const host = connect(tableId, ali);
      const elsewhere = connect(other, sara);
      const mine = [];
      for (let i = 0; i < SOCKETS_PER_PERSON.table; i++) {
        mine.push(connect(tableId, sara));
        await mine.at(-1)!.waitFor((m) => m.type === "table");
      }
      await elsewhere.waitFor((m) => m.type === "table");
      for (const socket of mine) expect(await isOpen(socket)).toBe(true);

      // One more: the oldest goes, with a close code of its own.
      const fourth = connect(tableId, sara);
      await fourth.waitFor((m) => m.type === "table");
      expect(await mine[0]!.closed).toBe(CLOSE_CODES.replaced);
      // And one more: the next oldest goes.
      const fifth = connect(tableId, sara);
      await fifth.waitFor((m) => m.type === "table");
      expect(await mine[1]!.closed).toBe(CLOSE_CODES.replaced);

      // The three that are left get every change. Her socket at the
      // other table and the sockets of other people are not counted.
      await omid.ok(API.leaveTable, undefined, { tableId: other });
      await omid.ok(API.sitDown, {}, { tableId });
      const left = [mine[2]!, fourth, fifth];
      for (const socket of [...left, host]) {
        await socket.waitFor(
          (m) => m.type === "table" && m.table.seats[1]?.kind === "person",
        );
        expect(await isOpen(socket)).toBe(true);
      }
      expect(await elsewhere.closed).toBe(CLOSE_CODES.tableClosed);
      // She is one watcher, whatever the number of her sockets.
      expect(host.last("table")!.table.watchers).toEqual([
        expect.objectContaining({ name: "Sara" }),
      ]);
    });

    it("keeps the newest five in the lobby", async () => {
      const mine = [];
      for (let i = 0; i < SOCKETS_PER_PERSON.lobby; i++) {
        mine.push(lobbySocket(sara));
        await mine.at(-1)!.waitFor((m) => m.type === "tables");
      }
      const other = lobbySocket(ali);
      await other.waitFor((m) => m.type === "tables");
      const sixth = lobbySocket(sara);
      await sixth.waitFor((m) => m.type === "tables");
      expect(await mine[0]!.closed).toBe(CLOSE_CODES.replaced);

      await open(ali, { name: "New table" });
      for (const socket of [...mine.slice(1), sixth, other]) {
        await socket.waitFor(() => socket.names().includes("New table"));
        expect(await isOpen(socket)).toBe(true);
      }
      expect(mine[0]!.names()).toEqual([]);
    });

    it("keeps three of twelve sockets that come all at once", async () => {
      const tableId = await open(ali);
      const host = connect(tableId, ali);
      await host.waitFor((m) => m.type === "table");
      // The server may take them in any order. Whatever the order, nine
      // are replaced and three stay.
      const many = Array.from({ length: 12 }, () => connect(tableId, sara));
      const codes: number[] = [];
      for (const socket of many) void socket.closed.then((c) => codes.push(c));
      await vi.waitFor(() => expect(codes).toHaveLength(9), {
        timeout: 20_000,
      });
      expect(new Set(codes)).toEqual(new Set([CLOSE_CODES.replaced]));
      const open3 = [];
      for (const socket of many) if (await isOpen(socket)) open3.push(socket);
      expect(open3).toHaveLength(3);
      for (const socket of open3)
        await socket.waitFor((m) => m.type === "table");
      // She is one watcher, and nobody once the last three are closed.
      expect(host.last("table")!.table.watchers).toHaveLength(1);
      await Promise.all(open3.map((socket) => socket.close()));
      await host.waitFor(
        (m) => m.type === "table" && m.table.watchers.length === 0,
      );
    });

    it("refuses a socket when the server has as many as it takes", async () => {
      const full = await startTestServer({
        games: testGames(),
        env: { MAX_SOCKETS: "3" },
        listen: true,
      });
      try {
        const admin = await full.admin();
        const mina = (await full.member("Mina")).browser;
        const { table } = await admin.ok(API.createTable, base);
        const atTable = new TableSocket(full.address!, table.id, admin);
        const inLobby = new LobbySocket(full.address!, admin);
        const third = new LobbySocket(full.address!, mina);
        more.push(atTable, inLobby, third);
        await atTable.waitFor((m) => m.type === "table");
        await inLobby.waitFor((m) => m.type === "tables");
        await third.waitFor((m) => m.type === "tables");

        // 1013 is the standard code for "try again later".
        const refused = new TableSocket(full.address!, table.id, mina);
        more.push(refused);
        expect(await refused.closed).toBe(1013);
        expect(refused.raw).toEqual([]);
        // A place that is given up is free again.
        await third.close();
        const later = new TableSocket(full.address!, table.id, mina);
        more.push(later);
        await later.waitFor((m) => m.type === "table");
      } finally {
        await Promise.all(more.map((socket) => socket.close()));
        await full.close();
      }
    });

    it("cuts a socket that does not read what it is sent", () => {
      const sent: string[] = [];
      let cut = 0;
      const socket = {
        OPEN: 1 as const,
        readyState: 1 as const,
        bufferedAmount: 0,
        send: (text: string) => void sent.push(text),
        terminate: () => void (cut += 1),
      };
      const send = sender<{ n: number }>(socket as never);
      send({ n: 1 });
      socket.bufferedAmount = MAX_WAITING_BYTES;
      send({ n: 2 });
      expect([sent, cut]).toEqual([['{"n":1}', '{"n":2}'], 0]);
      // More than a megabyte waits: no more is added, and it is cut.
      socket.bufferedAmount = MAX_WAITING_BYTES + 1;
      send({ n: 3 });
      expect([sent, cut]).toEqual([['{"n":1}', '{"n":2}'], 1]);
    });
  });

  describe("a change with many people there", () => {
    /** People who are not in the database: enough for a connection. */
    const crowd = (count: number, admin: UserRow) =>
      Array.from({ length: count }, (_, index) => ({
        ...admin,
        id: `crowd-${index}`,
        name: `Person ${index}`,
        email: `person${index}@example.com`,
        role: "member" as const,
      }));

    it("makes the picture of the table once, for 300 connections as for 3", async () => {
      const table = server.lobby.get(await open(ali))!;
      const made = vi.spyOn(table, "publicInfo");
      const got = new Map<string, TableInfo[]>();
      const people = crowd(100, await userRow("Sara"));
      const connectAll = async (from: number, to: number) => {
        for (const user of people.slice(from, to)) {
          // Three sockets each: as many as one person may have.
          for (let n = 0; n < 3; n++) {
            await table.connect({
              user,
              send(message) {
                if (message.type !== "table") return;
                got.set(user.id, [...(got.get(user.id) ?? []), message.table]);
              },
              close() {},
            });
          }
        }
      };
      const costOfOneChange = async () => {
        made.mockClear();
        got.clear();
        await sara.ok(API.sitDown, {}, { tableId: table.id });
        const cost = made.mock.calls.length;
        await sara.ok(API.leaveTable, undefined, { tableId: table.id });
        return cost;
      };

      await connectAll(0, 1);
      const few = await costOfOneChange();
      await connectAll(1, 100);
      const many = await costOfOneChange();
      // The same work for 3 connections and for 300.
      expect(many).toBe(few);
      // Each of the 300 got the table, with the part that is their own.
      expect(got.size).toBe(100);
      for (const [id, tables] of got) {
        const last = tables.at(-1)!;
        expect(tables).toHaveLength(6);
        expect(last.watchers).toHaveLength(100);
        expect(last.you).toMatchObject({ seat: null, isHost: false });
        expect(last.watchers.some((watcher) => watcher.id === id)).toBe(true);
      }
    });

    it("makes the picture of each table once for all who look at the lobby", async () => {
      const tables = [await open(ali), await open(sara), await open(omid)].map(
        (id) => server.lobby.get(id)!,
      );
      const made = tables.map((table) => vi.spyOn(table, "publicInfo"));
      const lists = new Map<string, TableInfo[]>();
      for (const user of crowd(100, await userRow("Sara"))) {
        server.lobby.watch({
          user,
          send: (message) => void lists.set(user.id, message.tables),
        });
      }
      for (const spy of made) spy.mockClear();
      lists.clear();
      const mina = (await server.member("Mina")).browser;
      await mina.ok(API.sitDown, {}, { tableId: tables[0]!.id });
      await vi.waitFor(() => expect(lists.size).toBe(100));
      // One change, one list for each of the 100, and each table drawn
      // a few times at most: not once for each person.
      for (const spy of made) expect(spy.mock.calls.length).toBeLessThan(5);
      for (const list of lists.values()) {
        expect(list.map((t) => t.host.name).sort()).toEqual([
          "Ali",
          "Omid",
          "Sara",
        ]);
        expect(list.every((t) => t.you.seat === null)).toBe(true);
      }
    });
  });

  describe("a login that ends", () => {
    const lobbySocket = (browser: Client) => {
      const socket = new LobbySocket(server.address!, browser);
      lobbies.push(socket);
      return socket;
    };
    let lobbies: LobbySocket[];
    beforeEach(() => {
      lobbies = [];
    });
    afterEach(() => Promise.all(lobbies.map((socket) => socket.close())));

    /** A second browser of Sara, with a login of its own. */
    const saraAgain = async (password = "Sara password") => {
      const browser = server.client();
      await browser.ok(API.login, { email: "sara@example.com", password });
      return browser;
    };
    /** Both sockets of a browser, open and with their first message. */
    const bothSockets = async (tableId: string, browser: Client) => {
      const table = connect(tableId, browser);
      const lobby = lobbySocket(browser);
      await table.waitFor((m) => m.type === "table");
      await lobby.waitFor((m) => m.type === "tables");
      return { table, lobby };
    };
    const connected = (socket: TableSocket, name: string) => {
      const seat = socket
        .last("table")!
        .table.seats.find((s) => s.kind === "person" && s.user.name === name);
      return seat?.kind === "person" ? seat.connected : undefined;
    };

    it("closes the sockets of a device that logs out, and no other", async () => {
      const tableId = await open(ali);
      await sara.ok(API.sitDown, {}, { tableId });
      const here = await bothSockets(tableId, sara);
      const other = await bothSockets(tableId, await saraAgain());
      const host = connect(tableId, ali);
      await host.waitFor((m) => m.type === "table");

      await sara.ok(API.logout);
      expect(await here.table.closed).toBe(CLOSE_CODES.unauthorized);
      expect(await here.lobby.closed).toBe(CLOSE_CODES.unauthorized);

      // The other device of the same person is still in, and still talks.
      other.table.send({ type: "chat", text: "still here" });
      await host.waitFor(
        (m) => m.type === "chat" && m.message.text === "still here",
      );
      expect(connected(host, "Sara")).toBe(true);
      // A log out with a cookie that is no login any more does no harm.
      await sara.ok(API.logout);
      other.table.send({ type: "chat", text: "and now" });
      await host.waitFor(
        (m) => m.type === "chat" && m.message.text === "and now",
      );
    });

    it("closes every socket of a person who sets a new password", async () => {
      const tableId = await open(ali);
      await sara.ok(API.sitDown, {}, { tableId });
      const first = await bothSockets(tableId, sara);
      const second = await bothSockets(tableId, await saraAgain());
      const host = await bothSockets(tableId, ali);

      await server
        .client()
        .ok(API.forgotPassword, { email: "sara@example.com" });
      await server.idle();
      await server.client().ok(API.resetPassword, {
        token: linkToken(server.mailer.last("sara@example.com")),
        password: "a brand new password",
      });
      for (const socket of [
        first.table,
        first.lobby,
        second.table,
        second.lobby,
      ]) {
        expect(await socket.closed).toBe(CLOSE_CODES.unauthorized);
      }
      // The others see her as gone, and keep their own sockets.
      await host.table.waitFor(
        (m) => m.type === "table" && connected(host.table, "Sara") === false,
      );
      host.table.send({ type: "chat", text: "where is Sara?" });
      await host.table.waitFor((m) => m.type === "chat");

      // With the new password she is back in the seat.
      const back = connect(tableId, await saraAgain("a brand new password"));
      await back.waitFor((m) => m.type === "table");
      await host.table.waitFor(
        (m) => m.type === "table" && connected(host.table, "Sara") === true,
      );
    });

    /** Mina, in as a guest at a new private table of Ali. */
    const guestAt = async () => {
      const tableId = await open(ali, { visibility: "private" });
      const invite = async () => {
        await ali.ok(
          API.inviteToTable,
          { email: "mina@example.com" },
          { tableId },
        );
        await server.idle();
        return linkToken(server.mailer.last("mina@example.com"));
      };
      const mina = server.client();
      await mina.ok(API.joinAsGuest, {
        token: await invite(),
        name: "Mina",
        locale: "en",
      });
      return { tableId, mina, invite };
    };

    it("closes every socket of a guest when the table closes", async () => {
      const { tableId, mina } = await guestAt();
      const guest = await bothSockets(tableId, mina);
      const member = lobbySocket(sara);
      await member.waitFor((m) => m.type === "tables");

      await ali.ok(API.leaveTable, undefined, { tableId });
      // The socket of the table says why. The login of the guest ended
      // with the table, and so does the socket of the lobby.
      expect(await guest.table.closed).toBe(CLOSE_CODES.tableClosed);
      expect(await guest.lobby.closed).toBe(CLOSE_CODES.unauthorized);
      expect((await mina.ok(API.getSession)).user).toBeNull();
      // A member is not touched.
      await ali.ok(API.createTable, { ...base, name: "Next" });
      await member.waitFor(() => member.names().includes("Next"));
    });

    it("closes the sockets of an earlier visit when a guest comes in anew or signs up", async () => {
      const { tableId, mina, invite } = await guestAt();
      const earlier = await bothSockets(tableId, mina);
      const again = server.client();
      await again.ok(API.joinAsGuest, {
        token: await invite(),
        name: "Mina",
        locale: "en",
      });
      expect(await earlier.table.closed).toBe(CLOSE_CODES.unauthorized);
      expect(await earlier.lobby.closed).toBe(CLOSE_CODES.unauthorized);

      // The same person gets an account: the guest becomes the member,
      // and what was open as a guest ends.
      const asGuest = await bothSockets(tableId, again);
      await ali.ok(API.createInvite, { email: "mina@example.com" });
      await server.idle();
      await server.client().ok(API.signUp, {
        token: linkToken(server.mailer.last("mina@example.com")),
        name: "Mina",
        password: "Mina password",
        locale: "en",
      });
      expect(await asGuest.table.closed).toBe(CLOSE_CODES.unauthorized);
      expect(await asGuest.lobby.closed).toBe(CLOSE_CODES.unauthorized);
    });

    it("closes a socket whose login ended while the socket was opening", async () => {
      const tableId = await open(ali);
      // The server reads the login, and then puts the socket on its
      // list. Here the login ends between the two: its time runs out.
      const sockets = server.ctx.sockets;
      const add = sockets.add.bind(sockets);
      sockets.add = (...socket) => {
        server.advance(40 * 24 * 60 * 60 * 1000);
        return add(...socket);
      };
      const table = connect(tableId, sara);
      expect(await table.closed).toBe(CLOSE_CODES.unauthorized);
      sockets.add = add;
    });

    it("closes a socket that opens at the moment its login ends", async () => {
      const tableId = await open(ali);
      for (let round = 0; round < 6; round++) {
        const browser = await saraAgain();
        // Both at once. Whichever the server sees first, the socket
        // must not stay open with a login that is gone.
        const leaving = browser.ok(API.logout);
        const table = connect(tableId, browser);
        const lobby = lobbySocket(browser);
        await leaving;
        expect(await table.closed).toBe(CLOSE_CODES.unauthorized);
        expect(await lobby.closed).toBe(CLOSE_CODES.unauthorized);
      }
    });
  });

  describe("with the built web app served by the same server", () => {
    it("still opens the sockets, and gives no page for a socket address", async () => {
      // On the real site WEB_DIR is set: the server also sends the pages,
      // for every address that is not a call. The sockets must not be
      // taken for pages.
      const dir = await mkdtemp(join(tmpdir(), "charbarg-server-web-"));
      await writeFile(
        join(dir, "index.html"),
        "<!doctype html><title>x</title>",
      );
      await server.close();
      try {
        server = await startTestServer({
          games: testGames(),
          env: { BOT_DELAY_MS: "0", WEB_DIR: dir },
          listen: true,
        });
        ali = await server.admin();
        // The pages are served: this is the setup of the real site.
        const page = await fetch(`${server.address}/tables/some-table`);
        expect(page.status).toBe(200);
        expect(await page.text()).toContain("<title>x</title>");

        const tableId = await open(ali);
        const table = connect(tableId, ali);
        expect(await table.waitFor((m) => m.type === "table")).toMatchObject({
          table: { id: tableId, you: { seat: 0 } },
        });
        const lobby = new LobbySocket(server.address!, ali);
        try {
          const list = await lobby.waitFor((m) => m.type === "tables");
          expect(list.tables.map((t) => t.id)).toEqual([tableId]);
        } finally {
          await lobby.close();
        }
        // The rules of the sockets hold as before.
        expect(await connect(tableId, null).closed).toBe(
          CLOSE_CODES.unauthorized,
        );
        expect(await connect("no-such-table", ali).closed).toBe(
          CLOSE_CODES.notFound,
        );
        // An address that looks like a socket but is none gets no page.
        const none = await fetch(
          `${server.address}/api/tables/${tableId}/ws/more`,
        );
        expect(none.status).toBe(404);
        expect(await none.json()).toMatchObject({
          error: { code: "not_found" },
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });
});
