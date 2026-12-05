import {
  TWENTY_ONE_SHOE_SIZE,
  TWENTY_ONE_STARTING_CHIPS,
  twentyOne,
  type TwentyOneLegal,
  type TwentyOneResult,
  type TwentyOneState,
  type TwentyOneView,
} from "@charbarg/engine";
import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredSheet } from "../src/tables/sheet.ts";
import type { TwentyOneCarry } from "../src/tables/twenty-one.ts";
import { gamesOf, isGame, playHands } from "./helpers/play.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";
import { watched } from "./helpers/watched.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const env = {
  BOT_DELAY_MS: "0",
  SEAT_GRACE_SECONDS: "600",
  NEXT_HAND_SECONDS: "0.05",
  ACT_TOGETHER_SECONDS: "20",
};
const table21: CreateTableRequest = {
  game: "twenty-one",
  variant: null,
  name: "Twenty-one",
  visibility: "open",
  botsAllowed: false,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};

/** A way to play: the bet, and when to take another card. */
const player =
  (bet: number, hitBelow: number) =>
  (view: TwentyOneView): unknown => {
    const legal = view.legalActions;
    const can = (type: TwentyOneLegal["type"]) =>
      legal.some((entry) => entry.type === type);
    const range = legal.find((entry) => entry.type === "bet");
    if (range) {
      const amount = Math.min(Math.max(bet, range.min), range.max);
      return { type: "bet", amount: amount - (amount % range.step) };
    }
    if (view.phase === "insurance") return { type: "insurance", take: false };
    const hand = view.seats[view.viewer as number]!.hands[view.turn!.hand]!;
    if (can("split")) return { type: "split" };
    if (can("double") && hand.total >= 9 && hand.total <= 11) {
      return { type: "double" };
    }
    return can("hit") && hand.total < hitBelow
      ? { type: "hit" }
      : { type: "stand" };
  };
/** Plays like most people. */
const careful = player(50, 17);
/** Bets the most and takes cards until the hand is over 21. */
const reckless = player(500, 99);

