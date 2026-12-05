import { API, CLOSE_CODES, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRow } from "../src/db/schema.ts";
import type { Connection } from "../src/tables/connection.ts";
import type { Table } from "../src/tables/table.ts";
import type { TokenView } from "./helpers/fake-game.ts";
import { testGames } from "./helpers/games.ts";
import { type Client, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const base: CreateTableRequest = {
  game: "spades",
  variant: null,
  name: "Test table",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 500,
  options: {},
};

describe("a game at a table", () => {
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let users: Record<string, UserRow>;

  beforeEach(async () => {
    server = await startTestServer({
      games: testGames(),
      env: { BOT_DELAY_MS: "0" },
    });
    ali = await server.admin();
    sara = (await server.member("Sara")).browser;
    omid = (await server.member("Omid")).browser;
    const rows = await server.db.selectFrom("users").selectAll().execute();
    users = Object.fromEntries(rows.map((row) => [row.name, row]));
  });
  afterEach(() => server.close());

  const open = async (
    who: Client,
    changes: Partial<CreateTableRequest> = {},
  ) => {
    const { table } = await who.ok(API.createTable, { ...base, ...changes });
    return server.lobby.get(table.id)!;
  };
  const at = (table: Table) => ({ tableId: table.id });
  const info = async (who: Client, table: Table) =>
    (await who.ok(API.getTable, undefined, at(table))).table;
  const view = (table: Table, name: string | null) =>
    table.game!.view(name === null ? null : users[name]!.id) as TokenView;
  /** Play the first (or last) legal action of a person. */
  const play = (
    table: Table,
    name: string,
    pick: "first" | "last" = "first",
  ) => {
    const legal = view(table, name).legalActions;
    return table.act(
      users[name]!.id,
      table.game!.id,
      table.game!.seq,
      pick === "first" ? legal[0] : legal.at(-1),
    );
  };
  const gameRows = () =>
    server.db.selectFrom("games").selectAll().orderBy("started_at").execute();
  const kinds = (table: { seats: { kind: string }[] }) =>
    table.seats.map((seat) => seat.kind);

  describe("starting", () => {
    it("needs enough players, or bots to fill the seats", async () => {
      const table = await open(ali, { botsAllowed: false });
      expect((await info(ali, table)).you.canStart).toBe(false);
      expect(await ali.fail(API.startGame, undefined, at(table))).toEqual({
        status: 409,
        code: "not_enough_players",
      });
      await sara.ok(API.sitDown, {}, at(table));
      expect((await info(ali, table)).you.canStart).toBe(false);
      await omid.ok(API.sitDown, {}, at(table));
      expect((await info(ali, table)).you.canStart).toBe(true);
      await ali.ok(API.startGame, undefined, at(table));
      expect((await info(ali, table)).status).toBe("playing");
    });

    it("has as many seats as the host chose, and needs all of them", async () => {
      // This game is for 2 or 3 players. With no number it has 3 seats.
      const three = await open(ali, { game: "charbarg", botsAllowed: false });
      expect((await info(ali, three)).seats).toHaveLength(3);
      await sara.ok(API.sitDown, {}, at(three));
      // Two people could play this game, but the table is for three.
      expect((await info(ali, three)).you.canStart).toBe(false);
      expect((await ali.fail(API.startGame, undefined, at(three))).code).toBe(
        "not_enough_players",
      );
      await sara.ok(API.leaveTable, undefined, at(three));
      await ali.ok(API.leaveTable, undefined, at(three));

      const two = await open(ali, {
        game: "charbarg",
        botsAllowed: false,
        seats: 2,
      });
      expect((await info(ali, two)).seats).toHaveLength(2);
      await sara.ok(API.sitDown, {}, at(two));
      expect((await omid.fail(API.sitDown, {}, at(two))).code).toBe(
        "table_full",
      );
      await ali.ok(API.startGame, undefined, at(two));
      expect(two.game!.seatMap).toEqual([0, 1]);
      expect(view(two, "Sara").viewer).toBe(1);
      expect(view(two, "Sara").counts).toHaveLength(2);
    });

    it("refuses a number of seats that the game cannot have", async () => {
      // The form is checked for the real game: Charbarg has 2 to 4 seats.
      for (const seats of [1, 5]) {
        expect(
          (
            await ali.fail(API.createTable, {
              ...base,
              game: "charbarg",
              seats,
            })
          ).code,
        ).toBe("bad_request");
      }
      // The server checks against the game it hosts. Here that game has
      // 2 or 3 seats, so 4 is refused too, with words that say why.
      const reply = await ali.raw(API.createTable, {
        ...base,
        game: "charbarg",
        seats: 4,
      });
      expect(reply.statusCode).toBe(400);
      expect(reply.json().error.message).toBe(
        "A table of this game has 2 to 3 seats",
      );
      expect(
        await server.db.selectFrom("tables").selectAll().execute(),
      ).toEqual([]);
    });

    it("lets the host start, and others only when the host is not seated", async () => {
      const table = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      expect((await info(sara, table)).you.canStart).toBe(false);
      expect(await sara.fail(API.startGame, undefined, at(table))).toEqual({
        status: 403,
        code: "forbidden",
      });
      const mina = (await server.member("Mina")).browser;
      expect((await mina.fail(API.startGame, undefined, at(table))).code).toBe(
        "not_seated",
      );
      expect(
        (await server.client().fail(API.startGame, undefined, at(table))).code,
      ).toBe("unauthorized");

      // The host leaves. Now anyone seated may start, once the seat is filled.
      await ali.ok(API.leaveTable, undefined, at(table));
      await mina.ok(API.sitDown, {}, at(table));
      expect((await info(sara, table)).you.canStart).toBe(true);
      await sara.ok(API.startGame, undefined, at(table));
    });

    it("fills the empty seats with bots when bots are allowed", async () => {
      const table = await open(ali);
      expect((await info(ali, table)).you.canStart).toBe(true);
      await ali.ok(API.startGame, undefined, at(table));
      const seen = await info(sara, table);
      expect(seen.status).toBe("playing");
      expect(seen.seats).toEqual([
        expect.objectContaining({ kind: "person" }),
        { kind: "bot", standsInFor: null, chips: null },
        { kind: "bot", standsInFor: null, chips: null },
      ]);
      // Nobody joins a match in play, and it cannot be started twice.
      expect(seen.you.canSit).toBe(false);
      expect(await sara.fail(API.sitDown, {}, at(table))).toEqual({
        status: 409,
        code: "game_in_progress",
      });
      expect((await ali.fail(API.startGame, undefined, at(table))).code).toBe(
        "game_in_progress",
      );
    });

    it("gives every game its own secret seed", async () => {
      const first = await open(ali);
      await ali.ok(API.startGame, undefined, at(first));
      const second = await open(sara);
      await sara.ok(API.startGame, undefined, at(second));
      const [one, two] = await gameRows();
      expect(one!.seed).toMatch(/^[0-9a-f]{64}$/);
      expect(two!.seed).not.toBe(one!.seed);
      // The seed stays in the database. No view holds it.
      for (const name of ["Ali", "Sara", null]) {
        expect(JSON.stringify(view(first, name))).not.toContain(one!.seed);
      }
      expect(JSON.stringify(await info(ali, first))).not.toContain(one!.seed);
    });
  });

  describe("playing", () => {
    let table: Table;
    beforeEach(async () => {
      // Three people, no bots: Ali is game seat 0, Sara 1, Omid 2.
      table = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
    });

    it("gives each person their own hand and nobody else's", async () => {
      const hands = {
        Ali: view(table, "Ali").hand,
        Sara: view(table, "Sara").hand,
        Omid: view(table, "Omid").hand,
      };
      expect(hands.Ali).toHaveLength(2);
      for (const [name, hand] of Object.entries(hands)) {
        expect(view(table, name).viewer).toBe(
          ["Ali", "Sara", "Omid"].indexOf(name),
        );
        for (const [other, theirs] of Object.entries(hands)) {
          if (other === name) continue;
          for (const token of theirs) {
            expect(JSON.stringify(view(table, name))).not.toContain(token);
          }
        }
        expect(hand.every((token) => token.startsWith("tok-"))).toBe(true);
      }
      // Someone who does not play sees no hand at all.
      await server.member("Mina");
      const mina = (
        await server.db
          .selectFrom("users")
          .selectAll()
          .where("name", "=", "Mina")
          .executeTakeFirstOrThrow()
      ).id;
      for (const watcher of [mina, null]) {
        const seen = table.game!.view(watcher) as TokenView;
        expect(seen.viewer).toBe("spectator");
        expect(seen.hand).toEqual([]);
        expect(seen.legalActions).toEqual([]);
        expect(JSON.stringify(seen)).not.toContain("tok-");
      }
    });

    it("plays a legal action and saves the game after every step", async () => {
      const token = view(table, "Ali").hand[0]!;
      await play(table, "Ali");
      expect(table.game!.seq).toBe(1);
      // The played token is public now.
      expect(view(table, "Omid").played).toEqual([{ seat: 0, token }]);
      expect(table.game!.turn()).toEqual([
        { seat: 1, deadline: expect.any(Number) },
      ]);

      const [row] = await gameRows();
      expect(row).toMatchObject({ status: "active", seq: 1, result: null });
      expect(JSON.parse(row!.state!).played).toEqual([{ seat: 0, token }]);
    });

    it("refuses what the rules do not allow", async () => {
      const game = table.game!;
      const aliToken = view(table, "Ali").hand[0]!;
      const saraToken = view(table, "Sara").hand[0]!;
      const act = (
        name: string,
        action: unknown,
        seq = game.seq,
        id = game.id,
      ) =>
        table.act(users[name]!.id, id, seq, action).then(
          () => "ok",
          (error: { code?: string }) => error.code,
        );

      // Not your turn.
      expect(await act("Sara", { type: "play", token: saraToken })).toBe(
        "illegal_action",
      );
      // Your turn, but a token you do not hold, or a broken action.
      expect(await act("Ali", { type: "play", token: saraToken })).toBe(
        "illegal_action",
      );
      for (const broken of [null, undefined, "play", {}, { type: "fold" }]) {
        expect(await act("Ali", broken)).toBe("illegal_action");
      }
      // An answer to a step that is over, or to another game.
      expect(await act("Ali", { type: "play", token: aliToken }, 7)).toBe(
        "stale_action",
      );
      expect(
        await act("Ali", { type: "play", token: aliToken }, 0, "another-game"),
      ).toBe("stale_action");
      // A person who does not play in this game.
      await server.member("Mina");
      const mina = await server.db
        .selectFrom("users")
        .selectAll()
        .where("name", "=", "Mina")
        .executeTakeFirstOrThrow();
      users.Mina = mina;
      expect(await act("Mina", { type: "play", token: aliToken })).toBe(
        "illegal_action",
      );

      // Nothing of that changed the game.
      expect(game.seq).toBe(0);
      expect(view(table, null).played).toEqual([]);
      expect(await act("Ali", { type: "play", token: aliToken })).toBe("ok");
      // The same answer a second time is too late.
      expect(await act("Ali", { type: "play", token: aliToken }, 0)).toBe(
        "stale_action",
      );
    });

    it("records the game when it is played to the end", async () => {
      for (let round = 0; round < 2; round++) {
        for (const name of ["Ali", "Sara", "Omid"]) await play(table, name);
      }
      expect(table.game).toBeNull();
      const seen = await info(ali, table);
      expect(seen.status).toBe("waiting");
      expect(seen.you.canStart).toBe(true);

      const [row] = await gameRows();
      expect(row).toMatchObject({
        table_id: table.id,
        game: "spades",
        stake: 500,
        status: "finished",
        end_reason: "finished",
        seq: 6,
        // The hidden state is not kept.
        state: null,
      });
      expect(JSON.parse(row!.result!)).toEqual({ lastSeat: 2, plays: 6 });
      expect(row!.ended_at).not.toBeNull();
      const seats = await server.db
        .selectFrom("game_seats")
        .selectAll()
        .where("game_id", "=", row!.id)
        .orderBy("seat")
        .execute();
      expect(seats).toEqual(
        ["Ali", "Sara", "Omid"].map((name, seat) => ({
          game_id: row!.id,
          seat,
          table_seat: seat,
          user_id: users[name]!.id,
          name,
          control: "person",
          left_at: null,
        })),
      );

      // A new game at the same table is a new record.
      await ali.ok(API.startGame, undefined, at(table));
      expect(table.game!.seq).toBe(0);
      expect((await gameRows()).map((r) => r.status)).toEqual([
        "finished",
        "active",
      ]);
    });
  });

  describe("bots and the clock", () => {
    /**
     * A table of three people with a turn timer of a part of a second.
     * The protocol allows 5 seconds or more, and every reply is checked
     * against the protocol. So this table is opened and filled without
     * the HTTP calls, which would refuse to send it.
     */
    const quickTable = async (turnSeconds: number) => {
      const table = await server.lobby.create(users.Ali!, {
        ...base,
        botsAllowed: false,
        turnSeconds,
      });
      await table.sit(users.Sara!, undefined);
      await table.sit(users.Omid!, undefined);
      return table;
    };

    it("lets bots play by themselves, with the bot of the game", async () => {
      const table = await open(ali);
      await ali.ok(API.startGame, undefined, at(table));
      const botHands = JSON.parse((await gameRows())[0]!.state!)
        .hands as string[][];
      await play(table, "Ali");
      // The two bots play without anyone asking, and the turn comes back.
      await vi.waitFor(() =>
        expect(table.game!.turn()).toEqual([
          { seat: 0, deadline: expect.any(Number) },
        ]),
      );
      // This bot plays its last token. The default action would play the first.
      expect(view(table, "Ali").played.slice(1)).toEqual([
        { seat: 1, token: botHands[1]!.at(-1) },
        { seat: 2, token: botHands[2]!.at(-1) },
      ]);
      await play(table, "Ali");
      await vi.waitFor(() => expect(table.game).toBeNull());

      const [row] = await gameRows();
      expect(row).toMatchObject({ status: "finished", seq: 6 });
      const seats = await server.db
        .selectFrom("game_seats")
        .select(["seat", "user_id", "name", "control"])
        .where("game_id", "=", row!.id)
        .orderBy("seat")
        .execute();
      expect(seats).toEqual([
        { seat: 0, user_id: users.Ali!.id, name: "Ali", control: "person" },
        { seat: 1, user_id: null, name: "Bot", control: "bot" },
        { seat: 2, user_id: null, name: "Bot", control: "bot" },
      ]);
      // After the game the bots are gone and the seats are free again.
      expect(kinds(await info(sara, table))).toEqual([
        "person",
        "empty",
        "empty",
      ]);
      await sara.ok(API.sitDown, {}, at(table));
    });

    it("plays the default action for a bot of a game that has no bot", async () => {
      const table = await open(ali, { game: "charbarg" });
      await ali.ok(API.startGame, undefined, at(table));
      const hands = JSON.parse((await gameRows())[0]!.state!)
        .hands as string[][];
      await play(table, "Ali");
      await vi.waitFor(() => expect(view(table, "Ali").played).toHaveLength(3));
      expect(view(table, "Ali").played.slice(1)).toEqual([
        { seat: 1, token: hands[1]![0] },
        { seat: 2, token: hands[2]![0] },
      ]);
    });

    it("plays the default action when a bot chooses what the rules do not allow", async () => {
      const warnings: string[] = [];
      server.ctx.log.warn = (message) => warnings.push(message);
      const table = await open(ali, { game: "shelem" });
      await ali.ok(API.startGame, undefined, at(table));
      const hands = JSON.parse((await gameRows())[0]!.state!)
        .hands as string[][];
      await play(table, "Ali");
      // The broken bots do not stop the game: each seat plays its first
      // token, which is the default action.
      await vi.waitFor(() => expect(view(table, "Ali").played).toHaveLength(3));
      expect(view(table, "Ali").played.slice(1)).toEqual([
        { seat: 1, token: hands[1]![0] },
        { seat: 2, token: hands[2]![0] },
      ]);
      await play(table, "Ali");
      await vi.waitFor(() => expect(table.game).toBeNull());
      expect((await gameRows())[0]).toMatchObject({
        status: "finished",
        seq: 6,
      });
      // The fault of the bot is written to the log, once per move.
      expect(warnings).toHaveLength(4);
      expect(warnings[0]).toContain("not allowed");
    });

    it("plays the default action when the turn timer runs out", async () => {
      const table = await quickTable(0.3);
      const before = Date.now();
      await table.start(users.Ali!);
      const first = view(table, "Ali").hand[0]!;

      // The clock of the seat that must act is known.
      const [turn] = table.game!.turn();
      expect(turn!.seat).toBe(0);
      expect(turn!.deadline).toBeGreaterThanOrEqual(before + 300);
      expect(turn!.deadline).toBeLessThan(Date.now() + 400);

      // Nobody does anything. The server plays for each seat in turn.
      await vi.waitFor(
        () => expect(view(table, null).played.length).toBeGreaterThanOrEqual(2),
        { timeout: 5000 },
      );
      expect(view(table, null).played[0]).toEqual({ seat: 0, token: first });
      expect(Date.now() - before).toBeGreaterThanOrEqual(600);
      // The game runs to its end by the clock alone.
      await vi.waitFor(() => expect(table.game).toBeNull(), { timeout: 5000 });
      expect((await gameRows())[0]).toMatchObject({
        status: "finished",
        seq: 6,
      });
    });

    it("says in the step when the server played because a turn timer ran out", async () => {
      // Long enough that a person who plays at once is never late, also
      // on a busy machine.
      const table = await quickTable(0.6);
      // A page of a watcher, with no socket: it gets what a socket gets.
      const mina = (await server.member("Mina")).user;
      const [watcher] = await server.db
        .selectFrom("users")
        .selectAll()
        .where("id", "=", mina.id)
        .execute();
      const steps: { seq: number; seat: number; timedOut: number[] }[] = [];
      const pictures: number[][] = [];
      const page = (): Connection => ({
        user: watcher!,
        send(message) {
          if (message.type !== "game") return;
          const [event] = message.events as { seat: number }[];
          if (event === undefined) pictures.push(message.timedOut);
          else if (message.seq > 0) {
            steps.push({
              seq: message.seq,
              seat: event.seat,
              timedOut: message.timedOut,
            });
          }
        },
        close() {},
      });
      await table.connect(page());
      await table.start(users.Ali!);

      // Ali plays himself, at once. Sara lets her time run out. Omid
      // plays himself. Then all three let the time run out.
      await play(table, "Ali");
      await vi.waitFor(() => expect(steps).toHaveLength(2), { timeout: 3000 });
      await play(table, "Omid");
      await vi.waitFor(() => expect(table.game).toBeNull(), { timeout: 5000 });
      expect(steps).toEqual([
        { seq: 1, seat: 0, timedOut: [] },
        { seq: 2, seat: 1, timedOut: [1] },
        { seq: 3, seat: 2, timedOut: [] },
        { seq: 4, seat: 0, timedOut: [0] },
        { seq: 5, seat: 1, timedOut: [1] },
        { seq: 6, seat: 2, timedOut: [2] },
      ]);
      // The start of the game is no step of a clock.
      expect(pictures).toEqual([[]]);
    });

    it("does not call the move of a bot, or of the server for a player who left, a timeout", async () => {
      const table = await server.lobby.create(users.Ali!, {
        ...base,
        botsAllowed: true,
        turnSeconds: 0.3,
      });
      await table.sit(users.Sara!, undefined);
      const got: { seat: number; timedOut: number[]; left: boolean[] }[] = [];
      const [me] = await server.db
        .selectFrom("users")
        .selectAll()
        .where("id", "=", users.Ali!.id)
        .execute();
      await table.connect({
        user: me!,
        send(message) {
          if (message.type !== "game" || message.seq === 0) return;
          const [event] = message.events as { seat: number }[];
          if (event === undefined) return;
          got.push({
            seat: event.seat,
            timedOut: message.timedOut,
            left: message.players.map((player) => player!.left),
          });
        },
        close() {},
      });
      // Ali, Sara and a bot. Sara leaves at once: a bot stands in.
      await table.start(users.Ali!);
      await table.leave(users.Sara!.id);
      await vi.waitFor(() => expect(got).toHaveLength(3), { timeout: 3000 });
      expect(got).toEqual([
        // Ali did nothing: his time ran out.
        { seat: 0, timedOut: [0], left: [false, true, false] },
        // The bot that stands in for Sara, and the bot of the table: a
        // bot plays. Nobody ran out of time.
        { seat: 1, timedOut: [], left: [false, true, false] },
        { seat: 2, timedOut: [], left: [false, true, false] },
      ]);
    });

    it("stops the clock of a person who plays in time", async () => {
      const table = await quickTable(0.4);
      await table.start(users.Ali!);
      const second = view(table, "Ali").hand[1]!;
      // Ali plays his second token. The clock would have played the first.
      await play(table, "Ali", "last");
      await vi.waitFor(() => expect(table.game).toBeNull(), { timeout: 8000 });
      const played = JSON.parse((await gameRows())[0]!.result!);
      expect(played.plays).toBe(6);
      const steps = await server.db.selectFrom("games").select("seq").execute();
      expect(steps).toEqual([{ seq: 6 }]);
      expect(second.startsWith("tok-0-")).toBe(true);
    });

    it("gives a turn a long time at a table with no timer, but not for ever", async () => {
      // The site tells the page how long: the setting IDLE_TURN_SECONDS.
      expect((await sara.ok(API.getSite)).idleTurnSeconds).toBe(300);
      const table = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      const before = server.ctx.now();
      await ali.ok(API.startGame, undefined, at(table));
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(table.game!.seq).toBe(0);
      const [turn] = table.game!.turn();
      expect(turn!.seat).toBe(0);
      expect(turn!.deadline).toBeGreaterThanOrEqual(before + 300_000);
      expect(turn!.deadline).toBeLessThanOrEqual(server.ctx.now() + 300_000);
    });

    it("plays for a person who never plays at a table with no timer, so the others need not leave", async () => {
      // The same table on a server where the long time is short.
      await server.stop();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { BOT_DELAY_MS: "0", IDLE_TURN_SECONDS: "0.5" },
      });
      // Two people, no bots, no timer: with nothing to end a turn, the
      // one who waits could only leave, and would owe the stake.
      const table = await server.lobby.create(users.Ali!, {
        ...base,
        game: "charbarg",
        botsAllowed: false,
        turnSeconds: null,
        stake: 1000,
        seats: 2,
      });
      await table.sit(users.Sara!, undefined);
      const steps: { seq: number; seat: number; timedOut: number[] }[] = [];
      await table.connect({
        user: users.Omid!,
        send(message) {
          if (message.type !== "game" || message.seq === 0) return;
          const [event] = message.events as { seat: number }[];
          const { seq, timedOut } = message;
          if (event) steps.push({ seq, seat: event.seat, timedOut });
        },
        close() {},
      });
      const before = Date.now();
      await table.start(users.Ali!);
      expect(table.game!.turn()[0]!.deadline).toBeGreaterThanOrEqual(
        before + 500,
      );

      // Ali never plays. Sara plays each time the turn comes to her.
      const gameId = table.game!.id;
      for (const seq of [1, 3]) {
        await vi.waitFor(() => expect(table.game?.seq).toBe(seq), {
          timeout: 5000,
        });
        await play(table, "Sara");
      }
      await vi.waitFor(() => expect(table.game).toBeNull(), { timeout: 5000 });
      expect(Date.now() - before).toBeGreaterThanOrEqual(1000);
      // The page is told which steps the game made for him.
      expect(steps.slice(0, 4)).toEqual([
        { seq: 1, seat: 0, timedOut: [0] },
        { seq: 2, seat: 1, timedOut: [] },
        { seq: 3, seat: 0, timedOut: [0] },
        { seq: 4, seat: 1, timedOut: [] },
      ]);
      // The match was played to its end. Nobody left it.
      const [row] = await gameRows();
      expect(row).toMatchObject({ id: gameId, status: "finished" });
      expect(row!.end_reason).toBe("finished");
    });
  });

  describe("leaving while a game is in play", () => {
    it("lets a bot take over, and gives the seat back to the person", async () => {
      const table = await open(ali);
      await sara.ok(API.sitDown, { seat: 1 }, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      // Ali plays. It is Sara's turn, and she leaves.
      await play(table, "Ali");
      const saraHand = view(table, "Sara").hand;
      await sara.ok(API.leaveTable, undefined, at(table));

      const seen = await info(omid, table);
      expect(seen.status).toBe("playing");
      expect(seen.seats[1]).toEqual({
        kind: "bot",
        standsInFor: { id: users.Sara!.id, name: "Sara" },
        chips: null,
      });
      // Only Sara may take that seat.
      expect(seen.you.canSit).toBe(false);
      expect((await omid.fail(API.sitDown, { seat: 1 }, at(table))).code).toBe(
        "game_in_progress",
      );
      // The bot plays for her, and the turn comes back to Ali.
      await vi.waitFor(() => expect(view(table, "Ali").played).toHaveLength(3));
      expect(view(table, "Ali").played[1]).toEqual({
        seat: 1,
        token: saraHand.at(-1),
      });
      // While a bot plays for her, she sees the game like a watcher.
      expect(view(table, "Sara").viewer).toBe("spectator");
      expect(view(table, "Sara").hand).toEqual([]);

      // She comes back: the same seat, her own hand again.
      const back = (await sara.ok(API.getTable, undefined, at(table))).table;
      expect(back.you).toMatchObject({ seat: null, canSit: true });
      // Her page reads why a bot plays for her: she left, in this game.
      expect(back.you.left).toEqual({
        at: expect.any(Number),
        why: "left",
        gameId: table.game!.id,
      });
      // That is told to her alone.
      expect((await info(ali, table)).you.left).toBeNull();
      expect((await info(omid, table)).you.left).toBeNull();
      const leaversOf = async () =>
        (
          await server.db
            .selectFrom("tables")
            .select("leavers")
            .executeTakeFirstOrThrow()
        ).leavers;
      expect(JSON.parse((await leaversOf())!)).toEqual({
        [users.Sara!.id]: back.you.left,
      });
      const seated = await sara.ok(API.sitDown, { seat: 2 }, at(table));
      // She sits again: that story is over.
      expect(seated.table.you.left).toBeNull();
      expect(await leaversOf()).toBeNull();
      expect(seated.table.you.seat).toBe(1);
      expect(seated.table.seats[1]).toMatchObject({ kind: "person" });
      expect(view(table, "Sara").viewer).toBe(1);
      expect(view(table, "Sara").hand).toEqual([saraHand[0]]);

      // The game goes on with her playing, to the end.
      await play(table, "Ali");
      await play(table, "Sara");
      await vi.waitFor(() => expect(table.game).toBeNull());
      const [row] = await gameRows();
      expect(row).toMatchObject({ status: "finished", seq: 6 });
      const seat = await server.db
        .selectFrom("game_seats")
        .selectAll()
        .where("game_id", "=", row!.id)
        .where("seat", "=", 1)
        .executeTakeFirstOrThrow();
      expect(seat).toMatchObject({
        user_id: users.Sara!.id,
        control: "person",
        left_at: null,
      });
    });

    it("ends a match when a player leaves and bots are not allowed", async () => {
      const table = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      await play(table, "Ali");
      await omid.ok(API.leaveTable, undefined, at(table));

      expect(table.game).toBeNull();
      const seen = await info(ali, table);
      expect(seen.status).toBe("waiting");
      expect(kinds(seen)).toEqual(["person", "person", "empty"]);
      const [row] = await gameRows();
      expect(row).toMatchObject({
        status: "abandoned",
        end_reason: "player_left",
        result: null,
        state: null,
        seq: 1,
      });
      // The record still says who sat where, and who left.
      const seats = await server.db
        .selectFrom("game_seats")
        .select(["seat", "user_id", "control", "left_at"])
        .where("game_id", "=", row!.id)
        .orderBy("seat")
        .execute();
      expect(seats.map((s) => s.user_id)).toEqual(
        ["Ali", "Sara", "Omid"].map((name) => users[name]!.id),
      );
      expect(seats.map((s) => [s.control, s.left_at])).toEqual([
        ["person", null],
        ["person", null],
        ["auto", row!.ended_at],
      ]);
      // Omid comes back to the table. No game is in play, and no message
      // tells him of the end. The table tells him what happened: he left,
      // and in which game, so his page can ask how that game ended.
      const his = (await info(omid, table)).you;
      expect(his).toMatchObject({ seat: null, canSit: true });
      expect(his.left).toEqual({
        at: row!.ended_at,
        why: "left",
        gameId: row!.id,
      });
      expect((await info(sara, table)).you.left).toBeNull();
      expect(row!.ended_at).toBeGreaterThan(0);
      // Omid is free to sit somewhere else.
      const other = await open(omid);
      expect(other.seatOf(users.Omid!.id)).toBe(0);
    });

    it("closes the table when the last person leaves a game with bots", async () => {
      const table = await open(ali);
      await ali.ok(API.startGame, undefined, at(table));
      await ali.ok(API.leaveTable, undefined, at(table));
      expect((await sara.ok(API.listTables)).tables).toEqual([]);
      const [row] = await gameRows();
      expect(row).toMatchObject({
        status: "abandoned",
        end_reason: "table_closed",
        state: null,
      });
      // The record says that Ali left. The bots did not.
      const seats = await server.db
        .selectFrom("game_seats")
        .select(["control", "left_at"])
        .where("game_id", "=", row!.id)
        .orderBy("seat")
        .execute();
      expect(seats).toEqual([
        { control: "auto", left_at: row!.ended_at },
        { control: "bot", left_at: null },
        { control: "bot", left_at: null },
      ]);
      const [stored] = await server.db
        .selectFrom("tables")
        .selectAll()
        .execute();
      expect(stored).toMatchObject({ status: "closed" });
      // No clock of the closed game plays on.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect((await gameRows())[0]!.seq).toBe(0);
    });
  });

  describe("a match that every person left", () => {
    /** What a page that watches gets, in order. */
    const watch = async (table: Table) => {
      const got: string[] = [];
      let closed: number | null = null;
      const page: Connection = {
        user: users.Omid!,
        send(message) {
          if (message.type === "gameOver") got.push(`over ${message.reason}`);
          if (message.type === "table") got.push(message.table.status);
        },
        close: (code) => void (closed = code),
      };
      await table.connect(page);
      return { got, page, closed: () => closed };
    };
    const seatRows = (gameId: string) =>
      server.db
        .selectFrom("game_seats")
        .select(["user_id", "control", "left_at"])
        .where("game_id", "=", gameId)
        .orderBy("seat")
        .execute();
    /** Bots that wait a minute, on the same data. */
    const slowBots = async () => {
      await server.stop();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { BOT_DELAY_MS: "60000" },
      });
    };
    /** Ali and Sara at a table with a stake, and a bot on the third seat. */
    const twoPeople = async () => {
      const table = await server.lobby.create(users.Ali!, {
        ...base,
        botsAllowed: true,
        stake: 1000,
      });
      await table.sit(users.Sara!, 1);
      return table;
    };

    it("lets the bots play it to the end for them, records the result, and closes the table then", async () => {
      const table = await twoPeople();
      const page = await watch(table);
      await table.start(users.Ali!);
      const gameId = table.game!.id;
      await play(table, "Ali");
      // Sara leaves: a bot plays for her. Then Ali, the last person,
      // leaves too. Before, this closed the table and the match counted
      // for nobody: the one who was losing got away.
      await table.leave(users.Sara!.id);
      await table.leave(users.Ali!.id);
      await vi.waitFor(() => expect(table.status).toBe("closed"));

      const [row] = await gameRows();
      expect(row).toMatchObject({
        id: gameId,
        status: "finished",
        end_reason: "finished",
        seq: 6,
        state: null,
      });
      expect(JSON.parse(row!.result!)).toMatchObject({ plays: 6 });
      // The record says whose seats they were, and that both left.
      expect(await seatRows(gameId)).toEqual([
        { user_id: users.Ali!.id, control: "bot", left_at: expect.any(Number) },
        {
          user_id: users.Sara!.id,
          control: "bot",
          left_at: expect.any(Number),
        },
        { user_id: null, control: "bot", left_at: null },
      ]);
      // The table is gone, for the lobby and in the database.
      expect((await omid.ok(API.listTables)).tables).toEqual([]);
      expect(server.lobby.seatedAt(users.Ali!.id)).toBeUndefined();
      const [stored] = await server.db
        .selectFrom("tables")
        .selectAll()
        .execute();
      expect(stored).toMatchObject({ status: "closed" });
      expect(
        await server.db.selectFrom("table_seats").selectAll().execute(),
      ).toEqual([]);
      // A page that watched: the end of the match, then the table as
      // closed, and never as waiting in between.
      expect(page.got.slice(page.got.indexOf("over finished"))).toEqual([
        "over finished",
        "closed",
      ]);
      expect(page.closed()).toBe(CLOSE_CODES.tableClosed);
    });

    it("plays it with no waits when nobody looks, and at the pace of people when someone does", async () => {
      await slowBots();
      // Someone watches: the bots take their time, a minute a move.
      const watched = await twoPeople();
      await watch(watched);
      await watched.start(users.Ali!);
      await watched.leave(users.Sara!.id);
      await watched.leave(users.Ali!.id);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(watched.status).toBe("playing");
      expect(watched.game!.seq).toBe(0);

      // Nobody watches: the same match is over at once.
      const alone = await twoPeople();
      await alone.start(users.Ali!);
      await alone.leave(users.Sara!.id);
      await alone.leave(users.Ali!.id);
      await vi.waitFor(() => expect(alone.status).toBe("closed"), {
        timeout: 5000,
      });
      const rows = await gameRows();
      expect(rows.find((row) => row.table_id === alone.id)).toMatchObject({
        status: "finished",
        seq: 6,
      });
    });

    it("shows a person who comes back that a bot plays for them, and gives the seat back", async () => {
      await slowBots();
      // The same logins, at the new server.
      [ali, sara, omid] = [ali, sara, omid].map((old) => {
        const browser = server.client();
        browser.cookie = old.cookie;
        return browser;
      }) as [Client, Client, Client];
      const table = await twoPeople();
      await watch(table);
      await table.start(users.Ali!);
      const gameId = table.game!.id;
      await table.leave(users.Sara!.id);
      await table.leave(users.Ali!.id);

      // The table is still there, in play, with a bot on every seat.
      const seen = await info(ali, table);
      expect(seen.status).toBe("playing");
      expect(seen.seats).toEqual([
        {
          kind: "bot",
          standsInFor: { id: users.Ali!.id, name: "Ali" },
          chips: null,
        },
        {
          kind: "bot",
          standsInFor: { id: users.Sara!.id, name: "Sara" },
          chips: null,
        },
        { kind: "bot", standsInFor: null, chips: null },
      ]);
      // His page reads that he left this match, and that he may sit.
      expect(seen.you).toMatchObject({
        seat: null,
        canSit: true,
        left: { why: "left", gameId },
      });
      expect((await info(sara, table)).you.left).toMatchObject({ gameId });
      // Nobody else may take a seat of this match.
      expect((await omid.fail(API.sitDown, {}, at(table))).code).toBe(
        "game_in_progress",
      );

      // He takes his seat back and plays on. With a person at the table
      // it does not close when the match is over.
      const back = await ali.ok(API.sitDown, {}, at(table));
      expect(back.table.you).toMatchObject({ seat: 0, left: null });
      expect(view(table, "Ali").viewer).toBe(0);
      expect(table.game!.seatOf(users.Ali!.id)).toBe(0);
      expect((await seatRows(gameId))[0]).toEqual({
        user_id: users.Ali!.id,
        control: "person",
        left_at: null,
      });
    });

    it("goes on after a restart of the server, to the end and the closed table", async () => {
      await slowBots();
      const table = await twoPeople();
      await watch(table);
      await table.start(users.Ali!);
      const gameId = table.game!.id;
      await table.leave(users.Sara!.id);
      await table.leave(users.Ali!.id);
      expect(table.status).toBe("playing");

      // The server stops while the bots play for the two.
      await slowBots();
      await vi.waitFor(
        async () =>
          expect((await gameRows())[0]).toMatchObject({
            id: gameId,
            status: "finished",
            end_reason: "finished",
          }),
        { timeout: 5000 },
      );
      await vi.waitFor(() =>
        expect(server.lobby.get(table.id)).toBeUndefined(),
      );
      const [stored] = await server.db
        .selectFrom("tables")
        .selectAll()
        .execute();
      expect(stored).toMatchObject({ status: "closed" });
    });
  });

  describe("one clock for one turn", () => {
    /**
     * Ali and Sara at a table of three with bots and a turn timer of
     * five minutes, on a server whose bots wait an hour before they
     * play. So no clock of the game runs out by itself here, however
     * slow the machine is: the test moves the clock of the server.
     */
    const slowBots = async () => {
      await server.stop();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { BOT_DELAY_MS: "3600000" },
      });
      const table = await server.lobby.create(users.Ali!, {
        ...base,
        botsAllowed: true,
        turnSeconds: 300,
      });
      await table.sit(users.Sara!, 1);
      // What a page gets: each step, and if a clock made it.
      const steps: { seq: number; seat: number; timedOut: number[] }[] = [];
      await table.connect({
        user: users.Omid!,
        send(message) {
          if (message.type !== "game") return;
          const [event] = message.events as { seat: number }[];
          if (event === undefined) return;
          const { seq, timedOut } = message;
          steps.push({ seq, seat: event.seat, timedOut });
        },
        close() {},
      });
      await table.start(users.Ali!);
      return { table, steps };
    };
    const leaveAndSit = async (table: Table, name: string) => {
      await table.leave(users[name]!.id);
      // A bot has the seat now. Its clock is not shown.
      const seat = table.game!.turn()[0]!.seat;
      expect(table.game!.turn()).toEqual([{ seat, deadline: null }]);
      await table.sit(users[name]!, undefined);
    };

    it("gives a person who takes the seat back the time that was left, and no new turn", async () => {
      const { table, steps } = await slowBots();
      const [turn] = table.game!.turn();
      const ends = turn!.deadline!;
      expect(turn!.seat).toBe(0);
      expect(ends - server.ctx.now()).toBeGreaterThan(250_000);

      // Five times: leave before the time is up, and sit down again.
      for (let round = 0; round < 5; round++) {
        server.advance(20_000);
        await leaveAndSit(table, "Ali");
        // The turn ends when it always did.
        expect(table.game!.turn()).toEqual([{ seat: 0, deadline: ends }]);
      }
      expect(table.game!.seq).toBe(0);
      expect(steps).toEqual([]);

      // A moment before the end he does it once more. What is left runs
      // out by itself, and the game plays for him.
      server.advance(ends - server.ctx.now() - 150);
      await leaveAndSit(table, "Ali");
      await vi.waitFor(
        () => expect(steps).toEqual([{ seq: 1, seat: 0, timedOut: [0] }]),
        { timeout: 5000 },
      );
      expect(server.ctx.now()).toBeGreaterThanOrEqual(ends);
    });

    it("plays at once for a person who takes the seat back after the time of the turn", async () => {
      const { table, steps } = await slowBots();
      const first = view(table, "Ali").hand[0]!;
      const ends = table.game!.turn()[0]!.deadline!;
      await table.leave(users.Ali!.id);
      // The bot would play in an hour. The five minutes of the turn pass.
      server.advance(301_000);
      expect(server.ctx.now()).toBeGreaterThan(ends);
      expect(table.game!.seq).toBe(0);

      // He comes back too late for this turn. The game does not wait
      // for a clock that the next leave could stop: it plays here, and
      // says that his time ran out.
      await table.sit(users.Ali!, undefined);
      expect(steps).toEqual([{ seq: 1, seat: 0, timedOut: [0] }]);
      expect(view(table, null).played).toEqual([{ seat: 0, token: first }]);
      // He has the seat, and the next turn is Sara's, with a whole clock.
      expect(view(table, "Ali").viewer).toBe(0);
      const [next] = table.game!.turn();
      expect(next!.seat).toBe(1);
      expect(next!.deadline! - server.ctx.now()).toBeGreaterThan(250_000);

      // Leaving and sitting again and again cannot hold a turn open
      // either: each time after the end plays at once.
      server.advance(301_000);
      await leaveAndSit(table, "Sara");
      expect(steps.at(-1)).toEqual({ seq: 2, seat: 1, timedOut: [1] });
    });

    it("does not start the time of a turn anew when a bot got the turn first", async () => {
      const { table, steps } = await slowBots();
      // Sara leaves before her turn. Ali plays: the turn comes to her
      // seat while the bot has it.
      await table.leave(users.Sara!.id);
      await play(table, "Ali");
      const began = server.ctx.now();
      server.advance(200_000);
      await table.sit(users.Sara!, undefined);
      // She gets what is left of the five minutes of that turn.
      const [turn] = table.game!.turn();
      expect(turn!.seat).toBe(1);
      expect(turn!.deadline).toBeGreaterThanOrEqual(began + 299_000);
      expect(turn!.deadline).toBeLessThanOrEqual(began + 301_000);
      expect(steps.map((step) => step.seq)).toEqual([1]);
    });
  });

  describe("a restart of the server", () => {
    /** Stop the server and start a new one on the same data. */
    const restart = async (env: Record<string, string> = {}) => {
      await server.stop();
      server = await startTestServer({
        database: server.database,
        games: testGames(),
        env: { BOT_DELAY_MS: "0", ...env },
      });
    };

    it("goes on with a game from the last step, with the same hidden hands", async () => {
      const old = await open(ali, { botsAllowed: false });
      await sara.ok(API.sitDown, {}, at(old));
      await omid.ok(API.sitDown, {}, at(old));
      await ali.ok(API.startGame, undefined, at(old));
      await play(old, "Ali");
      await play(old, "Sara");
      const before = {
        gameId: old.game!.id,
        hands: ["Ali", "Sara", "Omid"].map((name) => view(old, name).hand),
        played: view(old, null).played,
      };
      expect(before.played).toHaveLength(2);

      await restart();
      const table = server.lobby.get(old.id)!;
      expect(table).not.toBe(old);
      expect(table.status).toBe("playing");
      expect(table.game!.id).toBe(before.gameId);
      expect(table.game!.seq).toBe(2);
      // Everyone holds what they held, and it is Omid's turn as it was.
      expect(
        ["Ali", "Sara", "Omid"].map((name) => view(table, name).hand),
      ).toEqual(before.hands);
      expect(view(table, null).played).toEqual(before.played);
      expect(table.game!.turn()).toEqual([
        { seat: 2, deadline: expect.any(Number) },
      ]);
      // A person still sits at one table only.
      expect(server.lobby.seatedAt(users.Sara!.id)).toBe(table.id);

      // An answer to the step from before the restart still counts.
      await play(table, "Omid");
      for (const name of ["Ali", "Sara", "Omid"]) await play(table, name);
      expect(table.game).toBeNull();
      const rows = await gameRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: before.gameId,
        status: "finished",
        seq: 6,
      });
    });

    it("lets the bots play on, and a person take the seat back", async () => {
      const old = await open(ali);
      await sara.ok(API.sitDown, { seat: 1 }, at(old));
      await ali.ok(API.startGame, undefined, at(old));
      // Seat 2 is a bot. Ali plays, then Sara leaves: a bot plays for her.
      await play(old, "Ali");
      await sara.ok(API.leaveTable, undefined, at(old));
      await vi.waitFor(() => expect(view(old, "Ali").played).toHaveLength(3));

      await restart();
      const table = server.lobby.get(old.id)!;
      const use = (browser: Client) => {
        const again = server.client();
        again.cookie = browser.cookie;
        return again;
      };
      const seen = (await use(ali).ok(API.getTable, undefined, at(table)))
        .table;
      expect(seen.status).toBe("playing");
      expect(seen.seats).toEqual([
        expect.objectContaining({ kind: "person" }),
        {
          kind: "bot",
          standsInFor: { id: users.Sara!.id, name: "Sara" },
          chips: null,
        },
        { kind: "bot", standsInFor: null, chips: null },
      ]);
      expect(table.game!.players.map((player) => player!.control)).toEqual([
        "person",
        "bot",
        "bot",
      ]);

      // Sara takes her seat back after the restart.
      const back = await use(sara).ok(API.sitDown, {}, at(table));
      expect(back.table.you.seat).toBe(1);
      expect(view(table, "Sara").hand).toHaveLength(1);
      // Ali and Sara play. The bot in seat 2 plays by itself, as before.
      await play(table, "Ali");
      await play(table, "Sara");
      await vi.waitFor(() => expect(table.game).toBeNull());
      expect((await gameRows())[0]).toMatchObject({
        status: "finished",
        seq: 6,
      });
    });

    it("starts the turn timer anew", async () => {
      const old = await server.lobby.create(users.Ali!, {
        ...base,
        botsAllowed: false,
        turnSeconds: 0.3,
      });
      await old.sit(users.Sara!, undefined);
      await old.sit(users.Omid!, undefined);
      await old.start(users.Ali!);
      await play(old, "Ali");

      const stopped = Date.now();
      await restart();
      const table = server.lobby.get(old.id)!;
      // Sara has a whole turn again, counted from the start of the server.
      const [turn] = table.game!.turn();
      expect(turn!.seat).toBe(1);
      expect(turn!.deadline).toBeGreaterThanOrEqual(stopped + 300);
      // Nobody plays: the clock does, to the end.
      await vi.waitFor(() => expect(table.game).toBeNull(), { timeout: 8000 });
      expect((await gameRows())[0]).toMatchObject({
        status: "finished",
        seq: 6,
      });
    });

    it("does not leave a table stuck in play with no game", async () => {
      const old = await open(ali);
      // A table that says it is in play, but has no game to go on with.
      await server.db
        .updateTable("tables")
        .set({ status: "playing" })
        .where("id", "=", old.id)
        .execute();
      await restart();
      const table = server.lobby.get(old.id)!;
      expect(table.status).toBe("waiting");
      expect(table.game).toBeNull();
      const [stored] = await server.db
        .selectFrom("tables")
        .select("status")
        .execute();
      expect(stored).toEqual({ status: "waiting" });
      await table.start(users.Ali!);
      expect(table.status).toBe("playing");
    });
  });
});
