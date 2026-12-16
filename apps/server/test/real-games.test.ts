import {
  API,
  type CreateTableRequest,
  type Debt,
  type HistoryGame,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultGames } from "../src/tables/registry.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;
type GameMessage = Extract<TableSocket["messages"][number], { type: "game" }>;
type Match = Extract<HistoryGame, { kind: "match" }>;
interface TeamResult {
  winner: number;
  score: number[];
}

const hokmTable: CreateTableRequest = {
  game: "hokm",
  variant: null,
  name: "Hokm night",
  visibility: "open",
  botsAllowed: true,
  voice: false,
  turnSeconds: null,
  stake: 2000,
  options: {},
};
const env = { BOT_DELAY_MS: "0", SEAT_GRACE_SECONDS: "600" };

/**
 * Real matches, played through the table host over real sockets, with
 * the games of the real server. Then the accounts, the history, the
 * stats and the leaderboard are read and checked against the results
 * the players were told.
 */
describe("the records of real games", () => {
  let server: TestServer;
  let sockets: TableSocket[];
  /** The browser and the id of each person. */
  let who: Record<string, { browser: Client; id: string }>;

  const start = async (database?: TestServer["database"]) => {
    server = await startTestServer({
      games: defaultGames({
        afterTrickMs: 2,
        afterHandMs: 4,
        afterCaptureMs: 1,
        afterLastCardMs: 1,
        afterCountMs: 2,
        trumpScene: { shownMs: 0, moveMs: 0 },
        deal: { roundMs: 0, endMs: 0 },
      }),
      env,
      listen: true,
      ...(database ? { database } : {}),
    });
    sockets = [];
  };
  const closeSockets = async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    sockets = [];
  };
  beforeEach(async () => {
    await start();
    const admin = await server.admin();
    who = {
      Ali: {
        browser: admin,
        id: (await admin.ok(API.getSession)).user!.id,
      },
    };
    for (const name of ["Sara", "Omid", "Mina"]) {
      const { browser, user } = await server.member(name);
      who[name] = { browser, id: user.id };
    }
  });
  afterEach(async () => {
    await closeSockets();
    await server.close();
  });

  const person = (name: string, guest = false) => ({
    id: who[name]!.id,
    name,
    guest,
  });
  const call = (name: string) => who[name]!.browser;
  const connect = (tableId: string, name: string) => {
    const socket = new TableSocket(server.address!, tableId, call(name));
    sockets.push(socket);
    return socket;
  };

  /**
   * Play for a person: whenever their newest picture of the game lists
   * something they may do, send the first of it, until the game is over.
   */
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
      if (next.type !== "game") return;
      const newest: GameMessage = socket.last("game")!;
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

  /**
   * Start a game at a table and play it for `players` until it is over.
   * `afterStart` runs once the game is in play. Returns what the players
   * were told at the end.
   */
  const playGame = async (
    tableId: string,
    host: string,
    players: string[],
    afterStart: () => Promise<unknown> = async () => {},
  ) => {
    const playing = players.map((name) => connect(tableId, name));
    await Promise.all(playing.map((s) => s.waitFor((m) => m.type === "table")));
    await call(host).ok(API.startGame, undefined, { tableId });
    await playing[0]!.waitFor((m) => m.type === "game");
    await afterStart();
    await Promise.all(playing.map((socket) => playFor(socket)));
    const overs = await Promise.all(
      playing.map((s) => s.waitFor((m) => m.type === "gameOver")),
    );
    for (const socket of playing) {
      expect(socket.messages.filter((m) => m.type === "error")).toEqual([]);
    }
    await closeSockets();
    const [over] = overs;
    if (over?.type !== "gameOver") throw new Error("The game is not over");
    return over;
  };

  /**
   * The accounts as this test expects them, kept apart from the server:
   * `owes.get("Sara>Ali")` is what Sara owes Ali. Money both ways is set
   * off, as the server does.
   */
  const owes = new Map<string, number>();
  const owe = (from: string, to: string, amount: number) => {
    const back = owes.get(`${to}>${from}`) ?? 0;
    const forth = (owes.get(`${from}>${to}`) ?? 0) + amount - back;
    owes.delete(`${to}>${from}`);
    owes.delete(`${from}>${to}`);
    if (forth > 0) owes.set(`${from}>${to}`, forth);
    if (forth < 0) owes.set(`${to}>${from}`, -forth);
  };
  beforeEach(() => owes.clear());
  /** What the others owe this person, less what they owe the others. */
  const expectedNet = (name: string) =>
    [...owes].reduce((sum, [pair, amount]) => {
      const [from, to] = pair.split(">");
      return sum + (to === name ? amount : 0) - (from === name ? amount : 0);
    }, 0);
  const debtText = (debt: Debt) => `${debt.from.name}>${debt.to.name}`;

  /** Check what everyone reads against what this test expects. */
  const checkTheBooks = async (names: string[]) => {
    let site = 0;
    for (const name of names) {
      const accounts = await call(name).ok(API.getAccounts);
      expect(accounts.net).toBe(expectedNet(name));
      for (const account of accounts.accounts) {
        const other = account.user.name;
        expect(account.balance).toBe(
          (owes.get(`${other}>${name}`) ?? 0) -
            (owes.get(`${name}>${other}`) ?? 0),
        );
        // Every total is the sum of its lines.
        const full = await call(name).ok(API.getAccount, undefined, {
          userId: account.user.id,
        });
        expect(full.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(
          account.balance,
        );
      }
      // The money of the matches in the history is the same money.
      const history = (await call(name).ok(API.getHistory)).games;
      expect(history.reduce((sum, game) => sum + game.net, 0)).toBe(
        accounts.net,
      );
      site += accounts.net;
    }
    expect(site).toBe(0);
  };

  it("counts real matches of Hokm: accounts, history, stats and leaderboard agree with the results", async () => {
    const four = ["Ali", "Sara", "Omid", "Mina"];
    const tableId = (await call("Ali").ok(API.createTable, hokmTable)).table.id;
    // Ali and Omid against Sara and Mina.
    await call("Sara").ok(API.sitDown, { seat: 1 }, { tableId });
    await call("Omid").ok(API.sitDown, { seat: 2 }, { tableId });
    await call("Mina").ok(API.sitDown, { seat: 3 }, { tableId });

    const ends = [
      await playGame(tableId, "Ali", four),
      await playGame(tableId, "Ali", four),
      // In the third match Mina leaves at the start. A bot plays her
      // seat to the end, and the result still counts for her.
      await playGame(tableId, "Ali", ["Ali", "Sara", "Omid"], () =>
        call("Mina").ok(API.leaveTable, undefined, { tableId }),
      ),
    ];
    const results = ends.map((end) => {
      expect(end.reason).toBe("finished");
      return end.result as TeamResult;
    });

    // Seats 0 and 2 are one team. The pairs are seats 0-1 and seats 2-3.
    for (const [index, { winner }] of results.entries()) {
      if (winner === 0) {
        owe("Sara", "Ali", 2000);
        owe("Mina", "Omid", 2000);
      } else {
        owe("Ali", "Sara", 2000);
        owe("Omid", "Mina", 2000);
      }
      // The slip of each match says the same.
      const slip = await call("Mina").ok(API.getGameAccounts, undefined, {
        gameId: ends[index]!.gameId,
      });
      expect(slip).toMatchObject({
        game: "hokm",
        tableName: "Hokm night",
        stake: 2000,
        reason: "finished",
        leftBy: null,
      });
      expect(slip.lines.map(debtText)).toEqual(
        winner === 0 ? ["Sara>Ali", "Mina>Omid"] : ["Ali>Sara", "Omid>Mina"],
      );
      expect(slip.lines.map((line) => line.amount)).toEqual([2000, 2000]);
    }
    await checkTheBooks(four);

    // The history of each person: the three matches, newest first, with
    // the score the players were told at the end.
    const wins = { Ali: 0, Sara: 0, Omid: 0, Mina: 0 } as Record<
      string,
      number
    >;
    for (const name of four) {
      const side = name === "Ali" || name === "Omid" ? 0 : 1;
      const history = (await call(name).ok(API.getHistory)).games as Match[];
      expect(history.map((game) => game.id)).toEqual(
        ends.map((end) => end.gameId).reverse(),
      );
      for (const [index, game] of [...history].reverse().entries()) {
        const { winner, score } = results[index]!;
        const won = winner === side;
        if (won) wins[name]! += 1;
        expect(game).toMatchObject({
          kind: "match",
          game: "hokm",
          tableName: "Hokm night",
          outcome: won ? "won" : "lost",
          net: won ? 2000 : -2000,
          stake: 2000,
          reason: "finished",
          side,
          score,
        });
        expect(game.players).toEqual([
          { user: person("Ali"), side: 0, playedBy: "person" },
          { user: person("Sara"), side: 1, playedBy: "person" },
          { user: person("Omid"), side: 0, playedBy: "person" },
          {
            user: person("Mina"),
            side: 1,
            playedBy: index === 2 ? "bot" : "person",
          },
        ]);
      }
      // The stats count the same matches.
      expect(await call(name).ok(API.getStats)).toMatchObject({
        games: {
          hokm: {
            played: 3,
            won: wins[name],
            lost: 3 - wins[name]!,
            net: expectedNet(name),
          },
        },
      });
    }
    // The leaderboard has all four, the most wins first.
    const board = await call("Ali").ok(API.getLeaderboard, undefined, {
      game: "hokm",
    });
    expect(board).toMatchObject({ players: 4, memberCount: 4 });
    expect(board.rows.map((row) => row.totals.won)).toEqual(
      Object.values(wins).sort((a, b) => b - a),
    );
    for (const row of board.rows) {
      expect(row.totals).toEqual({
        played: 3,
        won: wins[row.user.name],
        lost: 3 - wins[row.user.name]!,
        net: expectedNet(row.user.name),
      });
    }
    expect(
      await call("Omid").ok(API.getLeaderboard, undefined, { game: "all" }),
    ).toEqual({
      ...board,
      game: "all",
      you: board.rows.find((row) => row.user.name === "Omid"),
    });
  }, 180_000);

  it("counts a match that a player left, with a guest at the table, also when the server stops right after", async () => {
    // A table with no bots. Sara and Omid against Ali and the guest Nima.
    const tableId = (
      await call("Sara").ok(API.createTable, {
        ...hokmTable,
        name: "No bots",
        botsAllowed: false,
        stake: 500,
      })
    ).table.id;
    await call("Ali").ok(API.sitDown, { seat: 1 }, { tableId });
    await call("Omid").ok(API.sitDown, { seat: 2 }, { tableId });
    await call("Sara").ok(
      API.inviteToTable,
      { email: "nima@example.com" },
      { tableId },
    );
    const guest = server.client();
    const { user } = await guest.ok(API.joinAsGuest, {
      token: linkToken(server.mailer.last("nima@example.com")),
      name: "Nima",
      locale: "en",
    });
    who.Nima = { browser: guest, id: user.id };
    await guest.ok(API.sitDown, { seat: 3 }, { tableId });

    // The match starts, and Omid leaves. The match cannot go on.
    const watching = connect(tableId, "Ali");
    await watching.waitFor((m) => m.type === "table");
    await call("Sara").ok(API.startGame, undefined, { tableId });
    await watching.waitFor((m) => m.type === "game");
    await call("Omid").ok(API.leaveTable, undefined, { tableId });
    const over = await watching.waitFor((m) => m.type === "gameOver");
    if (over.type !== "gameOver") throw new Error("The game is not over");
    expect(over).toMatchObject({ reason: "player_left", result: null });

    // The server stops before anyone asked for the accounts, and starts
    // again. The match is counted at the first look, and only once.
    await closeSockets();
    await server.stop();
    await start(server.database);
    for (const name of Object.keys(who)) {
      const again = server.client();
      again.cookie = who[name]!.browser.cookie;
      who[name]!.browser = again;
    }

    // The one who left owes the stake to each player of the other team.
    // His partner Sara owes nothing.
    owe("Omid", "Ali", 500);
    owe("Omid", "Nima", 500);
    for (const name of ["Nima", "Ali", "Sara"]) {
      const slip = await call(name).ok(API.getGameAccounts, undefined, {
        gameId: over.gameId,
      });
      expect(slip).toEqual({
        gameId: over.gameId,
        game: "hokm",
        tableName: "No bots",
        stake: 500,
        reason: "player_left",
        leftBy: person("Omid"),
        lines: [
          { from: person("Omid"), to: person("Ali"), amount: 500 },
          { from: person("Omid"), to: person("Nima", true), amount: 500 },
        ],
      });
    }
    await checkTheBooks(["Ali", "Sara", "Omid", "Nima"]);
    await checkTheBooks(["Ali", "Sara", "Omid", "Nima"]);

    expect((await call("Omid").ok(API.getAccounts)).iOwe).toBe(1000);
    expect((await call("Sara").ok(API.getAccounts)).accounts).toEqual([]);
    // The guest sees what Omid owes them, and nothing between others.
    const guestAccounts = await call("Nima").ok(API.getAccounts);
    expect(guestAccounts).toMatchObject({ owedToMe: 500, iOwe: 0, others: [] });
    expect(guestAccounts.accounts[0]).toMatchObject({
      user: person("Omid"),
      balance: 500,
      games: 1,
    });

    // Won, lost or neither, for each of the four.
    for (const [name, outcome, net] of [
      ["Omid", "lost", -1000],
      ["Ali", "won", 500],
      ["Nima", "won", 500],
      ["Sara", "even", 0],
    ] as const) {
      const [game] = (await call(name).ok(API.getHistory)).games as Match[];
      expect(game).toMatchObject({
        id: over.gameId,
        outcome,
        net,
        reason: "player_left",
        score: null,
      });
      expect(game!.players[2]).toEqual({
        user: person("Omid"),
        side: 0,
        playedBy: "nobody",
      });
      expect((await call(name).ok(API.getStats)).games.hokm).toEqual({
        played: 1,
        won: outcome === "won" ? 1 : 0,
        lost: outcome === "lost" ? 1 : 0,
        net,
      });
    }
    // The guest is not on the leaderboard.
    const board = await call("Ali").ok(API.getLeaderboard, undefined, {
      game: "hokm",
    });
    expect(board.rows.map((row) => row.user.name)).toEqual([
      "Ali",
      "Sara",
      "Omid",
    ]);

    // Ali marks a part as paid. The guest marks all of it.
    expect(
      (
        await call("Ali").ok(
          API.markPaid,
          { amount: 200 },
          { userId: who.Omid!.id },
        )
      ).balance,
    ).toBe(300);
    owe("Ali", "Omid", 200);
    expect(
      (
        await call("Nima").ok(
          API.markPaid,
          { amount: 500 },
          { userId: who.Omid!.id },
        )
      ).balance,
    ).toBe(0);
    owe("Nima", "Omid", 500);
    expect((await call("Omid").ok(API.getAccounts)).iOwe).toBe(300);
    expect(expectedNet("Omid")).toBe(-300);

    // In the database: every counted game adds up to zero.
    const games = await server.db.selectFrom("games").select("id").execute();
    expect(games).toHaveLength(1);
    const results = await server.db
      .selectFrom("game_results")
      .select(["game_id", "net"])
      .execute();
    expect(results).toHaveLength(4);
    expect(results.reduce((sum, row) => sum + row.net, 0)).toBe(0);
    expect(
      await server.db.selectFrom("game_records").select("game_id").execute(),
    ).toEqual([{ game_id: over.gameId }]);
  }, 60_000);

  it("counts a real match of Charbarg for two", async () => {
    const tableId = (
      await call("Ali").ok(API.createTable, {
        ...hokmTable,
        game: "charbarg",
        name: "Charbarg for two",
        botsAllowed: false,
        stake: 500,
        seats: 2,
      })
    ).table.id;
    await call("Sara").ok(API.sitDown, { seat: 1 }, { tableId });
    const over = await playGame(tableId, "Ali", ["Ali", "Sara"]);
    expect(over.reason).toBe("finished");
    const { winner, score } = over.result as TeamResult;
    const [first, second] = winner === 0 ? ["Ali", "Sara"] : ["Sara", "Ali"];

    owe(second!, first!, 500);
    expect(
      (
        await call("Omid").ok(API.getGameAccounts, undefined, {
          gameId: over.gameId,
        })
      ).lines,
    ).toEqual([{ from: person(second!), to: person(first!), amount: 500 }]);
    await checkTheBooks(["Ali", "Sara"]);
    const [game] = (await call(first!).ok(API.getHistory)).games as Match[];
    expect(game).toMatchObject({
      game: "charbarg",
      outcome: "won",
      net: 500,
      side: winner,
      score,
      players: [
        { user: person("Ali"), side: 0, playedBy: "person" },
        { user: person("Sara"), side: 1, playedBy: "person" },
      ],
    });
    expect(
      (
        await call("Ali").ok(API.getLeaderboard, undefined, {
          game: "charbarg",
        })
      ).rows.map((row) => [row.user.name, row.totals.won, row.totals.net]),
    ).toEqual([
      [first, 1, 500],
      [second, 0, -500],
    ]);
  }, 120_000);
});
