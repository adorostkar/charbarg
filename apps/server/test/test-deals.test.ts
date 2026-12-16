import type { PokerView, SpadesState, TwentyOneState } from "@charbarg/engine";
import { API, type CreateTableRequest, type GameId } from "@charbarg/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/cli.ts";
import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import { defaultGames } from "../src/tables/registry.ts";
import type { Table } from "../src/tables/table.ts";
import { type Client, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/** No waits for people: a test plays a hand in a moment. */
const QUICK = {
  afterTrickMs: 0,
  afterHandMs: 0,
  afterCaptureMs: 0,
  afterSurMs: 0,
  afterLastCardMs: 0,
  afterCountMs: 0,
  perShodamLevelMs: 0,
  shelemAllPassed: { callsMs: 0, noteMs: 0 },
  trumpScene: { shownMs: 0, moveMs: 0 },
  deal: { roundMs: 0, endMs: 0 },
  hakemSearch: { startMs: 0, cardMs: 0, doneMs: 0 },
  pokerHandEnd: { boardCardMs: 0, showdownMs: 0 },
};
const base: CreateTableRequest = {
  game: "hokm",
  variant: null,
  name: "A story",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 0,
  options: {},
};
const tables: Record<string, Partial<CreateTableRequest>> = {
  hokm: { game: "hokm" },
  shelem: { game: "shelem" },
  spades: { game: "spades" },
  charbarg: { game: "charbarg", seats: 3 },
  poker: {
    game: "poker",
    variant: "holdem",
    seats: 4,
    options: { smallBlind: 1, bigBlind: 2 },
  },
};

describe("deals that repeat on a test server", () => {
  let server: TestServer;
  let ali: Client;
  let aliId: string;
  afterEach(() => server.close());

  /** A test server. With a seed, it is not an https site. */
  const start = async (seed?: string) => {
    server = await startTestServer({
      games: defaultGames(QUICK),
      env: {
        BOT_DELAY_MS: "0",
        NEXT_HAND_SECONDS: "600",
        ...(seed === undefined
          ? {}
          : { TEST_DEAL_SEED: seed, PUBLIC_URL: "http://localhost:3000" }),
      },
    });
    ali = await server.admin();
    aliId = (await ali.ok(API.getSession)).user!.id;
  };
  const seedsOf = async () =>
    (
      await server.db
        .selectFrom("games")
        .select("seed")
        .orderBy("started_at")
        .execute()
    ).map((row) => row.seed);

  /**
   * One story: Ali opens a table of a game, with bots, and plays what
   * his view lists first, for some steps. Then he leaves, so the table
   * closes. Returns everything that happened: the cards he saw and the
   * events of every step.
   */
  const story = async (game: string, steps = 40) => {
    const { table: made } = await ali.ok(API.createTable, {
      ...base,
      ...tables[game],
    });
    const here = { tableId: made.id };
    const table: Table = server.lobby.get(made.id)!;
    if (game === "poker") {
      for (let i = 0; i < 3; i++) await ali.ok(API.addBot, {}, here);
    }
    const told: { seq: number; events: unknown[] }[] = [];
    await table.connect({
      user: await server.db
        .selectFrom("users")
        .selectAll()
        .where("id", "=", aliId)
        .executeTakeFirstOrThrow(),
      send(message) {
        if (message.type !== "game") return;
        told.push({ seq: message.seq, events: message.events });
      },
      close() {},
    });
    await ali.ok(API.startGame, undefined, here);
    const run = table.game!;
    const first = run.view(aliId);
    for (let played = 0; played < steps && table.game === run;) {
      const view = run.view(aliId) as PokerView;
      const [legal] = view.legalActions;
      if (!legal) {
        // The bots play. Wait for the turn to come back.
        await new Promise((resolve) => setTimeout(resolve, 1));
        continue;
      }
      // A range is not an action: bet the least, and put down the first
      // cards that may be put down.
      const range = legal as { type: string; min?: number } & Record<
        string,
        unknown
      >;
      const action =
        range.min !== undefined
          ? { type: range.type, amount: range.min }
          : range.type === "discard"
            ? {
                type: "discard",
                cards: (range.from as string[]).slice(0, range.count as number),
              }
            : range.type === "draw"
              ? { type: "draw", discard: [] }
              : legal;
      await table.act(aliId, run.id, run.seq, action);
      played += 1;
    }
    // The bots play on after the last step of Ali. Wait until it is his
    // turn again, or the game is over, and until the newest step was
    // told, so that the story always ends at the same place.
    const settled = () =>
      (table.game !== run ||
        (run.view(aliId) as PokerView).legalActions.length > 0) &&
      (told.at(-1) as { seq: number }).seq === run.seq;
    while (!settled()) await new Promise((resolve) => setTimeout(resolve, 1));
    const all = structuredClone(told);
    await ali.ok(API.leaveTable, undefined, here);
    return { first, told: all };
  };

  it.each(Object.keys(tables))(
    "deals %s the same every time, and lets its bots choose the same",
    async (game) => {
      await start("story-1");
      const one = await story(game);
      const two = await story(game);
      // Two tables, each with its first game: the same cards, and the
      // same steps of the person and of the bots.
      expect(two.first).toEqual(one.first);
      expect(two.told).toEqual(one.told);
      expect(one.told.length).toBeGreaterThan(10);
      const [seedOne, seedTwo] = await seedsOf();
      expect(seedTwo).toBe(seedOne);
      await server.close();

      // A server that is started anew gives the same again.
      await start("story-1");
      const again = await story(game);
      expect(again.first).toEqual(one.first);
      expect(again.told).toEqual(one.told);
      await server.close();

      // Another value of the setting gives other cards.
      await start("story-2");
      const other = await story(game);
      expect(other.first).not.toEqual(one.first);
      expect(await seedsOf()).not.toContain(seedOne);
    },
    60_000,
  );

  it("gives each game of a table its own cards, by its number at the table", async () => {
    await start("story-1");
    // Four people at a Spades table with no bots.
    const { table: made } = await ali.ok(API.createTable, {
      ...base,
      game: "spades",
      botsAllowed: false,
    });
    const here = { tableId: made.id };
    const table = server.lobby.get(made.id)!;
    const others: Client[] = [];
    for (const name of ["Sara", "Omid", "Mina"]) {
      const { browser } = await server.member(name);
      await browser.ok(API.sitDown, {}, here);
      others.push(browser);
    }
    const sara = others[0]!;
    const dealt: string[][][] = [];
    for (let game = 1; game <= 3; game++) {
      await ali.ok(API.startGame, undefined, here);
      dealt.push(structuredClone((table.game!.state as SpadesState).hands));
      // Sara leaves: the match ends early. She sits down again.
      await sara.ok(API.leaveTable, undefined, here);
      expect(table.status).toBe("waiting");
      await sara.ok(API.sitDown, {}, here);
    }
    // A game that ended early counts too: three games, three deals.
    expect(dealt[1]).not.toEqual(dealt[0]);
    expect(dealt[2]).not.toEqual(dealt[1]);
    expect(dealt[2]).not.toEqual(dealt[0]);
    expect(new Set(await seedsOf()).size).toBe(3);
    // Each is the deal that the command shows for that number.
    for (const [index, hands] of dealt.entries()) {
      const lines: string[] = [];
      await runCli(
        [
          "show-deal",
          "--seed",
          "story-1",
          "--game",
          "spades",
          "--game-number",
          String(index + 1),
        ],
        {
          env: {},
          out: (line) => lines.push(line),
          askPassword: async () => "",
        },
      );
      expect((JSON.parse(lines.join("\n")) as SpadesState).hands).toEqual(
        hands,
      );
    }
  });

  it("keeps the secret random seed when the setting is not set", async () => {
    await start();
    const one = await story("spades", 5);
    const two = await story("spades", 5);
    const seeds = await seedsOf();
    expect(seeds).toHaveLength(2);
    // 256 random bits each, and not the same.
    for (const seed of seeds) expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(seeds[0]).not.toBe(seeds[1]);
    expect(two.first).not.toEqual(one.first);
    expect(loadConfig({}).testDealSeed).toBeNull();
  });

  it("is refused on a real site, and says in the log that the cards are not secret", () => {
    const off = loadConfig({});
    expect(off.testDealSeed).toBeNull();
    // An empty value means "not set".
    expect(loadConfig({ TEST_DEAL_SEED: "" }).testDealSeed).toBeNull();
    // The default address is http://localhost:3000.
    expect(loadConfig({ TEST_DEAL_SEED: "story-1" }).testDealSeed).toBe(
      "story-1",
    );
    for (const PUBLIC_URL of [
      "https://cards.example.com",
      "https://localhost:3000",
    ]) {
      expect(() =>
        loadConfig({ TEST_DEAL_SEED: "story-1", PUBLIC_URL }),
      ).toThrow(/TEST_DEAL_SEED is for a test server only.*https PUBLIC_URL/);
      expect(loadConfig({ PUBLIC_URL }).testDealSeed).toBeNull();
    }

    const said: string[] = [];
    const log = {
      info: () => {},
      warn: (message: string) => said.push(message),
      error: () => {},
    };
    const parts = {
      db: null as never,
      mailer: null as never,
      now: Date.now,
      log,
    };
    createContext({
      ...parts,
      config: loadConfig({ TEST_DEAL_SEED: "story-1" }),
    });
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("THE CARDS ARE NOT SECRET");
    // A server without the setting says nothing.
    createContext({ ...parts, config: off });
    expect(said).toHaveLength(1);
    // The afterEach hook closes a server: give it one.
    return start();
  });

  describe("the command that shows a deal", () => {
    const show = async (...args: string[]) => {
      const lines: string[] = [];
      const code = await runCli(["show-deal", ...args], {
        env: {},
        out: (line) => lines.push(line),
        askPassword: async () => "",
      });
      return { code, text: lines.join("\n") };
    };
    const stateAtStart = async (
      game: GameId,
      changes: Partial<CreateTableRequest> = {},
    ) => {
      const { table } = await ali.ok(API.createTable, {
        ...base,
        game,
        ...changes,
      });
      await ali.ok(API.startGame, undefined, { tableId: table.id });
      return server.lobby.get(table.id)!.game!.state;
    };

    it("shows the cards that a table on the test server then gets", async () => {
      await start("story-7");
      // A match game: every seat plays.
      const shown = await show("--seed", "story-7", "--game", "spades");
      expect(shown.code).toBe(0);
      const spades = (await stateAtStart("spades")) as SpadesState;
      const told = JSON.parse(shown.text) as SpadesState;
      expect(told.hands).toEqual(spades.hands);
      expect(told.dealer).toBe(spades.dealer);
      expect(told.turn).toBe(spades.turn);
      // The random source of the game is not shown.
      expect(shown.text).not.toContain('"rng"');
      // A hand of cards is one line.
      expect(shown.text).toContain(
        `[${spades.hands[0]!.map((card) => `"${card}"`).join(", ")}]`,
      );
      await ali.ok(API.leaveTable, undefined, {
        tableId: (await ali.ok(API.listTables)).tables[0]!.id,
      });

      // 21 with one person at seat 0: the shoe, in the order of dealing.
      const one = await show(
        "--seed",
        "story-7",
        "--game",
        "twenty-one",
        "--players",
        "0",
      );
      const round = (await stateAtStart("twenty-one", {
        botsAllowed: false,
      })) as TwentyOneState;
      const shoe = (JSON.parse(one.text) as TwentyOneState).shoe.cards;
      expect(shoe.slice(0, 24)).toEqual(round.shoe.cards.slice(0, 24));
      expect(shoe[24]).toBe("... and 288 more");
    });

    it("shows another deal for another seed, and for another game of the table", async () => {
      await start();
      const hands = async (...args: string[]) =>
        (
          JSON.parse((await show("--game", "hokm", ...args)).text) as {
            hands: string[][];
          }
        ).hands;
      const first = await hands("--seed", "story-1");
      expect(first).toHaveLength(4);
      expect(await hands("--seed", "story-1")).toEqual(first);
      expect(await hands("--seed", "story-1", "--game-number", "1")).toEqual(
        first,
      );
      expect(await hands("--seed", "story-2")).not.toEqual(first);
      expect(
        await hands("--seed", "story-1", "--game-number", "2"),
      ).not.toEqual(first);
    });

    it("says what is wrong with a call it cannot answer", async () => {
      await start();
      expect(await show("--game", "hokm")).toEqual({
        code: 1,
        text: "Cannot show this deal. show-deal needs --seed.",
      });
      const chess = await show("--seed", "x", "--game", "chess");
      expect(chess.code).toBe(1);
      expect(chess.text).toContain("--game must be one of: hokm, shelem");
      const seats = await show("--seed", "x", "--game", "hokm", "--seats", "3");
      expect(seats.code).toBe(1);
      expect(seats.text).toContain("Hokm needs 4 seats");
    });
  });
});
