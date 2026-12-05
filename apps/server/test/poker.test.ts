import {
  type Card,
  poker,
  POKER_MAX_STACK,
  type PokerEvent,
  type PokerLegal,
  type PokerResult,
  type PokerState,
  type PokerView,
} from "@charbarg/engine";
import {
  API,
  type CreateTableRequest,
  pokerHandEndMs,
} from "@charbarg/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hostedPoker,
  hostPoker,
  POKER_MAX_BUY_IN,
  type PokerCarry,
} from "../src/tables/poker.ts";
import { defaultGames, type GameWaits } from "../src/tables/registry.ts";
import type { StoredSheet } from "../src/tables/sheet.ts";
import type { Table } from "../src/tables/table.ts";
import { gamesOf, isGame, playHands } from "./helpers/play.ts";
import { type Client, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";
import { watched } from "./helpers/watched.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type Viewer = number | "spectator";

/** The buy-in in chips. One chip is one euro: 100 cents. */
const BUY_IN = 2000;
const CHIP = 100;
const STAKE = BUY_IN * CHIP;
/** No extra time to show the end of a hand, unless a test asks. */
const QUICK = { pokerHandEnd: { boardCardMs: 0, showdownMs: 0 } };
/** The waits of the games of a test server. A test may change them. */
let waits: Partial<GameWaits> = QUICK;
const env = {
  BOT_DELAY_MS: "0",
  SEAT_GRACE_SECONDS: "600",
  NEXT_HAND_SECONDS: "0.05",
};
const pokerTable = (
  variant: string,
  changes: Partial<CreateTableRequest> = {},
): CreateTableRequest => ({
  game: "poker",
  variant,
  name: "Poker night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: STAKE,
  options: { smallBlind: 10, bigBlind: 20 },
  seats: 6,
  ...changes,
});

const can = (view: PokerView, type: PokerLegal["type"]) =>
  view.legalActions.find((entry) => entry.type === type);
/** Never folds and never raises. In the draw, changes the first card. */
const caller = (view: PokerView): unknown => {
  if (can(view, "draw"))
    return { type: "draw", discard: view.cards.slice(0, 1) };
  if (can(view, "check")) return { type: "check" };
  return can(view, "call") ? { type: "call" } : { type: "fold" };
};
/** Puts in all the chips the rules allow, every time. */
const shover = (view: PokerView): unknown => {
  for (const type of ["raise", "bet"] as const) {
    const range = can(view, type) as { max: number } | undefined;
    if (range) return { type, amount: range.max };
  }
  return caller(view);
};

describe("poker at a table", () => {
  let server: TestServer;
  let sockets: TableSocket[] = [];
  let agents: { stop(): Promise<void> }[] = [];
  afterEach(async () => {
    waits = QUICK;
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
  const play = (socket: TableSocket, how: (view: PokerView) => unknown) => {
    const agent = playHands(socket, server.advance, how as never);
    agents.push(agent);
    return agent;
  };
  const until = (check: () => unknown) =>
    vi.waitFor(check, { timeout: 30_000, interval: 10 });
  const rounds = (socket: TableSocket) =>
    socket.messages.filter((m) => m.type === "gameOver").length;
  const visits = () =>
    server.db
      .selectFrom("poker_visits")
      .innerJoin("users", "users.id", "poker_visits.user_id")
      .select([
        "users.name",
        "poker_visits.table_id",
        "poker_visits.buy_ins",
        "poker_visits.bought_in",
        "poker_visits.left_with",
        "poker_visits.left_at",
      ])
      .orderBy("poker_visits.left_at")
      .orderBy("users.name")
      .execute();
  const storedSheet = async (tableId: string) =>
    JSON.parse(
      (
        await server.db
          .selectFrom("tables")
          .select("sheet")
          .where("id", "=", tableId)
          .executeTakeFirstOrThrow()
      ).sheet!,
    ) as StoredSheet;

  describe.each(["holdem", "omaha", "five-card-draw"])("%s", (variant) => {
    it("plays hand after hand over the sockets, and the chips add up to zero", async () => {
      const { games, hands } = watched(QUICK);
      server = await startTestServer({ games, env, listen: true });
      const ali = await server.admin();
      const sara = (await server.member("Sara")).browser;
      const omid = (await server.member("Omid")).browser;
      const browsers = { Ali: ali, Sara: sara, Omid: omid };
      const tableId = (await ali.ok(API.createTable, pokerTable(variant))).table
        .id;
      const here = { tableId };
      await sara.ok(API.sitDown, { seat: 1 }, here);
      await ali.ok(API.addBot, { seat: 4 }, here);
      const aliSocket = connect(tableId, ali);
      const saraSocket = connect(tableId, sara);
      const omidSocket = connect(tableId, omid);
      const everyone = [aliSocket, saraSocket, omidSocket];
      await Promise.all(
        everyone.map((s) => s.waitFor((m) => m.type === "table")),
      );
      const info = async () =>
        (await ali.ok(API.getTable, undefined, here)).table;
      expect((await info()).seats.map((seat) => seat.kind)).toEqual([
        "person",
        "person",
        "empty",
        "empty",
        "bot",
        "empty",
      ]);

      // While the others play: a person with no chips buys in again, and
      // the host starts again when the table had too few players. Each
      // look at the sheet adds up what everyone is up or down.
      const sums: number[] = [];
      let rebuys = 0;
      let looking = true;
      const keep = async () => {
        while (looking) {
          const table = await info();
          sums.push(
            table.sheet!.players.reduce((sum, one) => sum + one.net, 0),
          );
          for (const seat of table.seats) {
            if (seat.kind !== "person" || seat.chips !== 0) continue;
            const browser = browsers[seat.user.name as keyof typeof browsers];
            await browser.ok(API.buyIn, undefined, here);
            rebuys += 1;
          }
          const now = await info();
          if (now.status === "waiting" && now.you.canStart) {
            await ali.ok(API.startGame, undefined, here);
          }
          await new Promise((resolve) => setTimeout(resolve, 15));
        }
      };

      // Opening the table tried the settings on a hand. Forget that one.
      hands.length = 0;
      await ali.ok(API.startGame, undefined, here);
      // Only this loop starts a hand from now on, so it cannot fail.
      let keeper = keep();
      play(aliSocket, caller);
      const saraPlays = play(saraSocket, shover);

      // Omid watches three hands, then sits down in the middle of one.
      await until(() => expect(rounds(omidSocket)).toBeGreaterThanOrEqual(3));
      await omid.ok(API.sitDown, { seat: 2 }, here);
      play(omidSocket, caller);

      // Sara puts all her chips in, in every hand. Sooner or later a
      // person has nothing left and buys in again.
      await until(() => {
        expect(rebuys).toBeGreaterThanOrEqual(1);
        expect(rounds(omidSocket)).toBeGreaterThanOrEqual(8);
      });
      // Sara leaves. The others play three more hands, then leave too.
      // The loop rests while she leaves, so it does not buy in for her.
      await saraPlays.stop();
      looking = false;
      await keeper;
      await sara.ok(API.leaveTable, undefined, here);
      looking = true;
      keeper = keep();
      const sofar = rounds(aliSocket);
      await until(() =>
        expect(rounds(aliSocket)).toBeGreaterThanOrEqual(sofar + 3),
      );
      looking = false;
      await keeper;
      await Promise.all(agents.map((agent) => agent.stop()));
      await omid.ok(API.leaveTable, undefined, here);
      await ali.ok(API.leaveTable, undefined, here);

      // ---- At every look, the lines of the sheet added up to zero.
      expect(sums.length).toBeGreaterThan(5);
      expect(new Set(sums)).toEqual(new Set([0]));

      // ---- The record: one game per hand, and no chip is made or lost.
      const rows = await server.db
        .selectFrom("games")
        .selectAll()
        .orderBy("started_at")
        .execute();
      const finished = rows.filter((row) => row.status === "finished");
      expect(finished.length).toBeGreaterThanOrEqual(11);
      const gameSeats = await server.db
        .selectFrom("game_seats")
        .select(["game_id", "seat", "name"])
        .execute();
      const chips = new Map<string, number>();
      for (const row of finished) {
        expect(row).toMatchObject({
          game: "poker",
          variant,
          end_reason: "finished",
          stake: STAKE,
          state: null,
        });
        const result = JSON.parse(row.result!) as PokerResult;
        const nets = result.seats.flatMap((seat) => (seat ? [seat.net] : []));
        expect(nets.length).toBeGreaterThanOrEqual(2);
        expect(nets.reduce((sum, net) => sum + net, 0)).toBe(0);
        for (const { seat, name } of gameSeats.filter(
          (one) => one.game_id === row.id && one.name !== "Bot",
        )) {
          // A person comes to a hand with the chips of the hand before,
          // or with a new buy-in.
          const before = chips.get(name) || BUY_IN;
          const mine = result.seats[seat]!;
          expect(mine.stack, `${name} in ${row.id}`).toBe(before + mine.net);
          chips.set(name, mine.stack);
        }
      }

      // ---- One row per person in `poker_visits`, with the same
      // numbers as the sheet. With the bots, all of it adds up to zero.
      const sheet = await storedSheet(tableId);
      expect(sheet.leaving).toEqual([]);
      expect(sheet.handCount).toBe(finished.length);
      const stays = await visits();
      expect(stays.map((stay) => stay.name).sort()).toEqual([
        "Ali",
        "Omid",
        "Sara",
      ]);
      let total = (sheet.bots.leftWith - sheet.bots.boughtIn) * CHIP;
      let allBuyIns = 0;
      for (const stay of stays) {
        const line = sheet.gone.find((one) => one.user.name === stay.name)!;
        // The sheet counts chips. The row holds money.
        expect(stay).toMatchObject({
          table_id: tableId,
          buy_ins: line.buyIns,
          bought_in: line.boughtIn * CHIP,
          left_with: line.leftWith * CHIP,
        });
        expect(stay.bought_in).toBe(STAKE * stay.buy_ins);
        total += stay.left_with - stay.bought_in;
        allBuyIns += stay.buy_ins;
      }
      expect(total).toBe(0);
      expect(allBuyIns).toBe(3 + rebuys);
      // The last hand on the sheet: the pot, and who won it.
      const summary = sheet.hands.at(-1)!.summary as {
        pot: number;
        showdown: boolean;
        pots: { amount: number; winners: { amount: number }[] }[];
      };
      expect(summary.pot).toBeGreaterThan(0);
      expect(
        summary.pots
          .flatMap((pot) => pot.winners)
          .reduce((sum, winner) => sum + winner.amount, 0),
      ).toBe(summary.pot);

      // ---- What each connection was sent, step by step.
      const handOf = new Map(rows.map((row, index) => [row.id, index]));
      expect(hands.length).toBe(rows.length);
      const leaks: string[] = [];
      let checked = 0;
      let ownCards = 0;
      const owners = ["Ali", "Sara", "Omid"];
      for (const [index, socket] of everyone.entries()) {
        // Who this connection is in each hand comes from the record, not
        // from the picture: the seat of the person in that hand, or a
        // watcher. A person who left in a hand watches the rest of it.
        const seen = new Map<string, Viewer[]>();
        for (const message of gamesOf(socket)) {
          const viewers = seen.get(message.gameId) ?? [];
          viewers.push((message.view as PokerView).viewer as Viewer);
          seen.set(message.gameId, viewers);
        }
        for (const [gameId, viewers] of seen) {
          const mine = gameSeats.find(
            (one) => one.game_id === gameId && one.name === owners[index],
          );
          const played = viewers.filter((viewer) => viewer !== "spectator");
          expect(new Set(played), `${owners[index]} in ${gameId}`).toEqual(
            new Set(mine ? [mine.seat] : []),
          );
          // Once a watcher in a hand, a watcher to its end.
          const firstWatch = viewers.indexOf("spectator");
          if (firstWatch >= 0) {
            expect(new Set(viewers.slice(firstWatch))).toEqual(
              new Set(["spectator"]),
            );
          }
          if (mine) expect(viewers[0]).toBe(mine.seat);
        }
        for (const message of gamesOf(socket)) {
          const state = hands[handOf.get(message.gameId)!]![
            message.seq
          ] as PokerState;
          const view = message.view as PokerView;
          const viewer = view.viewer as Viewer;
          // The picture is the view of the game for that viewer, and
          // nothing more.
          expect(view).toEqual(
            JSON.parse(JSON.stringify(poker.view(state, viewer))),
          );
          // What is hidden: the cards of the others that are not shown,
          // the deck, and the cards that were folded or thrown away.
          const hiddenFrom = (who: Viewer): Card[] => [
            ...state.seats.flatMap((seat, index) =>
              seat && index !== who && !seat.shown ? seat.cards : [],
            ),
            ...state.deck,
            ...state.muck,
          ];
          const picture = JSON.stringify(view);
          for (const card of hiddenFrom(viewer)) {
            if (picture.includes(`"${card}"`)) {
              leaks.push(`${message.gameId} ${message.seq}: ${card}`);
            }
          }
          const told = JSON.stringify(message.events);
          for (const card of hiddenFrom("spectator")) {
            if (told.includes(`"${card}"`)) {
              leaks.push(`${message.gameId} ${message.seq}: event ${card}`);
            }
          }
          ownCards += view.cards.length;
          checked += 1;
        }
        // Nothing of the inside of the server.
        for (const text of socket.raw) {
          for (const inside of ['"deck"', '"muck"', '"rng"', '"carry"']) {
            expect(text).not.toContain(inside);
          }
          for (const row of rows) expect(text).not.toContain(row.seed);
        }
        // What a view lists as allowed is allowed: nothing was refused.
        expect(socket.messages.filter((m) => m.type === "error")).toEqual([]);
      }
      expect(leaks).toEqual([]);
      expect(checked).toBeGreaterThan(100);
      expect(ownCards).toBeGreaterThan(100);

      // Omid watched first. He got cards at the start of a hand, with a
      // new buy-in, and put in a blind as a new player must.
      const his = gamesOf(omidSocket);
      const first = his.findIndex((m) => (m.view as PokerView).viewer === 2);
      expect(first).toBeGreaterThan(0);
      expect(his[first]!.seq).toBe(0);
      const events = his[first]!.events as PokerEvent[];
      expect(events[0]).toMatchObject({ type: "handStarted" });
      expect((events[0] as { stacks: number[] }).stacks[2]).toBe(BUY_IN);
      expect(events).toContainEqual(
        expect.objectContaining({ type: "blindPosted", seat: 2 }),
      );
    }, 120_000);
  });

  it("goes on with a hand after a restart of the server", async () => {
    server = await startTestServer({
      games: defaultGames(waits),
      env,
      listen: true,
    });
    const ali = await server.admin();
    const sara = (await server.member("Sara")).browser;
    const tableId = (
      await ali.ok(
        API.createTable,
        pokerTable("holdem", { botsAllowed: false }),
      )
    ).table.id;
    const here = { tableId };
    await sara.ok(API.sitDown, {}, here);
    const before = [connect(tableId, ali), connect(tableId, sara)];
    await Promise.all(before.map((s) => s.waitFor((m) => m.type === "table")));
    await ali.ok(API.startGame, undefined, here);
    // The hand waits for the first of them to act.
    const firsts = await Promise.all(before.map((s) => s.waitFor(isGame)));
    await server.stop();

    server = await startTestServer({
      games: defaultGames(waits),
      database: server.database,
      env,
      listen: true,
    });
    const again = [ali, sara].map((old) => {
      const browser = server.client();
      browser.cookie = old.cookie;
      return browser;
    });
    const after = again.map((browser) => connect(tableId, browser));
    const seconds = await Promise.all(after.map((s) => s.waitFor(isGame)));
    // The same hand, with the same cards for each of them.
    for (const [index, message] of seconds.entries()) {
      expect(message.gameId).toBe(firsts[index]!.gameId);
      expect(message.view).toEqual(firsts[index]!.view);
      expect((message.view as PokerView).cards).toHaveLength(2);
    }
    // They play on. Then both leave: one row each, and they add up.
    after.forEach((socket) => play(socket, caller));
    await until(() => expect(rounds(after[0]!)).toBeGreaterThanOrEqual(3));
    await Promise.all(agents.map((agent) => agent.stop()));
    await again[1]!.ok(API.leaveTable, undefined, here);
    await again[0]!.ok(API.leaveTable, undefined, here);
    const stays = await visits();
    expect(stays.map((stay) => stay.name).sort()).toEqual(["Ali", "Sara"]);
    expect(
      stays.reduce((sum, stay) => sum + stay.left_with - stay.bought_in, 0),
    ).toBe(0);
  }, 60_000);

  describe("the money of a table", () => {
    let ali: Client;
    let sara: Client;
    let omid: Client;
    const start = async (
      more: Record<string, string> = {},
      scene: Partial<GameWaits> = QUICK,
    ) => {
      waits = scene;
      server = await startTestServer({
        games: defaultGames(waits),
        env: { ...env, ...more },
        listen: true,
      });
      ali = await server.admin();
      sara = (await server.member("Sara")).browser;
      omid = (await server.member("Omid")).browser;
    };
    const open = async (changes: Partial<CreateTableRequest> = {}) => {
      const { table } = await ali.ok(
        API.createTable,
        pokerTable("holdem", { botsAllowed: false, ...changes }),
      );
      return server.lobby.get(table.id)!;
    };
    const at = (table: Table) => ({ tableId: table.id });
    const chipsOf = async (table: Table) =>
      (await ali.ok(API.getTable, undefined, at(table))).table.seats.map(
        (seat) => (seat.kind === "empty" ? null : seat.chips),
      );
    /** Play the hand in play to its end: everyone checks or calls. */
    const finishHand = async (table: Table) => {
      const run = table.game!;
      while (table.game === run) {
        const [turn] = run.turn();
        const player = turn && run.players[turn.seat];
        if (!player || player.control !== "person") {
          // The server plays for a seat with nobody on it.
          await new Promise((resolve) => setTimeout(resolve, 5));
          continue;
        }
        const view = run.view(player.userId) as PokerView;
        await table.act(player.userId!, run.id, run.seq, caller(view));
      }
      return JSON.parse(
        (
          await server.db
            .selectFrom("games")
            .select("result")
            .where("id", "=", run.id)
            .executeTakeFirstOrThrow()
        ).result!,
      ) as PokerResult;
    };

    it("checks the blinds and the buy-in when a table is opened", async () => {
      await start();
      const refused = async (changes: Partial<CreateTableRequest>) => {
        const reply = await ali.raw(
          API.createTable,
          pokerTable("holdem", changes),
        );
        expect(reply.statusCode, JSON.stringify(changes)).toBe(400);
        return reply.json().error.message as string;
      };
      expect(await refused({ options: {} })).toContain("blinds");
      expect(
        await refused({ options: { smallBlind: 30, bigBlind: 20 } }),
      ).toContain("small blind");
      expect(
        await refused({ options: { smallBlind: 10, bigBlind: 20, ante: 5 } }),
      ).toContain("unknown poker option: ante");
      expect(await refused({ stake: 19 * CHIP })).toContain(
        "the buy-in must be at least the big blind",
      );
      // 20 euros and 50 cents is not a whole number of chips.
      expect(await refused({ stake: 20 * CHIP + 50 })).toContain(
        "the buy-in must be a whole number of chips",
      );
      // Chips that could fill a seat to the most it can hold. With play
      // chips each player gets 100 big blinds.
      expect(
        await refused({
          stake: 0,
          options: { smallBlind: 1, bigBlind: 10_000_000_000 },
        }),
      ).toContain("the big blind is too large");
      expect(
        await refused({
          stake: 0,
          options: { smallBlind: 1, bigBlind: POKER_MAX_BUY_IN / 100 + 1 },
        }),
      ).toContain("the big blind is too large");
      await refused({ variant: "five-card-draw", seats: 7 });
      await refused({ seats: 10 });
      expect(
        await server.db.selectFrom("tables").selectAll().execute(),
      ).toEqual([]);

      // The host buys in on opening the table. Nine seats at the most.
      const table = await open({ seats: 9, stake: 20 * CHIP });
      expect(await chipsOf(table)).toEqual([20, ...Array(8).fill(null)]);
      await ali.ok(API.leaveTable, undefined, at(table));
      const draw = await open({ variant: "five-card-draw" });
      expect(await chipsOf(draw)).toHaveLength(6);
    });

    it("writes one row for each stay of a person, when they leave", async () => {
      await start();
      const table = await open();
      const aliSocket = connect(table.id, ali);
      await aliSocket.waitFor((m) => m.type === "table");
      // Sara sits down and leaves before any hand.
      await sara.ok(API.sitDown, {}, at(table));
      expect(await visits()).toEqual([]);
      await sara.ok(API.leaveTable, undefined, at(table));
      const row = {
        name: "Sara",
        table_id: table.id,
        buy_ins: 1,
        bought_in: STAKE,
        left_with: STAKE,
      };
      expect(await visits()).toMatchObject([row]);
      // Leaving twice writes nothing new. A second stay is a second row.
      expect((await sara.fail(API.leaveTable, undefined, at(table))).code).toBe(
        "not_seated",
      );
      await sara.ok(API.sitDown, {}, at(table));
      await sara.ok(API.leaveTable, undefined, at(table));
      expect(await visits()).toMatchObject([row, row]);
      expect(
        (await ali.ok(API.getTable, undefined, at(table))).table.sheet!.players,
      ).toMatchObject([
        { user: { name: "Ali" }, seat: 0, buyIns: 1, chips: BUY_IN, net: 0 },
        {
          user: { name: "Sara" },
          seat: null,
          buyIns: 2,
          boughtIn: 2 * BUY_IN,
          chips: null,
          leftWith: 2 * BUY_IN,
          net: 0,
        },
      ]);
    });

    it("pays a person who leaves in a hand at the end of that hand", async () => {
      await start();
      const table = await open();
      await sara.ok(API.sitDown, {}, at(table));
      await omid.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const first = table.game!;
      // Sara leaves with her chips in the hand: no row yet.
      await sara.ok(API.leaveTable, undefined, at(table));
      expect(await visits()).toEqual([]);
      expect(first.players[1]).toMatchObject({ control: "auto" });
      const result = await finishHand(table);
      // The server checked or folded for her. She gets what her seat has
      // at the end. A seat that only checks can still win at the showdown.
      const hers = result.seats[1]!;
      expect(hers.stack).toBe(BUY_IN + hers.net);
      expect(await visits()).toMatchObject([
        {
          name: "Sara",
          buy_ins: 1,
          bought_in: STAKE,
          left_with: hers.stack * CHIP,
        },
      ]);
      expect(await chipsOf(table)).toEqual([
        result.seats[0]!.stack,
        null,
        result.seats[2]!.stack,
        null,
        null,
        null,
      ]);

      // The next hand: Omid leaves in it, then Ali, the last person. The
      // table closes and the hand does not count: both take the chips
      // they had before it.
      await vi.waitFor(() => {
        expect(table.game).not.toBeNull();
        expect(table.game).not.toBe(first);
      });
      // Make sure that the hand waits for Ali, so that it is still in
      // play when both have left: if Omid is first to act, he calls.
      const inPlay = table.game!;
      if (inPlay.turn()[0]!.seat === 2) {
        await table.act(inPlay.players[2]!.userId!, inPlay.id, inPlay.seq, {
          type: "call",
        });
      }
      expect(inPlay.turn().map((turn) => turn.seat)).toEqual([0]);
      await omid.ok(API.leaveTable, undefined, at(table));
      expect(await visits()).toHaveLength(1);
      await ali.ok(API.leaveTable, undefined, at(table));
      const stays = await visits();
      expect(stays).toHaveLength(3);
      expect(stays).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "Ali",
            left_with: result.seats[0]!.stack * CHIP,
          }),
          expect.objectContaining({
            name: "Omid",
            left_with: result.seats[2]!.stack * CHIP,
          }),
        ]),
      );
      // Three people, three rows, and nobody made a chip out of nothing.
      expect(
        stays.reduce((sum, stay) => sum + stay.left_with - stay.bought_in, 0),
      ).toBe(0);
      const [second] = await server.db
        .selectFrom("games")
        .select(["status", "end_reason"])
        .where("id", "!=", first.id)
        .execute();
      expect(second).toEqual({
        status: "abandoned",
        end_reason: "table_closed",
      });
    });

    it("writes the row of a person who is gone for too long, and of the last one", async () => {
      await start({ SEAT_GRACE_SECONDS: "0.3" });
      const table = await open();
      const aliSocket = connect(table.id, ali);
      await aliSocket.waitFor((m) => m.type === "table");
      // Sara sits down and never opens the table: her seat is freed.
      await sara.ok(API.sitDown, {}, at(table));
      await vi.waitFor(async () =>
        expect(await visits()).toMatchObject([
          { name: "Sara", buy_ins: 1, bought_in: STAKE, left_with: STAKE },
        ]),
      );
      expect(await chipsOf(table)).toEqual([BUY_IN, ...Array(5).fill(null)]);
      // Ali closes his page. He is the last one: the table closes.
      await aliSocket.close();
      await vi.waitFor(async () => expect(await visits()).toHaveLength(2));
      expect((await visits())[1]).toMatchObject({
        name: "Ali",
        buy_ins: 1,
        bought_in: STAKE,
        left_with: STAKE,
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(await visits()).toHaveLength(2);
    });

    it("writes no row when the server stops with people at the table", async () => {
      // One hand only: the next one must not start while the test looks.
      const oneHand = { NEXT_HAND_SECONDS: "600" };
      await start(oneHand);
      const table = await open();
      await sara.ok(API.sitDown, {}, at(table));
      await ali.ok(API.startGame, undefined, at(table));
      const result = await finishHand(table);
      await server.stop();
      server = await startTestServer({
        games: defaultGames(waits),
        database: server.database,
        env: { ...env, ...oneHand },
        listen: true,
      });
      // Both still sit there, with their chips. No stay is over.
      expect(await visits()).toEqual([]);
      const aliAgain = server.client();
      aliAgain.cookie = ali.cookie;
      const seen = (await aliAgain.ok(API.getTable, undefined, at(table)))
        .table;
      expect(
        seen.seats.map((seat) => (seat.kind === "empty" ? null : seat.chips)),
      ).toEqual([
        result.seats[0]!.stack,
        result.seats[1]!.stack,
        null,
        null,
        null,
        null,
      ]);
      // The rows come when they leave, once each.
      const saraAgain = server.client();
      saraAgain.cookie = sara.cookie;
      await saraAgain.ok(API.leaveTable, undefined, at(table));
      await aliAgain.ok(API.leaveTable, undefined, at(table));
      const stays = await visits();
      expect(stays.map((stay) => stay.name).sort()).toEqual(["Ali", "Sara"]);
      expect(stays.map((stay) => stay.left_with).sort()).toEqual(
        [result.seats[0]!.stack * CHIP, result.seats[1]!.stack * CHIP].sort(),
      );
    });

    it("makes one chip one whole unit of the currency, and keeps that with the table", async () => {
      await start();
      // Euros: a buy-in of 50.00 is 50 chips, each worth 100 cents.
      const euros = await open({
        stake: 5000,
        options: { smallBlind: 1, bigBlind: 2 },
      });
      expect(await chipsOf(euros)).toEqual([50, ...Array(5).fill(null)]);
      const rowOf = (table: Table) =>
        server.db
          .selectFrom("tables")
          .select(["stake", "chip_value"])
          .where("id", "=", table.id)
          .executeTakeFirstOrThrow();
      expect(await rowOf(euros)).toEqual({ stake: 5000, chip_value: 100 });
      // The table tells what a chip is worth, so the sheet can show money.
      const told = async (table: Table) =>
        (await ali.ok(API.getTable, undefined, at(table))).table.chipValue;
      expect(await told(euros)).toBe(100);

      // The admin changes the currency to one with no decimals. The open
      // table goes on as it was: Sara gets 50 chips for the same money.
      await ali.ok(API.updateAdminSettings, { currency: "JPY" });
      await sara.ok(API.sitDown, {}, at(euros));
      expect(await chipsOf(euros)).toEqual([50, 50, null, null, null, null]);
      await sara.ok(API.leaveTable, undefined, at(euros));
      expect(await visits()).toMatchObject([
        { name: "Sara", buy_ins: 1, bought_in: 5000, left_with: 5000 },
      ]);
      await ali.ok(API.leaveTable, undefined, at(euros));

      // A new table counts in yen: one chip is one yen.
      const yen = await open({
        stake: 5000,
        options: { smallBlind: 25, bigBlind: 50 },
      });
      expect(await chipsOf(yen)).toEqual([5000, ...Array(5).fill(null)]);
      expect(await rowOf(yen)).toEqual({ stake: 5000, chip_value: 1 });
      expect(await told(yen)).toBe(1);
      await omid.ok(API.sitDown, {}, at(yen));
      await omid.ok(API.leaveTable, undefined, at(yen));
      expect((await visits()).at(-1)).toMatchObject({
        name: "Omid",
        bought_in: 5000,
        left_with: 5000,
      });
      // A table of a game with no money has no chip value.
      await ali.ok(API.leaveTable, undefined, at(yen));
      const { table } = await ali.ok(API.createTable, {
        ...pokerTable("holdem"),
        game: "twenty-one",
        variant: null,
        botsAllowed: false,
        stake: 0,
        options: {},
        seats: 5,
      });
      expect(await rowOf(server.lobby.get(table.id)!)).toEqual({
        stake: 0,
        chip_value: null,
      });
      expect(table.chipValue).toBeNull();
    });

    it("tells when the next hand starts, later after a showdown", async () => {
      // 50 ms between two hands, and 400 ms more to show a showdown.
      await start({}, { pokerHandEnd: { boardCardMs: 0, showdownMs: 400 } });
      const table = await open();
      await sara.ok(API.sitDown, {}, at(table));
      expect(
        (await ali.ok(API.getTable, undefined, at(table))).table.nextHandAt,
      ).toBeNull();
      await ali.ok(API.startGame, undefined, at(table));
      // Everyone checks or calls: the hand ends with a showdown.
      await finishHand(table);
      const seen = (await ali.ok(API.getTable, undefined, at(table))).table;
      const hand = seen.sheet!.hands.at(-1)!;
      expect(hand.summary).toMatchObject({ showdown: true });
      const wait = seen.nextHandAt! - hand.endedAt;
      expect(wait).toBeGreaterThanOrEqual(450);
      expect(wait).toBeLessThan(450 + 200);
      // The next hand does start then, not before.
      const startedAt = await new Promise<number>((resolve) => {
        const timer = setInterval(() => {
          if (!table.game) return;
          clearInterval(timer);
          resolve(Date.now());
        }, 5);
      });
      expect(startedAt).toBeGreaterThanOrEqual(seen.nextHandAt! - 20);
      expect(
        (await ali.ok(API.getTable, undefined, at(table))).table.nextHandAt,
      ).toBeNull();
    });

    it("plays hand after hand at the table with the most play chips there can be", async () => {
      await start();
      const bigBlind = POKER_MAX_BUY_IN / 100;
      const table = await open({
        stake: 0,
        options: { smallBlind: bigBlind / 2, bigBlind },
      });
      await sara.ok(API.sitDown, {}, at(table));
      expect(await chipsOf(table)).toEqual([
        POKER_MAX_BUY_IN,
        POKER_MAX_BUY_IN,
        ...Array(4).fill(null),
      ]);
      await ali.ok(API.startGame, undefined, at(table));
      // Three hands. A table that held too many chips was stuck after
      // the first: the next hand could not start.
      for (let hand = 0; hand < 3; hand++) {
        await vi.waitFor(() => expect(table.game).not.toBeNull());
        await finishHand(table);
      }
      const chips = (await chipsOf(table)).slice(0, 2) as number[];
      expect(chips[0]! + chips[1]!).toBe(2 * POKER_MAX_BUY_IN);
      expect(table.status).toBe("playing");
    });

    it("goes back to waiting when a seat holds more chips than a hand can take, and says why", async () => {
      await start();
      const table = await open({ stake: 0 });
      await sara.ok(API.sitDown, {}, at(table));
      // The first hand leaves Ali with more chips than a seat may bring
      // into a hand. No table can be opened that gets there by play, so
      // the end of the hand is changed here.
      const finish = table.entry.finish!;
      vi.spyOn(table.entry, "finish").mockImplementationOnce((input) => {
        const end = finish(input);
        return {
          ...end,
          chips: end.chips!.map((chips, seat) =>
            seat === 0 ? POKER_MAX_STACK + 1 : chips,
          ),
        };
      });
      const errors: string[] = [];
      server.ctx.log.error = (message) => errors.push(message);
      await ali.ok(API.startGame, undefined, at(table));
      await finishHand(table);

      // The next hand cannot start. Before, the table stayed "in play"
      // with no hand, and people could only leave.
      await vi.waitFor(() => expect(table.status).toBe("waiting"));
      expect(table.game).toBeNull();
      const stuck = (await sara.ok(API.getTable, undefined, at(table))).table;
      expect(stuck).toMatchObject({
        status: "waiting",
        nextHandAt: null,
        stopped: { why: "stack_limit", seats: [0] },
        you: { canStart: false },
      });
      expect((await chipsOf(table))[0]).toBe(POKER_MAX_STACK + 1);
      const [stored] = await server.db
        .selectFrom("tables")
        .select("status")
        .execute();
      expect(stored).toEqual({ status: "waiting" });
      // Nobody can start it, and the host is told that it is not a fault.
      expect(await ali.fail(API.startGame, undefined, at(table))).toEqual({
        status: 409,
        code: "illegal_action",
      });
      expect(errors).toEqual([]);

      // The player with the chips leaves and takes them. The reason is
      // gone, and the others play on.
      await ali.ok(API.leaveTable, undefined, at(table));
      const seen = (await omid.ok(API.sitDown, {}, at(table))).table;
      expect(seen.stopped).toBeNull();
      await sara.ok(API.startGame, undefined, at(table));
      expect(table.status).toBe("playing");
      await finishHand(table);
      await vi.waitFor(() => expect(table.game).not.toBeNull());
      expect(
        (await sara.ok(API.getTable, undefined, at(table))).table.stopped,
      ).toBeNull();
    });

    it("takes the largest buy-in in money that the site allows", async () => {
      await start();
      // A currency with no decimals: one chip is one unit. The largest
      // amount of the protocol is then the largest buy-in in chips.
      await ali.ok(API.updateAdminSettings, { currency: "JPY" });
      const table = await open({
        stake: 1_000_000_000,
        options: { smallBlind: 500, bigBlind: 1000 },
      });
      expect(await chipsOf(table)).toEqual([
        POKER_MAX_BUY_IN,
        ...Array(5).fill(null),
      ]);
    });

    it("plays for nothing at a table with no buy-in", async () => {
      // One hand only: the next one must not start while the test looks.
      await start({ NEXT_HAND_SECONDS: "600" });
      const table = await open({ stake: 0 });
      // Play chips: 100 big blinds, worth nothing.
      expect((await sara.ok(API.sitDown, {}, at(table))).table.chipValue).toBe(
        0,
      );
      expect(await chipsOf(table)).toEqual([
        2000,
        2000,
        null,
        null,
        null,
        null,
      ]);
      await ali.ok(API.startGame, undefined, at(table));
      const result = await finishHand(table);
      await sara.ok(API.leaveTable, undefined, at(table));
      await ali.ok(API.leaveTable, undefined, at(table));
      // The stays are written, and no money moved.
      const stays = await visits();
      expect(stays).toHaveLength(2);
      for (const stay of stays) {
        expect(stay).toMatchObject({ buy_ins: 1, bought_in: 0, left_with: 0 });
      }
      // The sheet still counts the chips.
      const sheet = await storedSheet(table.id);
      expect(sheet.gone.map((one) => one.leftWith).sort()).toEqual(
        [result.seats[0]!.stack, result.seats[1]!.stack].sort(),
      );
    });
  });

  describe("the setup of a hand", () => {
    const table = {
      variant: "holdem",
      options: { smallBlind: 10, bigBlind: 20 },
      stake: STAKE,
      chipValue: CHIP,
    };
    const seat = (userId: string, chips = BUY_IN) => ({ userId, chips });
    const posts = (events: PokerEvent[]) =>
      events.flatMap((event) =>
        event.type === "blindPosted" ? [`${event.seat}:${event.blind}`] : [],
      );

    it("moves the button on, and makes a new player post a blind", () => {
      const three = [seat("a"), seat("b"), null, seat("c"), null, null];
      const first = hostedPoker.start({
        ...table,
        seats: three,
        carry: null,
        seed: "one",
      });
      // The first hand of a table: two blinds, and nobody else posts.
      expect(posts(first.step.events as PokerEvent[])).toHaveLength(2);
      expect(first.seatMap).toEqual([0, 1, 2, 3, 4, 5]);
      const button = (first.step.state as PokerState).button;
      expect([0, 1, 3]).toContain(button);

      const carry: PokerCarry = { button: 0, played: ["a", "b", "c"] };
      // A new player at seat 4, and "b" has no chips: the table gives
      // that seat no cards.
      const second = hostedPoker.start({
        ...table,
        seats: [seat("a"), null, null, seat("c"), seat("d"), null],
        carry,
        seed: "two",
      });
      const state = second.step.state as PokerState;
      // The button goes to the next seat with cards, over the holes.
      expect(state.button).toBe(3);
      expect(state.seats.map((one) => one !== null)).toEqual([
        true,
        false,
        false,
        true,
        true,
        false,
      ]);
      // Seat 4 is new: it puts in a blind, as the small blind seat or on
      // top of the two blinds.
      const blinds = posts(second.step.events as PokerEvent[]);
      expect(blinds.some((one) => one.startsWith("4:"))).toBe(true);
      expect(blinds).not.toContain("0:post");
      expect(blinds).not.toContain("3:post");
    });

    it("shows the end of a hand longer after a showdown, and for board cards turned at the end", () => {
      const scene = { boardCardMs: 7, showdownMs: 100 };
      const seats = [seat("a"), seat("b"), null, null, null, null];
      /** Play one hand with two ways to play, and ask how long to show it. */
      const showMs = (
        first: (view: PokerView) => unknown,
        second: (view: PokerView) => unknown,
      ) => {
        const hosted = hostPoker(scene);
        const started = hosted.start({
          ...table,
          seats,
          carry: null,
          seed: "the end of a hand",
        });
        let { state, events } = started.step as {
          state: PokerState;
          events: PokerEvent[];
        };
        while (poker.result(state) === null) {
          const [turn] = poker.seatsToAct(state);
          const how = turn === state.smallBlindSeat ? first : second;
          ({ state, events } = poker.apply(
            state,
            turn!,
            how(poker.view(state, turn!)) as never,
          ));
        }
        const end = hosted.finish!({
          state,
          result: poker.result(state)!,
          events,
          seats,
          seatMap: started.seatMap,
          carry: null,
        });
        return {
          showMs: end.showMs,
          showdown: (end.summary as { showdown: boolean }).showdown,
        };
      };
      const folder = () => ({ type: "fold" });
      // A fold: nothing to show beyond the usual wait.
      expect(showMs(folder, caller)).toEqual({ showMs: 0, showdown: false });
      // Checked down to the river: a showdown. The board came card by
      // card during the hand, none in the last step.
      expect(showMs(caller, caller)).toEqual({ showMs: 100, showdown: true });
      // All chips in before the flop, and called: the whole board comes
      // in the last step, five cards, and then the showdown.
      expect(showMs(shover, caller)).toEqual({
        showMs: 100 + 5 * 7,
        showdown: true,
      });
      // The real numbers: both sides read them from the protocol.
      expect(pokerHandEndMs({ boardCards: 5, showdown: true })).toBe(
        5 * 800 + 3000,
      );
    });

    it("draws the first button of a table from the seed of its first hand", () => {
      const seats = [seat("a"), seat("b"), seat("c"), seat("d"), null, null];
      const buttonOf = (seed: string) =>
        (
          hostedPoker.start({ ...table, seats, carry: null, seed }).step
            .state as PokerState
        ).button;
      const seen = new Set<number>();
      for (let i = 0; i < 40; i++) {
        const button = buttonOf(`seed ${i}`);
        // The same seed gives the same seat, every time.
        expect(buttonOf(`seed ${i}`)).toBe(button);
        seen.add(button);
      }
      // By chance: over many tables every player gets the first button,
      // and never an empty seat.
      expect([...seen].sort()).toEqual([0, 1, 2, 3]);
    });

    it("leaves the button and the players of the hand for the next one", () => {
      const started = hostedPoker.start({
        ...table,
        seats: [seat("a"), seat("b"), null, null, null, null],
        carry: { button: 0, played: ["a", "b"] },
        seed: "three",
      });
      // Play the hand to its end: everyone checks or calls.
      let state = started.step.state as PokerState;
      while (poker.result(state) === null) {
        const [turn] = poker.seatsToAct(state);
        state = poker.apply(
          state,
          turn!,
          caller(poker.view(state, turn!)) as never,
        ).state;
      }
      const end = hostedPoker.finish!({
        state,
        result: poker.result(state)!,
        events: [],
        seats: [seat("a"), seat("b"), null, null, null, null],
        seatMap: started.seatMap,
        carry: { button: 0, played: ["a", "b"] },
      });
      expect(end.carry).toEqual({ button: 1, played: ["a", "b"] });
      expect(end.chips!.slice(0, 2).reduce((sum, n) => sum! + n!, 0)).toBe(
        2 * BUY_IN,
      );
      expect(end.chips!.slice(2)).toEqual([null, null, null, null]);
      // A hand that went to the end is a showdown: the sheet says with
      // which hand the pot was won.
      expect(end.summary).toMatchObject({
        pot: expect.any(Number),
        showdown: true,
        pots: [
          {
            winners: expect.arrayContaining([
              expect.objectContaining({
                hand: expect.objectContaining({
                  category: expect.any(String),
                }),
              }),
            ]),
          },
        ],
      });
    });
  });
});