describe("21 at a table", () => {
  let server: TestServer;
  let sockets: TableSocket[] = [];
  let agents: { stop(): Promise<void> }[] = [];
  afterEach(async () => {
    await Promise.all(agents.map((agent) => agent.stop()));
    await Promise.all(sockets.map((socket) => socket.close()));
    agents = [];
    sockets = [];
    await server.close();
  });

  const connect = (tableId: string, browser: Client) => {
    const socket = new TableSocket(server.address!, tableId, browser);
    sockets.push(socket);
    return socket;
  };
  const play = (socket: TableSocket, how: (view: TwentyOneView) => unknown) => {
    const agent = playHands(socket, server.advance, how as never);
    agents.push(agent);
    return agent;
  };
  const until = (check: () => unknown) =>
    vi.waitFor(check, { timeout: 30_000, interval: 10 });
  const rounds = (socket: TableSocket) =>
    socket.messages.filter((m) => m.type === "gameOver").length;

  it("has five seats, play chips, no stake and no bots", async () => {
    server = await startTestServer({ env });
    const ali = await server.admin();
    const { table } = await ali.ok(API.createTable, table21);
    expect(table.seats).toHaveLength(5);
    expect(table.seats[0]).toMatchObject({
      kind: "person",
      chips: TWENTY_ONE_STARTING_CHIPS,
    });
    const here = { tableId: table.id };
    expect(await ali.fail(API.addBot, {}, here)).toEqual({
      status: 403,
      code: "forbidden",
    });
    // One person is enough for a round.
    expect(table.you.canStart).toBe(true);
    for (const change of [
      { stake: 100 },
      { botsAllowed: true },
      { seats: 3 },
      { options: { decks: 8 } },
    ]) {
      const reply = await ali.raw(API.createTable, { ...table21, ...change });
      expect(reply.statusCode, JSON.stringify(change)).toBe(400);
    }
    // Five people sit. The sixth finds no seat.
    for (const name of ["Sara", "Omid", "Mina", "Reza"]) {
      await (await server.member(name)).browser.ok(API.sitDown, {}, here);
    }
    const sixth = (await server.member("Nima")).browser;
    expect((await sixth.fail(API.sitDown, {}, here)).code).toBe("table_full");
  });

  it("plays round after round over the sockets, and the chips add up", async () => {
    const { games, hands } = watched();
    server = await startTestServer({ games, env, listen: true });
    const ali = await server.admin();
    const sara = (await server.member("Sara")).browser;
    const omid = (await server.member("Omid")).browser;
    const tableId = (await ali.ok(API.createTable, table21)).table.id;
    const here = { tableId };
    await sara.ok(API.sitDown, {}, here);
    const aliSocket = connect(tableId, ali);
    const saraSocket = connect(tableId, sara);
    const omidSocket = connect(tableId, omid);
    const everyone = [aliSocket, saraSocket, omidSocket];
    await Promise.all(
      everyone.map((s) => s.waitFor((m) => m.type === "table")),
    );
    const info = async () =>
      (await ali.ok(API.getTable, undefined, here)).table;
    const lineOf = async (name: string) =>
      (await info()).sheet!.players.find((one) => one.user?.name === name)!;

    // Opening the table tried the settings on a round. Forget that one.
    hands.length = 0;
    await ali.ok(API.startGame, undefined, here);
    play(aliSocket, careful);
    play(saraSocket, reckless);

    // Omid watches two rounds, then sits down in the middle of a round.
    await until(() => expect(rounds(omidSocket)).toBeGreaterThanOrEqual(2));
    await omid.ok(API.sitDown, { seat: 3 }, here);
    play(omidSocket, player(100, 15));

    // Sara loses 500 in almost every round. When she has nothing left
    // she gets new chips: that is one more buy-in on the sheet.
    await until(async () => {
      expect((await lineOf("Sara")).buyIns).toBeGreaterThanOrEqual(2);
      expect(rounds(omidSocket)).toBeGreaterThanOrEqual(5);
    });
    const sheetBefore = (await info()).sheet!;
    expect(sheetBefore.players.map((one) => one.user?.name)).toEqual([
      "Ali",
      "Sara",
      "Omid",
    ]);
    // The shoe goes from round to round on the server.
    const carry = JSON.parse(
      (
        await server.db
          .selectFrom("tables")
          .select("carry")
          .executeTakeFirstOrThrow()
      ).carry!,
    ) as TwentyOneCarry;
    expect(carry.shoe.cards.length + carry.shoe.discards.length).toBe(
      TWENTY_ONE_SHOE_SIZE,
    );
    expect(carry.shoe.discards.length).toBeGreaterThan(0);

    // Sara leaves. The others play two more rounds, then leave too.
    await sara.ok(API.leaveTable, undefined, here);
    const sofar = rounds(aliSocket);
    await until(() =>
      expect(rounds(aliSocket)).toBeGreaterThanOrEqual(sofar + 2),
    );
    await Promise.all(agents.map((agent) => agent.stop()));
    await omid.ok(API.leaveTable, undefined, here);
    await ali.ok(API.leaveTable, undefined, here);

    // ---- The record: one game per round.
    const rows = await server.db
      .selectFrom("games")
      .selectAll()
      .orderBy("started_at")
      .orderBy("seq")
      .execute();
    const finished = rows.filter((row) => row.status === "finished");
    expect(finished.length).toBeGreaterThanOrEqual(7);
    expect(rows.length - finished.length).toBeLessThanOrEqual(1);
    for (const row of finished) {
      expect(row).toMatchObject({
        game: "twenty-one",
        end_reason: "finished",
        stake: 0,
        state: null,
      });
    }
    const gameSeats = await server.db
      .selectFrom("game_seats")
      .select(["game_id", "seat", "name"])
      .execute();

    // ---- The chips add up, round after round, for each person.
    const chips = new Map<string, number>();
    const won = new Map<string, number>();
    const refills = new Map<string, number[]>();
    for (const row of finished) {
      const result = JSON.parse(row.result!) as TwentyOneResult;
      for (const { seat, name } of gameSeats.filter(
        (one) => one.game_id === row.id,
      )) {
        const mine = result.seats[seat]!;
        const before = chips.get(name) ?? TWENTY_ONE_STARTING_CHIPS;
        expect(mine.stack, `${name} in ${row.id}`).toBe(
          before + mine.net + mine.refill,
        );
        chips.set(name, mine.stack);
        won.set(name, (won.get(name) ?? 0) + mine.net);
        if (mine.refill > 0) {
          refills.set(name, [...(refills.get(name) ?? []), mine.refill]);
        }
      }
    }
    expect([...chips.keys()].sort()).toEqual(["Ali", "Omid", "Sara"]);
    expect(refills.get("Sara")!.length).toBeGreaterThanOrEqual(1);

    // ---- The sheet says the same as the record.
    const stored = JSON.parse(
      (
        await server.db
          .selectFrom("tables")
          .select("sheet")
          .executeTakeFirstOrThrow()
      ).sheet!,
    ) as StoredSheet;
    expect(stored.leaving).toEqual([]);
    expect(stored.handCount).toBe(finished.length);
    for (const line of stored.gone) {
      const name = line.user.name;
      const given = refills.get(name) ?? [];
      expect(line.leftWith, name).toBe(chips.get(name));
      expect(line.buyIns, name).toBe(1 + given.length);
      expect(line.boughtIn, name).toBe(
        TWENTY_ONE_STARTING_CHIPS + given.reduce((sum, n) => sum + n, 0),
      );
      expect(line.leftWith - line.boughtIn, name).toBe(won.get(name));
    }
    expect(stored.gone).toHaveLength(3);
    // The last hands on the sheet, with what each player won or lost.
    const lastHand = stored.hands.at(-1)!;
    const lastRow = finished.at(-1)!;
    expect(lastHand.gameId).toBe(lastRow.id);
    expect(lastHand.results.map((one) => one.net)).toEqual(
      (JSON.parse(lastRow.result!) as TwentyOneResult).seats.flatMap((seat) =>
        seat ? [seat.net] : [],
      ),
    );
    expect(lastHand.summary).toMatchObject({
      dealer: { total: expect.any(Number) },
    });

    // ---- What each connection was sent, step by step.
    const handOf = new Map(rows.map((row, index) => [row.id, index]));
    expect(hands.length).toBe(rows.length);
    let checked = 0;
    let holeHidden = 0;
    for (const socket of everyone) {
      for (const message of gamesOf(socket)) {
        const state = hands[handOf.get(message.gameId)!]![
          message.seq
        ] as TwentyOneState;
        const view = message.view as TwentyOneView;
        // The picture is the view of the game for that viewer, and
        // nothing more.
        expect(view).toEqual(
          JSON.parse(JSON.stringify(twentyOne.view(state, view.viewer))),
        );
        if (state.dealer.holeHidden) {
          // The dealer's second card lies face down.
          holeHidden += 1;
          expect(state.dealer.cards).toHaveLength(2);
          expect(view.dealer.cards).toEqual([state.dealer.cards[0]]);
        }
        checked += 1;
      }
      // Nothing of the inside of the server.
      for (const text of socket.raw) {
        for (const inside of ['"shoe"', '"discards"', '"rng"', '"carry"']) {
          expect(text).not.toContain(inside);
        }
        for (const row of rows) expect(text).not.toContain(row.seed);
      }
      // An action can be late. None was against the rules.
      const errors = socket.messages.flatMap((m) =>
        m.type === "error" ? [m.code] : [],
      );
      expect(errors.filter((code) => code !== "stale_action")).toEqual([]);
    }
    expect(checked).toBeGreaterThan(100);
    expect(holeHidden).toBeGreaterThan(10);

    // Ali sat at seat 0 in every round.
    const viewers = (socket: TableSocket) =>
      gamesOf(socket).map((m) => (m.view as TwentyOneView).viewer);
    expect(new Set(viewers(aliSocket))).toEqual(new Set([0]));
    // Omid watched first and played seat 3 after. He joined at the start
    // of a round, never in the middle of one.
    const his = viewers(omidSocket);
    const firstAsPlayer = his.indexOf(3);
    expect(firstAsPlayer).toBeGreaterThan(0);
    expect(new Set(his.slice(0, firstAsPlayer))).toEqual(
      new Set(["spectator"]),
    );
    expect(gamesOf(omidSocket)[firstAsPlayer]!.seq).toBe(0);
    // From then on he played, until he left at the end. If a round was
    // in play then, he watched the rest of it.
    const lastAsPlayer = his.lastIndexOf(3);
    expect(new Set(his.slice(firstAsPlayer, lastAsPlayer + 1))).toEqual(
      new Set([3]),
    );
    expect(lastAsPlayer - firstAsPlayer).toBeGreaterThan(10);
    // Sara played seat 1, and watched after she left.
    const hers = viewers(saraSocket);
    expect(hers[0]).toBe(1);
    expect(hers.at(-1)).toBe("spectator");
    expect(new Set(hers)).toEqual(new Set([1, "spectator"]));
  }, 120_000);

  it("goes on with a round, and with the shoe, after a restart of the server", async () => {
    server = await startTestServer({ env, listen: true });
    const ali = await server.admin();
    const tableId = (await ali.ok(API.createTable, table21)).table.id;
    const before = connect(tableId, ali);
    await before.waitFor((m) => m.type === "table");
    await ali.ok(API.startGame, undefined, { tableId });
    // The first round of a table shuffles the shoe.
    const first = await before.waitFor(isGame);
    expect(first.events).toContainEqual({ type: "shuffled", midRound: false });
    before.send({
      type: "action",
      id: "bet",
      gameId: first.gameId,
      seq: 0,
      action: { type: "bet", amount: 100 },
    });
    // Ali has his cards. If the round is still on, it waits for him.
    const dealt = await before.waitFor(
      (m) => m.type === "game" && m.seq >= 1 && m.gameId === first.gameId,
    );
    await server.stop();
    const last = before.last("game")!;
    expect(dealt.type).toBe("game");

    server = await startTestServer({
      database: server.database,
      env,
      listen: true,
    });
    // With a Blackjack the round was over at once. The record knows.
    const { status } = await server.db
      .selectFrom("games")
      .select("status")
      .where("id", "=", first.gameId)
      .executeTakeFirstOrThrow();
    const wasOver = status !== "active";
    const aliAgain = server.client();
    aliAgain.cookie = ali.cookie;
    const after = connect(tableId, aliAgain);
    const table = (await after.waitFor((m) => m.type === "table")) as {
      table: { seats: { chips?: number | null }[] };
    };
    if (!wasOver) {
      // The same round, the same cards, the same bet.
      const again = await after.waitFor(isGame);
      expect(again.gameId).toBe(first.gameId);
      expect(again.view).toEqual(last.view);
      expect(table.table.seats[0]!.chips).toBe(TWENTY_ONE_STARTING_CHIPS);
    }
    // Ali plays on. The next rounds use the same shoe: no new shuffle.
    play(after, careful);
    await until(() => expect(rounds(after)).toBeGreaterThanOrEqual(3));
    const later = gamesOf(after).filter((m) => m.gameId !== first.gameId);
    expect(later.length).toBeGreaterThan(3);
    for (const message of later) {
      expect(message.events).not.toContainEqual({
        type: "shuffled",
        midRound: false,
      });
    }
    const carry = JSON.parse(
      (
        await server.db
          .selectFrom("tables")
          .select("carry")
          .executeTakeFirstOrThrow()
      ).carry!,
    ) as TwentyOneCarry;
    expect(carry.shoe.discards.length).toBeGreaterThan(8);
    expect(carry.shoe.cards.length + carry.shoe.discards.length).toBe(
      TWENTY_ONE_SHOE_SIZE,
    );
  }, 60_000);
});
