import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRow } from "../src/db/schema.ts";
import type { Table } from "../src/tables/table.ts";
import type { RoundCarry, RoundView } from "./helpers/fake-game.ts";
import { testGames } from "./helpers/games.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/** A table of rounds: the test game that stands in for 21. */
const base: CreateTableRequest = {
  game: "twenty-one",
  variant: null,
  name: "Rounds",
  visibility: "open",
  botsAllowed: false,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};
const NEXT_HAND_MS = 200;
const ACT_TOGETHER_MS = 300;
const env = {
  BOT_DELAY_MS: "0",
  NEXT_HAND_SECONDS: String(NEXT_HAND_MS / 1000),
  ACT_TOGETHER_SECONDS: String(ACT_TOGETHER_MS / 1000),
  // Nobody loses a seat for having no socket in these tests.
  SEAT_GRACE_SECONDS: "600",
};

describe("a table of hands", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let users: Record<string, UserRow>;
  let sockets: TableSocket[];

  beforeEach(async () => {
    server = await startTestServer({ games: testGames(), env, listen: true });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    const rows = await server.db.selectFrom("users").selectAll().execute();
    users = Object.fromEntries(rows.map((row) => [row.name, row]));
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
  });

  const open = async (
    who: Client,
    changes: Partial<CreateTableRequest> = {},
  ) => {
    const { table } = await who.ok(API.createTable, { ...base, ...changes });
    return server.lobby.get(table.id)!;
  };
  const at = (table: Table) => ({ tableId: table.id });
  const connect = (table: Table, browser: Client) => {
    const socket = new TableSocket(server.address!, table.id, browser);
    sockets.push(socket);
    return socket;
  };
  const view = (table: Table, name: string | null) =>
    table.game!.view(name === null ? null : users[name]!.id) as RoundView;
  const act = (table: Table, name: string, action: unknown) =>
    table.act(users[name]!.id, table.game!.id, table.game!.seq, action);
  /** Play a whole round: everyone bets 1 more than their seat, then shows. */
  const playRound = async (table: Table, names: string[]) => {
    for (const name of names) {
      await act(table, name, {
        type: "bet",
        amount: 1 + ((view(table, name).viewer as number) % 3),
      });
    }
    // The players show one by one, the lowest seat first.
    const inSeatOrder = [...names].sort(
      (a, b) =>
        (view(table, a).viewer as number) - (view(table, b).viewer as number),
    );
    for (const name of inSeatOrder) await act(table, name, { type: "show" });
  };
  const gameRows = () =>
    server.db.selectFrom("games").selectAll().orderBy("started_at").execute();
  const carryOf = async (table: Table) => {
    const row = await server.db
      .selectFrom("tables")
      .select("carry")
      .where("id", "=", table.id)
      .executeTakeFirstOrThrow();
    return row.carry === null ? null : (JSON.parse(row.carry) as RoundCarry);
  };
  /** Wait until a new hand (another game id) is in play. */
  const nextHand = async (table: Table, afterGameId: string) => {
    await vi.waitFor(() => {
      expect(table.game).not.toBeNull();
      expect(table.game!.id).not.toBe(afterGameId);
    });
    return table.game!;
  };

  it("plays hand after hand, and carries the chips to the next hand", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, { seat: 3 }, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;

    // One game seat per table seat. The empty seats are holes.
    expect(first.seatMap).toEqual([0, 1, 2, 3, 4]);
    expect(first.players.map((player) => player?.name ?? null)).toEqual([
      "Ali",
      null,
      null,
      "Sara",
      null,
    ]);
    expect(view(table, "Sara").viewer).toBe(3);
    expect(view(table, "Ali").stacks).toEqual([10, null, null, 10, null]);
    // Both must bet at the same time.
    expect(first.turn().map((turn) => turn.seat)).toEqual([0, 3]);

    await playRound(table, ["Sara", "Ali"]);
    // The hand is over. The table stays in play, with no game for a moment.
    expect(table.game).toBeNull();
    expect(
      (await ali.ok(API.getTable, undefined, at(table))).table.status,
    ).toBe("playing");
    expect((await ali.fail(API.startGame, undefined, at(table))).code).toBe(
      "game_in_progress",
    );

    // The next hand starts by itself, after the wait, with the chips that
    // the first one left: Ali bet 1, Sara bet 1 (seat 3: 1 + 3 % 3).
    const ended = Date.now();
    const second = await nextHand(table, first.id);
    expect(Date.now() - ended).toBeGreaterThanOrEqual(NEXT_HAND_MS - 20);
    expect(second.seq).toBe(0);
    expect(view(table, "Ali").stacks).toEqual([9, null, null, 9, null]);

    await playRound(table, ["Ali", "Sara"]);
    await nextHand(table, second.id);
    expect(view(table, "Ali").stacks).toEqual([8, null, null, 8, null]);

    // Every hand is its own record.
    const rows = await gameRows();
    expect(rows.map((row) => row.status)).toEqual([
      "finished",
      "finished",
      "active",
    ]);
    expect(JSON.parse(rows[0]!.result!)).toEqual({
      stacks: [9, null, null, 9, null],
    });
    expect(JSON.parse(rows[1]!.result!)).toEqual({
      stacks: [8, null, null, 8, null],
    });
    const seats = await server.db
      .selectFrom("game_seats")
      .select(["seat", "table_seat", "name"])
      .where("game_id", "=", rows[0]!.id)
      .orderBy("seat")
      .execute();
    expect(seats).toEqual([
      { seat: 0, table_seat: 0, name: "Ali" },
      { seat: 3, table_seat: 3, name: "Sara" },
    ]);
  });

  it("keeps what a hand leaves behind on the server, away from every browser", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, {}, at(table));
    const aliSocket = connect(table, ali);
    const saraSocket = connect(table, sara);
    const watcher = connect(table, omid);
    await Promise.all(
      [aliSocket, saraSocket, watcher].map((s) =>
        s.waitFor((m) => m.type === "table"),
      ),
    );
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    const deck1 = (first.state as { deck: string }).deck;
    expect(deck1).toMatch(/^deck-\d+x$/);
    await playRound(table, ["Ali", "Sara"]);

    // What the table keeps: the chips with their owner, and the deck.
    const carry = (await carryOf(table))!;
    expect(carry).toEqual({
      stacks: [
        { userId: users.Ali!.id, stack: 9 },
        { userId: users.Sara!.id, stack: 8 },
        null,
        null,
        null,
      ],
      deck: deck1,
      rounds: 1,
    });

    // The deck goes on into the next hand.
    const second = await nextHand(table, first.id);
    const deck2 = (second.state as { deck: string }).deck;
    expect(deck2).toBe(`${deck1}x`);
    await playRound(table, ["Ali", "Sara"]);
    await nextHand(table, second.id);
    expect((await carryOf(table))!.rounds).toBe(2);

    // Nothing of it reached a browser: not the deck, not the carry, and
    // no hidden token of another player before it was shown.
    await Promise.all(
      [aliSocket, saraSocket, watcher].map((s) =>
        s.waitFor((m) => m.type === "game" && m.gameId === table.game!.id),
      ),
    );
    const info = JSON.stringify(
      (await ali.ok(API.getTable, undefined, at(table))).table,
    );
    for (const text of [
      info,
      JSON.stringify(await ali.ok(API.listTables)),
      ...aliSocket.raw,
      ...saraSocket.raw,
      ...watcher.raw,
    ]) {
      expect(text).not.toContain("deck-");
      expect(text).not.toContain('"carry"');
      expect(text).not.toContain('"rounds"');
      expect(text).not.toContain('"secrets"');
    }
    const check = (socket: TableSocket, mine: number | null) => {
      const shown = new Set<string>();
      for (const [index, text] of socket.raw.entries()) {
        const message = socket.messages[index]!;
        if (message.type === "game") {
          for (const event of message.events as { token?: string }[]) {
            if (event.token) shown.add(event.token);
          }
          // A new hand has new tokens: none of it is shown yet.
          if (message.seq === 0) shown.clear();
        }
        for (const token of text.match(/sec-\d+-\d+/g) ?? []) {
          const own = mine !== null && token.startsWith(`sec-${mine}-`);
          expect(own || shown.has(token), `${token} in ${text}`).toBe(true);
        }
      }
    };
    check(aliSocket, 0);
    check(saraSocket, 1);
    check(watcher, null);
    // The check can see tokens: each player got their own.
    expect(aliSocket.raw.join("")).toMatch(/sec-0-\d+/);
    expect(saraSocket.raw.join("")).toMatch(/sec-1-\d+/);
  });

  it("lets a person sit down while a hand is in play, and deals them in next", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    await act(table, "Ali", { type: "bet", amount: 3 });

    // Omid sits down in the middle of the hand.
    const seated = await omid.ok(API.sitDown, {}, at(table));
    expect(seated.table).toMatchObject({ status: "playing", you: { seat: 2 } });
    // He is at the table but not in this hand: he sees it as a watcher.
    expect(first.players[2]).toBeNull();
    expect(view(table, "Omid").viewer).toBe("spectator");
    expect(view(table, "Omid").mine).toBeNull();
    expect(
      await act(table, "Omid", { type: "bet", amount: 1 }).then(
        () => "ok",
        (error: { code?: string }) => error.code,
      ),
    ).toBe("illegal_action");

    await act(table, "Sara", { type: "bet", amount: 1 });
    await act(table, "Ali", { type: "show" });
    await act(table, "Sara", { type: "show" });
    // In the next hand he plays, with new chips. The others kept theirs.
    const second = await nextHand(table, first.id);
    expect(second.players.map((player) => player?.name ?? null)).toEqual([
      "Ali",
      "Sara",
      "Omid",
      null,
      null,
    ]);
    expect(view(table, "Omid").viewer).toBe(2);
    expect(view(table, "Omid").stacks).toEqual([7, 9, 10, null, null]);
  });

  it("does not give a new person the chips of the one who sat there before", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, { seat: 1 }, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    await act(table, "Ali", { type: "bet", amount: 1 });
    await act(table, "Sara", { type: "bet", amount: 3 });
    await act(table, "Ali", { type: "show" });
    await act(table, "Sara", { type: "show" });
    expect((await carryOf(table))!.stacks[1]).toEqual({
      userId: users.Sara!.id,
      stack: 7,
    });

    // Sara leaves between the hands. Omid takes her seat.
    await sara.ok(API.leaveTable, undefined, at(table));
    await omid.ok(API.sitDown, { seat: 1 }, at(table));
    await nextHand(table, first.id);
    expect(view(table, "Omid").stacks).toEqual([9, 10, null, null, null]);
  });

  it("plays a hand to its end for a person who left, and goes on without them", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, {}, at(table));
    await omid.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    await act(table, "Ali", { type: "bet", amount: 2 });

    // Sara leaves before she has bet. Bots are not allowed here.
    await sara.ok(API.leaveTable, undefined, at(table));
    // Her seat is free at once, and the hand is not ended.
    const seen = (await ali.ok(API.getTable, undefined, at(table))).table;
    expect(seen.status).toBe("playing");
    expect(seen.seats.map((seat) => seat.kind)).toEqual([
      "person",
      "empty",
      "person",
      "empty",
      "empty",
    ]);
    expect(first.players[1]).toMatchObject({ name: "Sara", control: "auto" });
    // The server plays the default action for her seat: a bet of 1.
    await vi.waitFor(() => expect(view(table, "Ali").bets[1]).toBe(1));
    await act(table, "Omid", { type: "bet", amount: 1 });
    await act(table, "Ali", { type: "show" });
    // Her turn to show is played for her too.
    await vi.waitFor(() => expect(view(table, "Ali").shown[1]).not.toBeNull());
    await act(table, "Omid", { type: "show" });

    const [row] = await gameRows();
    expect(row).toMatchObject({ status: "finished" });
    const seat = await server.db
      .selectFrom("game_seats")
      .selectAll()
      .where("game_id", "=", row!.id)
      .where("seat", "=", 1)
      .executeTakeFirstOrThrow();
    expect(seat).toMatchObject({ user_id: users.Sara!.id, control: "auto" });
    expect(seat.left_at).not.toBeNull();

    // The next hand is for the two who stayed.
    const second = await nextHand(table, first.id);
    expect(second.players.map((player) => player?.name ?? null)).toEqual([
      "Ali",
      null,
      "Omid",
      null,
      null,
    ]);
  });

  it("goes on with one person when one person is enough for a hand", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    await sara.ok(API.leaveTable, undefined, at(table));
    await act(table, "Ali", { type: "bet", amount: 1 });
    await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
    await act(table, "Ali", { type: "show" });
    await vi.waitFor(() =>
      expect(table.game?.id ?? first.id).not.toBe(first.id),
    );
    expect(table.game!.players.map((player) => player?.name ?? null)).toEqual([
      "Ali",
      null,
      null,
      null,
      null,
    ]);
  });

  it("goes back to waiting when too few people are left for a hand", async () => {
    // The game under "poker" in these tests needs two players.
    const table = await open(ali, { game: "poker", variant: "holdem" });
    expect((await ali.fail(API.startGame, undefined, at(table))).code).toBe(
      "not_enough_players",
    );
    await sara.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    await playRound(table, ["Ali", "Sara"]);
    // Sara leaves between the hands. One person is not enough.
    await sara.ok(API.leaveTable, undefined, at(table));
    await vi.waitFor(async () =>
      expect(
        (await ali.ok(API.getTable, undefined, at(table))).table.status,
      ).toBe("waiting"),
    );
    expect(table.game).toBeNull();
    expect((await gameRows()).map((row) => row.status)).toEqual(["finished"]);
    const [stored] = await server.db
      .selectFrom("tables")
      .select("status")
      .execute();
    expect(stored).toEqual({ status: "waiting" });
    expect(
      (await ali.ok(API.getTable, undefined, at(table))).table.you.canStart,
    ).toBe(false);

    // Omid sits down. Now the host can start again, and keeps his chips.
    await omid.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    expect(table.game!.id).not.toBe(first.id);
    expect(view(table, "Ali").stacks).toEqual([9, 10, null, null, null]);
  });

  describe("seats that must act at the same time", () => {
    it("gives each of them a time limit, even at a table with no timer", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      const before = Date.now();
      await ali.ok(API.startGame, undefined, at(table));
      // Both must bet. Each has a deadline, though the table has no timer.
      const turns = table.game!.turn();
      expect(turns.map((turn) => turn.seat)).toEqual([0, 1]);
      for (const turn of turns) {
        expect(turn.deadline).toBeGreaterThanOrEqual(before + ACT_TOGETHER_MS);
        expect(turn.deadline).toBeLessThan(Date.now() + ACT_TOGETHER_MS + 50);
      }

      // Ali bets. Sara walked away: the server bets for her when her time
      // is up. Ali is not held up for ever.
      await act(table, "Ali", { type: "bet", amount: 3 });
      expect(view(table, "Ali").bets).toEqual([3, null, null, null, null]);
      await vi.waitFor(() => expect(view(table, "Ali").bets[1]).toBe(1));
      expect(Date.now() - before).toBeGreaterThanOrEqual(ACT_TOGETHER_MS);

      // Now they show one after the other. One seat at a time has no
      // limit at a table with no timer.
      expect(table.game!.turn()).toEqual([{ seat: 0, deadline: null }]);
      await new Promise((resolve) => setTimeout(resolve, ACT_TOGETHER_MS * 2));
      expect(view(table, "Ali").phase).toBe("show");
      expect(view(table, "Ali").shown).toEqual([null, null, null, null, null]);
    });

    it("uses the turn timer of the table when it has one", async () => {
      // A turn timer of 1.5 seconds: longer than the limit for acting
      // together. Opened without the form, which allows 5 seconds or more.
      const table = await server.lobby.create(users.Ali!, {
        ...base,
        turnSeconds: 1.5,
      });
      await table.sit(users.Sara!, undefined);
      const before = Date.now();
      await table.start(users.Ali!);
      for (const turn of table.game!.turn()) {
        expect(turn.deadline).toBeGreaterThanOrEqual(before + 1500);
      }
      // After the shorter limit nothing was played for anyone.
      await new Promise((resolve) => setTimeout(resolve, ACT_TOGETHER_MS * 2));
      expect(view(table, "Ali").bets).toEqual([null, null, null, null, null]);
    });
  });

  it("fills the seats with bots at a table that allows them, hand after hand", async () => {
    const table = await open(ali, {
      game: "poker",
      variant: "holdem",
      botsAllowed: true,
    });
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    expect(first.players.map((player) => player?.control)).toEqual([
      "person",
      "bot",
      "bot",
      "bot",
      "bot",
    ]);
    // The bots bet by themselves. Ali bets and shows; the bots show.
    await act(table, "Ali", { type: "bet", amount: 2 });
    await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
    await act(table, "Ali", { type: "show" });
    const second = await nextHand(table, first.id);
    // The bots kept their seats and their chips between the hands.
    expect(second.players.map((player) => player?.control)).toEqual([
      "person",
      "bot",
      "bot",
      "bot",
      "bot",
    ]);
    expect(view(table, "Ali").stacks).toEqual([8, 9, 9, 9, 9]);
    const seen = (await sara.ok(API.getTable, undefined, at(table))).table;
    expect(seen.seats.map((seat) => seat.kind)).toEqual([
      "person",
      "bot",
      "bot",
      "bot",
      "bot",
    ]);
  });

  describe("a restart of the server", () => {
    const restart = async () => {
      await server.stop();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env,
        listen: true,
      });
    };

    it("goes on in the middle of a hand, with what the table carries", async () => {
      const old = await open(ali);
      await sara.ok(API.sitDown, {}, at(old));
      await ali.ok(API.startGame, undefined, at(old));
      const first = old.game!;
      await playRound(old, ["Ali", "Sara"]);
      const second = await nextHand(old, first.id);
      await act(old, "Ali", { type: "bet", amount: 3 });
      const deck = (second.state as { deck: string }).deck;

      await restart();
      const table = server.lobby.get(old.id)!;
      expect(table.game!.id).toBe(second.id);
      expect(view(table, "Ali").bets).toEqual([3, null, null, null, null]);
      expect(view(table, "Ali").stacks).toEqual([9, 8, null, null, null]);
      expect((table.game!.state as { deck: string }).deck).toBe(deck);

      await act(table, "Sara", { type: "bet", amount: 1 });
      await act(table, "Ali", { type: "show" });
      await act(table, "Sara", { type: "show" });
      const third = await nextHand(table, second.id);
      expect(view(table, "Ali").stacks).toEqual([6, 7, null, null, null]);
      expect((third.state as { deck: string }).deck).toBe(`${deck}x`);
    });

    it("starts the next hand when it stopped between two hands", async () => {
      const old = await open(ali);
      await ali.ok(API.startGame, undefined, at(old));
      const first = old.game!;
      await act(old, "Ali", { type: "bet", amount: 2 });
      await act(old, "Ali", { type: "show" });
      // The hand is over and the next one has not started yet.
      expect(old.game).toBeNull();

      await restart();
      const table = server.lobby.get(old.id)!;
      expect(table.status).toBe("playing");
      const second = await nextHand(table, first.id);
      expect(second.seq).toBe(0);
      expect(view(table, "Ali").stacks).toEqual([8, null, null, null, null]);
      expect((await gameRows()).map((row) => row.status)).toEqual([
        "finished",
        "active",
      ]);
    });
  });
});
