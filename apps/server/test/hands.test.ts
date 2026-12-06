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
// Long enough that a test which acts by hand is never late, also on a
// busy machine.
const ACT_TOGETHER_MS = 600;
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
  /** The chips of each seat, as the table tells them. `null`: no player. */
  const chipsAt = async (table: Table) =>
    (await ali.ok(API.getTable, undefined, at(table))).table.seats.map(
      (seat) => (seat.kind === "empty" ? null : seat.chips),
    );
  const sheetOf = async (table: Table) =>
    (await ali.ok(API.getTable, undefined, at(table))).table.sheet!;
  /** A whole round with the bet of each person: `{ Ali: 2, Sara: 3 }`. */
  const round = async (table: Table, bets: Record<string, number>) => {
    const gameId = table.game!.id;
    for (const [name, amount] of Object.entries(bets)) {
      await act(table, name, { type: "bet", amount });
    }
    const inSeatOrder = Object.keys(bets).sort(
      (a, b) =>
        (view(table, a).viewer as number) - (view(table, b).viewer as number),
    );
    for (const name of inSeatOrder) await act(table, name, { type: "show" });
    return gameId;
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

  it("tells when the next hand starts", async () => {
    const table = await open(ali);
    const when = async () =>
      (await ali.ok(API.getTable, undefined, at(table))).table.nextHandAt;
    // No hand is coming while the table waits for the host.
    expect(await when()).toBeNull();
    await ali.ok(API.startGame, undefined, at(table));
    const first = table.game!;
    // And none while a hand is in play.
    expect(await when()).toBeNull();
    await playRound(table, ["Ali"]);
    // Between two hands: the time the next one starts, on the clock of
    // the server. It is the end of the hand and the wait after it.
    const seen = (await ali.ok(API.getTable, undefined, at(table))).table;
    const ended = seen.sheet!.hands.at(-1)!.endedAt;
    expect(seen.nextHandAt! - ended).toBeGreaterThanOrEqual(NEXT_HAND_MS);
    expect(seen.nextHandAt! - ended).toBeLessThan(NEXT_HAND_MS + 150);
    await nextHand(table, first.id);
    expect(Date.now()).toBeGreaterThanOrEqual(seen.nextHandAt! - 20);
    expect(await when()).toBeNull();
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

    // What the table keeps away from everyone: the deck.
    const carry = (await carryOf(table))!;
    expect(carry).toEqual({ deck: deck1, rounds: 1 });
    // The chips stay with the seats, for everyone to see.
    expect(await chipsAt(table)).toEqual([9, 8, null, null, null]);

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
    expect(await chipsAt(table)).toEqual([9, 7, null, null, null]);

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

  it("tells every page who the cards of a hand belong to, also when the seat has a new person", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, { seat: 1 }, at(table));
    await omid.ok(API.sitDown, { seat: 2 }, at(table));
    const aliSocket = connect(table, ali);
    await aliSocket.waitFor((m) => m.type === "table");
    await ali.ok(API.startGame, undefined, at(table));
    const person = (name: string) => ({ id: users[name]!.id, name });
    const playing = (name: string) => ({ user: person(name), left: false });
    const first = await aliSocket.waitFor((m) => m.type === "game");
    expect(first).toMatchObject({
      players: [playing("Ali"), playing("Sara"), playing("Omid"), null, null],
    });

    // Ali and Omid bet at once, within their time. Then the hand waits
    // for Sara, and after her for Ali, who has no limit for showing. So
    // nothing below depends on how fast the test runs.
    await act(table, "Ali", { type: "bet", amount: 1 });
    await act(table, "Omid", { type: "bet", amount: 1 });
    // Sara leaves in the hand. Mina takes her seat at once.
    await sara.ok(API.leaveTable, undefined, at(table));
    const mina = await server.member("Mina");
    await mina.browser.ok(API.sitDown, { seat: 1 }, at(table));
    const expected = [
      playing("Ali"),
      // The cards at game seat 1 are still Sara's, and she has left.
      { user: person("Sara"), left: true },
      playing("Omid"),
      null,
      null,
    ];
    // The page of Ali is told, without any step of the game.
    const told = await aliSocket.waitFor(
      (m) => m.type === "game" && m.players[1]?.left === true,
    );
    expect(told).toMatchObject({
      gameId: table.game!.id,
      events: [],
      players: expected,
    });
    // The seat of the table has Mina. She has no cards in this hand.
    const seats = (await ali.ok(API.getTable, undefined, at(table))).table
      .seats;
    expect(seats[1]).toMatchObject({
      kind: "person",
      user: { id: mina.user.id, name: "Mina" },
    });

    // Every page that is loaded now reads the same: Ali again, Mina, a
    // watcher, and Sara herself.
    const reza = await server.member("Reza");
    for (const [browser, viewer] of [
      [ali, 0],
      [mina.browser, "spectator"],
      [reza.browser, "spectator"],
      [sara, "spectator"],
    ] as const) {
      const socket = connect(table, browser);
      const picture = await socket.waitFor((m) => m.type === "game");
      expect(picture).toMatchObject({
        players: expected,
        view: { viewer },
      });
    }

    // In the next hand Mina plays that seat.
    const firstId = table.game!.id;
    await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
    await act(table, "Ali", { type: "show" });
    await vi.waitFor(() =>
      expect(view(table, "Omid").legalActions).toEqual([{ type: "show" }]),
    );
    await act(table, "Omid", { type: "show" });
    await nextHand(table, firstId);
    const next = await aliSocket.waitFor(
      (m) => m.type === "game" && m.gameId !== firstId,
    );
    expect(next).toMatchObject({
      players: [
        playing("Ali"),
        { user: { id: mina.user.id, name: "Mina" }, left: false },
        playing("Omid"),
        null,
        null,
      ],
    });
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
    // The page sees at the seats why: one player. No other reason.
    const waiting = (await ali.ok(API.getTable, undefined, at(table))).table;
    expect(waiting.you.canStart).toBe(false);
    expect(waiting.stopped).toBeNull();
    expect(waiting.nextHandAt).toBeNull();

    // Omid sits down. Now the host can start again, and keeps his chips.
    await omid.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    expect(table.game!.id).not.toBe(first.id);
    expect(view(table, "Ali").stacks).toEqual([9, 10, null, null, null]);
  });

  it("goes back to waiting when the next hand cannot be started, and says so", async () => {
    const table = await open(ali);
    await sara.ok(API.sitDown, {}, at(table));
    await ali.ok(API.startGame, undefined, at(table));
    const errors: string[] = [];
    server.ctx.log.error = (message) => errors.push(message);
    const info = async (who: Client) =>
      (await who.ok(API.getTable, undefined, at(table))).table;
    const tableRow = () =>
      server.db.selectFrom("tables").select("status").executeTakeFirstOrThrow();

    // The start of the second hand breaks, for a fault of the server.
    const start = vi.spyOn(table.entry, "start");
    start.mockImplementationOnce(() => {
      throw new Error("no cards today");
    });
    await round(table, { Ali: 1, Sara: 1 });
    await vi.waitFor(() => expect(table.status).toBe("waiting"));
    // Not stuck "in play" with no hand: the table waits, and says why.
    expect(table.game).toBeNull();
    expect(await tableRow()).toEqual({ status: "waiting" });
    expect(await info(sara)).toMatchObject({
      status: "waiting",
      nextHandAt: null,
      stopped: { why: "failed", seats: [] },
      you: { canStart: false },
    });
    expect((await info(ali)).you.canStart).toBe(true);
    expect(errors).toEqual([
      expect.stringMatching(/Could not start the next hand.*no cards today/),
    ]);

    // The host tries, and it breaks once more: the reason stays.
    start.mockImplementationOnce(() => {
      throw new Error("still no cards");
    });
    const reply = await ali.fail(API.startGame, undefined, at(table));
    expect(reply).toEqual({ status: 500, code: "internal" });
    expect((await info(sara)).stopped).toEqual({ why: "failed", seats: [] });
    expect(await tableRow()).toEqual({ status: "waiting" });

    // The next try works. The reason is gone, and the hands go on.
    await ali.ok(API.startGame, undefined, at(table));
    expect(await info(sara)).toMatchObject({
      status: "playing",
      stopped: null,
    });
    const second = await round(table, { Ali: 1, Sara: 1 });
    await nextHand(table, second);
    expect((await gameRows()).map((row) => row.status)).toEqual([
      "finished",
      "finished",
      "active",
    ]);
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

      // Now they show one after the other. One seat at a time has the
      // long time of a table with no timer: Sara waits for Ali. The
      // clock of the new turn starts when the step is saved, a moment
      // after the bet shows.
      await vi.waitFor(() =>
        expect(table.game!.turn()).toEqual([
          { seat: 0, deadline: expect.any(Number) },
        ]),
      );
      const [turn] = table.game!.turn();
      expect(turn!.seat).toBe(0);
      expect(turn!.deadline).toBeGreaterThan(Date.now() + 250_000);
      await new Promise((resolve) => setTimeout(resolve, ACT_TOGETHER_MS * 2));
      expect(view(table, "Ali").phase).toBe("show");
      expect(view(table, "Ali").shown).toEqual([null, null, null, null, null]);
    });

    it("gives a person with no other person in the hand all the time they want", async () => {
      // Alone at a table of 21: nobody waits for Ali.
      const alone = await open(ali);
      await ali.ok(API.startGame, undefined, at(alone));
      expect(alone.game!.turn()).toEqual([{ seat: 0, deadline: null }]);
      await act(alone, "Ali", { type: "bet", amount: 1 });
      expect(view(alone, "Ali").phase).toBe("show");
      expect(alone.game!.turn()).toEqual([{ seat: 0, deadline: null }]);
      await ali.ok(API.leaveTable, undefined, at(alone));

      // With a bot only, at poker: the same, when his turn comes.
      const withBot = await open(ali, {
        game: "poker",
        variant: "holdem",
        botsAllowed: true,
      });
      await ali.ok(API.addBot, {}, at(withBot));
      await ali.ok(API.startGame, undefined, at(withBot));
      await act(withBot, "Ali", { type: "bet", amount: 1 });
      await vi.waitFor(() => expect(view(withBot, "Ali").phase).toBe("show"));
      expect(withBot.game!.turn()).toEqual([{ seat: 0, deadline: null }]);
    });

    it("takes the action of each of them, though the others moved the game on", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const run = table.game!;
      // All three saw step 0 and bet. The bets arrive one after another.
      const bet = (name: string, amount: number, seq: number) =>
        table.act(users[name]!.id, run.id, seq, { type: "bet", amount });
      await bet("Ali", 1, 0);
      await bet("Sara", 2, 0);
      expect(run.seq).toBe(2);
      // A seat cannot act twice on the same turn. An answer to an old
      // step is late. With the newest step the game itself says no.
      for (const seq of [0, 1]) {
        await expect(bet("Sara", 3, seq)).rejects.toMatchObject({
          code: "stale_action",
        });
      }
      await expect(bet("Sara", 3, 2)).rejects.toMatchObject({
        code: "illegal_action",
      });
      // A step that does not exist yet is refused.
      await expect(bet("Omid", 3, 3)).rejects.toMatchObject({
        code: "stale_action",
      });
      await bet("Omid", 3, 0);
      expect(view(table, "Ali").bets).toEqual([1, 2, 3, null, null]);

      // Now they show one by one. Ali's turn began at step 3: an answer
      // to an older step is late.
      const show = (name: string, seq: number) =>
        table.act(users[name]!.id, run.id, seq, { type: "show" });
      await expect(show("Ali", 2)).rejects.toMatchObject({
        code: "stale_action",
      });
      await show("Ali", 3);
      await expect(show("Sara", 3)).rejects.toMatchObject({
        code: "stale_action",
      });
      await show("Sara", 4);
    });

    it("refuses a late action after the clock played for the seat", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const run = table.game!;
      await act(table, "Ali", { type: "bet", amount: 3 });
      // Sara does nothing: the server bets 1 for her when her time is up.
      await vi.waitFor(() => expect(view(table, "Ali").bets[1]).toBe(1));
      await expect(
        table.act(users.Sara!.id, run.id, 0, { type: "bet", amount: 3 }),
      ).rejects.toMatchObject({ code: "stale_action" });
      // Ali shows. Then it is her turn to show: her old bet is late.
      await act(table, "Ali", { type: "show" });
      await expect(
        table.act(users.Sara!.id, run.id, 1, { type: "bet", amount: 3 }),
      ).rejects.toMatchObject({ code: "stale_action" });
      expect(view(table, "Ali").bets).toEqual([3, 1, null, null, null]);
    });

    it("says for each of them if the server acted because the time ran out", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      const socket = connect(table, ali);
      await socket.waitFor((m) => m.type === "table");
      await ali.ok(API.startGame, undefined, at(table));
      // All three must bet at the same time. Ali bets himself. Omid
      // leaves the table: the server bets for his seat at once. Sara
      // does nothing: the server bets for her when the limit is over.
      await act(table, "Ali", { type: "bet", amount: 2 });
      await omid.ok(API.leaveTable, undefined, at(table));
      await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
      // They show one by one, with no limit: Ali, then Sara, by hand.
      await act(table, "Ali", { type: "show" });
      await act(table, "Sara", { type: "show" });
      await socket.waitFor((m) => m.type === "gameOver");

      const steps = socket.messages.flatMap((m) => {
        if (m.type !== "game" || m.events.length === 0) return [];
        const [event] = m.events as { type: string; seat: number }[];
        return [
          {
            what: `${event!.type} ${event!.seat}`,
            timedOut: m.timedOut,
            left: m.players.map((player) => player?.left ?? null),
          },
        ];
      });
      const gone = [false, false, true, null, null];
      expect(steps).toEqual([
        {
          what: "bet 0",
          timedOut: [],
          left: [false, false, false, null, null],
        },
        // The seat of a player who left: the game plays for it. That is
        // no timeout: `left` says why.
        { what: "bet 2", timedOut: [], left: gone },
        // Sara is at the table and did not bet in time.
        { what: "bet 1", timedOut: [1], left: gone },
        { what: "shown 0", timedOut: [], left: gone },
        { what: "shown 1", timedOut: [], left: gone },
        { what: "shown 2", timedOut: [], left: gone },
      ]);
      // Every picture without a step has no timeout in it.
      for (const message of socket.messages) {
        if (message.type === "game" && message.events.length === 0) {
          expect(message.timedOut).toEqual([]);
        }
      }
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

  describe("chips and the score sheet", () => {
    const line = (
      name: string | null,
      seat: number | null,
      buyIns: number,
      boughtIn: number,
      chips: number | null,
      leftWith: number,
    ) => ({
      user: name === null ? null : { id: users[name]!.id, name },
      seat,
      buyIns,
      boughtIn,
      chips,
      leftWith,
      net: leftWith + (chips ?? 0) - boughtIn,
    });

    it("gives chips to a person who sits down, and shows them at the seat", async () => {
      const table = await open(ali);
      const seen = (await sara.ok(API.sitDown, { seat: 2 }, at(table))).table;
      expect(seen.seats.map((seat) => seat.kind)).toEqual([
        "person",
        "empty",
        "person",
        "empty",
        "empty",
      ]);
      expect(await chipsAt(table)).toEqual([10, null, 10, null, null]);
      // The sheet before the first hand: who is there, with what.
      expect(seen.sheet).toEqual({
        players: [line("Ali", 0, 1, 10, 10, 0), line("Sara", 2, 1, 10, 10, 0)],
        hands: [],
      });
      const rows = await server.db
        .selectFrom("table_seats")
        .select(["seat", "chips", "buy_ins", "bought_in"])
        .where("table_id", "=", table.id)
        .orderBy("seat")
        .execute();
      expect(rows).toEqual([
        { seat: 0, chips: 10, buy_ins: 1, bought_in: 10 },
        { seat: 2, chips: 10, buy_ins: 1, bought_in: 10 },
      ]);
      // A table of a game with no chips has no chips and no sheet.
      await sara.ok(API.leaveTable, undefined, at(table));
      await ali.ok(API.leaveTable, undefined, at(table));
      const match = (await ali.ok(API.createTable, { ...base, game: "spades" }))
        .table;
      expect(match.sheet).toBeNull();
      expect(match.seats[0]).toMatchObject({ kind: "person", chips: null });
    });

    it("writes each hand on the sheet, with what each player won or lost", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = await round(table, { Ali: 2, Sara: 3 });
      expect(await chipsAt(table)).toEqual([8, 7, null, null, null]);
      const second = await nextHand(table, first);
      // During a hand the seats show the chips from before it.
      await act(table, "Ali", { type: "bet", amount: 1 });
      expect(await chipsAt(table)).toEqual([8, 7, null, null, null]);
      await act(table, "Sara", { type: "bet", amount: 1 });
      await act(table, "Ali", { type: "show" });
      await act(table, "Sara", { type: "show" });

      const sheet = await sheetOf(table);
      expect(sheet.players).toEqual([
        line("Ali", 0, 1, 10, 7, 0),
        line("Sara", 1, 1, 10, 6, 0),
      ]);
      const result = (name: string, seat: number, net: number) => ({
        seat,
        user: { id: users[name]!.id, name },
        net,
      });
      expect(sheet.hands).toMatchObject([
        {
          number: 1,
          gameId: first,
          results: [result("Ali", 0, -2), result("Sara", 1, -3)],
          // What the game itself says about the hand.
          summary: { bets: [2, 3, null, null, null] },
        },
        {
          number: 2,
          gameId: second.id,
          results: [result("Ali", 0, -1), result("Sara", 1, -1)],
        },
      ]);
      expect(sheet.hands[0]!.endedAt).toBeGreaterThan(0);
    });

    it("keeps only the last ten hands, and still counts them all", async () => {
      const table = await open(ali);
      await ali.ok(API.startGame, undefined, at(table));
      // Twelve hands. Ali buys in again when his chips are gone.
      for (let hand = 1; hand <= 12; hand++) {
        const before = table.game!.id;
        await round(table, { Ali: 1 });
        if (hand === 10) {
          await vi.waitFor(() => expect(table.status).toBe("waiting"));
          await ali.ok(API.buyIn, undefined, at(table));
          await ali.ok(API.startGame, undefined, at(table));
        } else if (hand < 12) {
          await nextHand(table, before);
        }
      }
      const sheet = await sheetOf(table);
      expect(sheet.hands.map((hand) => hand.number)).toEqual([
        3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
      ]);
      expect(sheet.players).toEqual([line("Ali", 0, 2, 20, 8, 0)]);
    });

    it("lets a person with no chips sit out, and buy in again", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      // Sara loses all her chips in four hands.
      let last = "";
      for (const amount of [3, 3, 3, 1]) {
        last = await round(table, { Ali: 1, Sara: amount });
        if (amount !== 1) await nextHand(table, last);
      }
      expect(await chipsAt(table)).toEqual([6, 0, null, null, null]);
      // Only she may buy in again.
      expect((await ali.fail(API.buyIn, undefined, at(table))).code).toBe(
        "bad_request",
      );
      expect((await omid.fail(API.buyIn, undefined, at(table))).code).toBe(
        "not_seated",
      );

      // The next hand is dealt without her. She keeps her seat.
      const fifth = await nextHand(table, last);
      expect(fifth.players.map((player) => player?.name ?? null)).toEqual([
        "Ali",
        null,
        null,
        null,
        null,
      ]);
      expect(view(table, "Sara").viewer).toBe("spectator");
      const again = (await sara.ok(API.buyIn, undefined, at(table))).table;
      expect(again.seats[1]).toMatchObject({ kind: "person", chips: 10 });
      expect(again.sheet!.players[1]).toEqual(line("Sara", 1, 2, 20, 10, 0));
      expect((await sara.fail(API.buyIn, undefined, at(table))).code).toBe(
        "bad_request",
      );
      // She is not in the hand in play. She plays the one after.
      expect(view(table, "Sara").viewer).toBe("spectator");
      await round(table, { Ali: 1 });
      const sixth = await nextHand(table, fifth.id);
      expect(sixth.players.map((player) => player?.name ?? null)).toEqual([
        "Ali",
        "Sara",
        null,
        null,
        null,
      ]);
      expect(view(table, "Sara").stacks).toEqual([5, 10, null, null, null]);
      const [row] = await server.db
        .selectFrom("table_seats")
        .select(["chips", "buy_ins", "bought_in"])
        .where("table_id", "=", table.id)
        .where("seat", "=", 1)
        .execute();
      expect(row).toEqual({ chips: 10, buy_ins: 2, bought_in: 20 });
    });

    it("refuses to buy in at a table of a game with no chips", async () => {
      const match = await open(ali, { game: "spades" });
      expect((await ali.fail(API.buyIn, undefined, at(match))).code).toBe(
        "bad_request",
      );
    });

    it("keeps a person who left on the sheet, and adds a new stay to the old one", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = await round(table, { Ali: 1, Sara: 3 });
      // Sara leaves between two hands, with 7 chips.
      await sara.ok(API.leaveTable, undefined, at(table));
      expect((await sheetOf(table)).players).toEqual([
        line("Ali", 0, 1, 10, 9, 0),
        line("Sara", null, 1, 10, null, 7),
      ]);
      // The table tells her that she left. No hand of hers was in play.
      const youOf = async (who: Client) =>
        (await who.ok(API.getTable, undefined, at(table))).table.you;
      expect((await youOf(sara)).left).toEqual({
        at: expect.any(Number),
        why: "left",
        gameId: null,
      });
      expect((await youOf(ali)).left).toBeNull();
      // She comes back, to another seat, and buys in anew.
      await sara.ok(API.sitDown, { seat: 4 }, at(table));
      expect((await youOf(sara)).left).toBeNull();
      expect((await sheetOf(table)).players).toEqual([
        line("Ali", 0, 1, 10, 9, 0),
        line("Sara", 4, 2, 20, 10, 7),
      ]);
      const second = await nextHand(table, first);
      await round(table, { Ali: 1, Sara: 2 });
      expect((await sheetOf(table)).players[1]).toEqual(
        line("Sara", 4, 2, 20, 8, 7),
      );
      expect(second.players[4]!.name).toBe("Sara");
    });

    it("pays a person who left in a hand when that hand is over", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = table.game!.id;
      await act(table, "Sara", { type: "bet", amount: 3 });
      await sara.ok(API.leaveTable, undefined, at(table));

      // Her seat is free, and her chips are still in the hand.
      expect(await chipsAt(table)).toEqual([10, null, 10, null, null]);
      // The table tells her in which hand she left.
      expect(
        (await sara.ok(API.getTable, undefined, at(table))).table.you.left,
      ).toMatchObject({ why: "left", gameId: first });
      expect((await sheetOf(table)).players).toEqual([
        line("Ali", 0, 1, 10, 10, 0),
        line("Omid", 2, 1, 10, 10, 0),
        line("Sara", null, 1, 10, 10, 0),
      ]);
      // She cannot sit down again before the hand is over. Others can.
      const seen = (await sara.ok(API.getTable, undefined, at(table))).table;
      expect(seen.you.canSit).toBe(false);
      expect(await sara.fail(API.sitDown, {}, at(table))).toEqual({
        status: 409,
        code: "game_in_progress",
      });
      const mina = await server.member("Mina");
      await mina.browser.ok(API.sitDown, { seat: 1 }, at(table));

      await act(table, "Ali", { type: "bet", amount: 1 });
      await act(table, "Omid", { type: "bet", amount: 1 });
      await act(table, "Ali", { type: "show" });
      // The server shows for Sara's seat, then Omid shows.
      await vi.waitFor(() =>
        expect(view(table, "Omid").legalActions).toEqual([{ type: "show" }]),
      );
      await act(table, "Omid", { type: "show" });

      // The hand is over: she left with 7. Mina has her own chips.
      const sheet = await sheetOf(table);
      expect(sheet.players).toHaveLength(4);
      expect(sheet.players).toEqual(
        expect.arrayContaining([
          line("Ali", 0, 1, 10, 9, 0),
          {
            ...line(null, 1, 1, 10, 10, 0),
            user: { id: mina.user.id, name: "Mina" },
          },
          line("Omid", 2, 1, 10, 9, 0),
          line("Sara", null, 1, 10, null, 7),
        ]),
      );
      expect(sheet.hands[0]!.results.map((r) => [r.seat, r.net])).toEqual([
        [0, -1],
        [1, -3],
        [2, -1],
      ]);
      expect(await chipsAt(table)).toEqual([9, 10, 9, null, null]);
      // Now she may sit down again.
      await nextHand(table, first);
      await sara.ok(API.sitDown, {}, at(table));
      expect((await sheetOf(table)).players).toContainEqual(
        line("Sara", 3, 2, 20, 10, 7),
      );
    });

    it("gives the bots chips, and shows all of them as one line", async () => {
      const table = await open(ali, {
        game: "poker",
        variant: "holdem",
        botsAllowed: true,
      });
      await ali.ok(API.addBot, { seat: 1 }, at(table));
      await ali.ok(API.addBot, { seat: 2 }, at(table));
      expect(await chipsAt(table)).toEqual([10, 10, 10, null, null]);
      expect((await sheetOf(table)).players).toEqual([
        line("Ali", 0, 1, 10, 10, 0),
        line(null, null, 2, 20, 20, 0),
      ]);
      await ali.ok(API.startGame, undefined, at(table));
      // The bots of this game bet 1. One bot is taken off in the hand.
      await vi.waitFor(() =>
        expect(view(table, "Ali").bets).toEqual([null, 1, 1, null, null]),
      );
      await ali.ok(API.removeBot, undefined, { ...at(table), seat: "2" });
      expect((await sheetOf(table)).players[1]).toEqual(
        line(null, null, 2, 20, 20, 0),
      );
      await round(table, { Ali: 2 });
      // After the hand: one bot has 9 chips, the other left with 9.
      await vi.waitFor(async () =>
        expect(await chipsAt(table)).toEqual([8, 9, null, null, null]),
      );
      expect((await sheetOf(table)).players).toEqual([
        line("Ali", 0, 1, 10, 8, 0),
        line(null, null, 2, 20, 9, 9),
      ]);
      // A bot that is taken off between two hands takes its chips too.
      await ali.ok(API.removeBot, undefined, { ...at(table), seat: "1" });
      expect((await sheetOf(table)).players[1]).toEqual(
        line(null, null, 2, 20, null, 18),
      );
    });

    it("sends a bot away when it has no chips left", async () => {
      const table = await open(ali, {
        game: "poker",
        variant: "holdem",
        botsAllowed: true,
      });
      await ali.ok(API.addBot, { seat: 3 }, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      // The bot bets 1 in every hand: after ten hands it has nothing.
      for (let hand = 1; hand <= 10; hand++) {
        const before = table.game!.id;
        await vi.waitFor(() => expect(view(table, "Ali").bets[3]).toBe(1));
        await act(table, "Ali", { type: "bet", amount: 1 });
        await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
        await act(table, "Ali", { type: "show" });
        if (hand < 10) await nextHand(table, before);
      }
      await vi.waitFor(() => expect(table.status).toBe("waiting"));
      expect(await chipsAt(table)).toEqual([0, null, null, null, null]);
      expect((await sheetOf(table)).players).toEqual([
        line("Ali", 0, 1, 10, 0, 0),
        line(null, null, 1, 10, null, 0),
      ]);
      expect(
        await server.db
          .selectFrom("table_seats")
          .select("kind")
          .where("table_id", "=", table.id)
          .execute(),
      ).toEqual([{ kind: "person" }]);
    });

    it("keeps the chips and the sheet over a restart, and closes the sheet with the table", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = await round(table, { Ali: 1, Sara: 2, Omid: 3 });
      await omid.ok(API.leaveTable, undefined, at(table));
      await nextHand(table, first);
      // Sara leaves in the second hand, after her bet.
      await act(table, "Sara", { type: "bet", amount: 3 });
      await sara.ok(API.leaveTable, undefined, at(table));
      const before = await sheetOf(table);
      expect(before.players).toEqual([
        line("Ali", 0, 1, 10, 9, 0),
        line("Omid", null, 1, 10, null, 7),
        line("Sara", null, 1, 10, 8, 0),
      ]);
      await server.stop();

      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env,
        listen: true,
      });
      const aliAgain = server.client();
      aliAgain.cookie = ali.cookie;
      const seen = (await aliAgain.ok(API.getTable, undefined, at(table)))
        .table;
      expect(seen.sheet).toEqual(before);
      expect(seen.seats[0]).toMatchObject({ kind: "person", chips: 9 });

      // Ali leaves too: the table closes in the middle of the hand. The
      // hand does not count: everyone has what they had before it.
      await aliAgain.ok(API.leaveTable, undefined, at(table));
      const row = await server.db
        .selectFrom("tables")
        .select(["status", "sheet"])
        .where("id", "=", table.id)
        .executeTakeFirstOrThrow();
      expect(row.status).toBe("closed");
      const stored = JSON.parse(row.sheet!) as {
        gone: { user: { name: string }; leftWith: number }[];
        leaving: unknown[];
      };
      expect(stored.leaving).toEqual([]);
      expect(
        stored.gone
          .map((one) => [one.user.name, one.leftWith])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ).toEqual([
        ["Ali", 9],
        ["Omid", 7],
        ["Sara", 8],
      ]);
    });
  });

  describe("bots at a table of hands", () => {
    const pokerTable = (changes: Partial<CreateTableRequest> = {}) =>
      open(ali, {
        game: "poker",
        variant: "holdem",
        botsAllowed: true,
        ...changes,
      });
    const kinds = async (table: Table) =>
      (await sara.ok(API.getTable, undefined, at(table))).table.seats.map(
        (seat) => seat.kind,
      );
    const controls = (table: Table) =>
      table.game!.players.map((player) => player?.control ?? null);

    it("seats a bot only when the host says so, and keeps it hand after hand", async () => {
      const table = await pokerTable();
      // No bot sits down by itself: one person is not enough for a hand.
      expect((await ali.fail(API.startGame, undefined, at(table))).code).toBe(
        "not_enough_players",
      );
      expect(await kinds(table)).toEqual([
        "person",
        "empty",
        "empty",
        "empty",
        "empty",
      ]);

      // The first free seat, and a seat by its number.
      await ali.ok(API.addBot, {}, at(table));
      const seen = (await ali.ok(API.addBot, { seat: 3 }, at(table))).table;
      expect(seen.seats.map((seat) => seat.kind)).toEqual([
        "person",
        "bot",
        "empty",
        "bot",
        "empty",
      ]);
      expect((await ali.fail(API.addBot, { seat: 3 }, at(table))).code).toBe(
        "seat_taken",
      );
      expect((await ali.fail(API.addBot, { seat: 0 }, at(table))).code).toBe(
        "seat_taken",
      );
      expect((await ali.fail(API.addBot, { seat: 5 }, at(table))).code).toBe(
        "bad_request",
      );

      await ali.ok(API.startGame, undefined, at(table));
      const first = table.game!;
      expect(controls(table)).toEqual(["person", "bot", null, "bot", null]);
      // The bots bet by themselves. Ali bets and shows; the bots show.
      await act(table, "Ali", { type: "bet", amount: 2 });
      await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
      await act(table, "Ali", { type: "show" });
      await nextHand(table, first.id);
      // The same bots, with their chips, and no new ones.
      expect(controls(table)).toEqual(["person", "bot", null, "bot", null]);
      expect(view(table, "Ali").stacks).toEqual([8, 9, null, 9, null]);
      expect(await kinds(table)).toEqual([
        "person",
        "bot",
        "empty",
        "bot",
        "empty",
      ]);
    });

    it("lets only the host seat bots, and only where bots are allowed", async () => {
      const table = await pokerTable();
      await sara.ok(API.sitDown, {}, at(table));
      expect(await sara.fail(API.addBot, {}, at(table))).toEqual({
        status: 403,
        code: "forbidden",
      });
      await ali.ok(API.addBot, { seat: 4 }, at(table));
      expect(
        await sara.fail(API.removeBot, undefined, { ...at(table), seat: "4" }),
      ).toEqual({ status: 403, code: "forbidden" });
      expect(
        (await ali.fail(API.removeBot, undefined, { ...at(table), seat: "2" }))
          .code,
      ).toBe("bad_request");
      expect(
        (await ali.fail(API.removeBot, undefined, { ...at(table), seat: "x" }))
          .code,
      ).toBe("bad_request");
      await ali.ok(API.removeBot, undefined, { ...at(table), seat: "4" });
      expect((await kinds(table))[4]).toBe("empty");
      await sara.ok(API.leaveTable, undefined, at(table));
      await ali.ok(API.leaveTable, undefined, at(table));

      // A table that allows no bots, and a game that has none.
      const noBots = await pokerTable({ botsAllowed: false });
      expect(await ali.fail(API.addBot, {}, at(noBots))).toEqual({
        status: 403,
        code: "forbidden",
      });
      await ali.ok(API.leaveTable, undefined, at(noBots));
      const twentyOne = await open(ali);
      expect((await ali.fail(API.addBot, {}, at(twentyOne))).code).toBe(
        "forbidden",
      );
      await ali.ok(API.leaveTable, undefined, at(twentyOne));

      // In a match the bots sit down by themselves: nobody seats them.
      const match = await open(ali, {
        game: "spades",
        botsAllowed: true,
        stake: 0,
      });
      expect(await ali.fail(API.addBot, {}, at(match))).toEqual({
        status: 400,
        code: "bad_request",
      });
      await expect(match.addBot(users.Ali!, undefined)).rejects.toThrow(
        "by themselves",
      );
    });

    it("makes a bot give up its seat to a person when no other seat is free", async () => {
      const table = await pokerTable();
      for (let i = 0; i < 3; i++) await ali.ok(API.addBot, {}, at(table));
      // A seat is free: the bots keep theirs.
      expect((await sara.fail(API.sitDown, { seat: 2 }, at(table))).code).toBe(
        "seat_taken",
      );
      await ali.ok(API.addBot, {}, at(table));
      expect((await ali.fail(API.addBot, {}, at(table))).code).toBe(
        "table_full",
      );
      // Now the table is full of bots. Sara may sit, and Ali's seat stays his.
      const before = (await sara.ok(API.getTable, undefined, at(table))).table;
      expect(before.you.canSit).toBe(true);
      expect((await sara.fail(API.sitDown, { seat: 0 }, at(table))).code).toBe(
        "seat_taken",
      );
      const seated = (await sara.ok(API.sitDown, { seat: 2 }, at(table))).table;
      expect(seated.you.seat).toBe(2);
      // With no seat named, the first bot goes.
      const third = (await omid.ok(API.sitDown, {}, at(table))).table;
      expect(third.you.seat).toBe(1);
      expect(third.seats.map((seat) => seat.kind)).toEqual([
        "person",
        "person",
        "person",
        "bot",
        "bot",
      ]);
      const rows = await server.db
        .selectFrom("table_seats")
        .select(["seat", "kind"])
        .where("table_id", "=", table.id)
        .orderBy("seat")
        .execute();
      expect(rows.map((row) => row.kind)).toEqual([
        "person",
        "person",
        "person",
        "bot",
        "bot",
      ]);
    });

    it("plays a hand to its end for a bot that gave up its seat in it", async () => {
      const table = await pokerTable();
      for (let i = 0; i < 4; i++) await ali.ok(API.addBot, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = table.game!;
      // The bots have bet. Ali has not, so the hand waits for him.
      await vi.waitFor(() =>
        expect(view(table, "Ali").bets.slice(1)).toEqual([1, 1, 1, 1]),
      );
      await sara.ok(API.sitDown, { seat: 3 }, at(table));
      // Sara has the seat. The hand goes on without her, with nobody on
      // the seat of the bot: its turns are played by default.
      expect(controls(table)).toEqual(["person", "bot", "bot", "auto", "bot"]);
      expect(view(table, "Sara").viewer).toBe("spectator");
      const [left] = await server.db
        .selectFrom("game_seats")
        .select(["control", "left_at"])
        .where("game_id", "=", first.id)
        .where("seat", "=", 3)
        .execute();
      expect(left!.control).toBe("auto");
      expect(left!.left_at).not.toBeNull();

      await act(table, "Ali", { type: "bet", amount: 1 });
      await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
      await act(table, "Ali", { type: "show" });
      await nextHand(table, first.id);
      // In the next hand Sara plays that seat.
      expect(controls(table)).toEqual([
        "person",
        "bot",
        "bot",
        "person",
        "bot",
      ]);
      expect(view(table, "Sara").viewer).toBe(3);
    });

    it("gives no bot the seat of a person who leaves during a hand", async () => {
      const table = await pokerTable();
      await sara.ok(API.sitDown, { seat: 1 }, at(table));
      await ali.ok(API.addBot, { seat: 2 }, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = table.game!;
      await sara.ok(API.leaveTable, undefined, at(table));
      expect(await kinds(table)).toEqual([
        "person",
        "empty",
        "bot",
        "empty",
        "empty",
      ]);
      expect(controls(table)).toEqual(["person", "auto", "bot", null, null]);
      await act(table, "Ali", { type: "bet", amount: 1 });
      await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
      await act(table, "Ali", { type: "show" });
      // The next hand: Ali and the bot of the host.
      await nextHand(table, first.id);
      expect(controls(table)).toEqual(["person", null, "bot", null, null]);
    });

    it("keeps the bots when the table goes back to waiting", async () => {
      const table = await pokerTable();
      await ali.ok(API.addBot, { seat: 2 }, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      // The host takes the bot off in the hand. One player is too few
      // for the next hand.
      await ali.ok(API.removeBot, undefined, { ...at(table), seat: "2" });
      await ali.ok(API.addBot, { seat: 4 }, at(table));
      await ali.ok(API.removeBot, undefined, { ...at(table), seat: "4" });
      await act(table, "Ali", { type: "bet", amount: 1 });
      await vi.waitFor(() => expect(view(table, "Ali").phase).toBe("show"));
      await act(table, "Ali", { type: "show" });
      await vi.waitFor(() => expect(table.status).toBe("waiting"));
      await ali.ok(API.addBot, { seat: 1 }, at(table));
      expect(await kinds(table)).toEqual([
        "person",
        "bot",
        "empty",
        "empty",
        "empty",
      ]);
      // And it starts again with that bot.
      await ali.ok(API.startGame, undefined, at(table));
      expect(controls(table)).toEqual(["person", "bot", null, null, null]);
    });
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
