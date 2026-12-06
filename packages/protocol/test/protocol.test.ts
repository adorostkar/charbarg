import { describe, expect, it } from "vitest";
import {
  AccountLine,
  AccountResponse,
  AccountsResponse,
  API,
  CreateTableRequest,
  Debt,
  DisplayName,
  fillPath,
  GameAccountsResponse,
  HistoryGame,
  HistoryResponse,
  LEADERBOARD_GAMES,
  LeaderboardFilter,
  LeaderboardResponse,
  LoginRequest,
  MarkPaidRequest,
  Person,
  seatRange,
  SignUpRequest,
  StatsResponse,
  TableAccountsResponse,
  TableClientMessage,
  TablePlayer,
  TableName,
  TableServerMessage,
  type TableInfo,
} from "../src/index.ts";

const hokmTable = {
  game: "hokm",
  variant: null,
  name: "Friday night",
  visibility: "open",
  botsAllowed: true,
  voice: true,
  turnSeconds: 20,
  stake: 2000,
  options: {},
};

describe("accounts", () => {
  it("trims an email and makes it lower case", () => {
    const login = LoginRequest.parse({
      email: "  Ali@Example.COM ",
      password: "x",
    });
    expect(login.email).toBe("ali@example.com");
  });

  it("takes a name of one line only, with no control character in it", () => {
    for (const Name of [DisplayName, TableName]) {
      // Spaces and line breaks at both ends are cut off.
      expect(Name.parse("  Mina \n")).toBe("Mina");
      // Persian with its joiner that has no width, and other scripts.
      for (const name of ["می‌نا", "Zoë O'Neil", "李", "Ali 🙂"]) {
        expect(Name.parse(name)).toBe(name);
      }
      for (const name of [
        "Admin\n\nLog in: evil.example/x",
        "A\rB",
        "A\tB",
        "A\u0000B",
        "A\u001bB",
        "A\u007fB",
        "A\u0085B",
        "A\u2028B",
        "A\u2029B",
        "",
        "   ",
        "x".repeat(41),
      ]) {
        expect(Name.safeParse(name).success, JSON.stringify(name)).toBe(false);
      }
    }
  });

  it("takes the marks that turn the text around out of a name", () => {
    for (const Name of [DisplayName, TableName]) {
      // A name that reads "Aliexe.gpj" but shows as "Alijpg.exe".
      expect(Name.parse("Ali\u202Egpj.exe")).toBe("Aligpj.exe");
      expect(Name.parse("\u2066Sara\u2069")).toBe("Sara");
      expect(Name.parse(" \u202B Mina \u202C ")).toBe("Mina");
      for (let code = 0x202a; code <= 0x202e; code++) {
        expect(Name.parse(`A${String.fromCodePoint(code)}B`)).toBe("AB");
      }
      for (let code = 0x2066; code <= 0x2069; code++) {
        expect(Name.parse(`A${String.fromCodePoint(code)}B`)).toBe("AB");
      }
      // The joiner of Persian stays: the name needs it.
      expect(Name.parse("می\u200Cنا")).toBe("می\u200Cنا");
      // Nothing is left of a name of marks only.
      expect(Name.safeParse("\u202E\u2066 \u2069").success).toBe(false);
      // The length is counted without them.
      expect(Name.parse("\u202E" + "x".repeat(40))).toBe("x".repeat(40));
    }
  });

  it("refuses a bad email and a short new password", () => {
    expect(
      LoginRequest.safeParse({ email: "ali", password: "x" }).success,
    ).toBe(false);
    const signUp = {
      token: "t".repeat(32),
      name: "Ali",
      password: "short",
      locale: "fa",
    };
    expect(SignUpRequest.safeParse(signUp).success).toBe(false);
    expect(
      SignUpRequest.safeParse({ ...signUp, password: "long enough" }).success,
    ).toBe(true);
  });
});

describe("new table", () => {
  it("accepts a Hokm table", () => {
    expect(CreateTableRequest.parse(hokmTable).name).toBe("Friday night");
  });

  it("wants a variant for poker and none for other games", () => {
    const poker = { ...hokmTable, game: "poker" };
    expect(CreateTableRequest.safeParse(poker).success).toBe(false);
    expect(
      CreateTableRequest.safeParse({ ...poker, variant: "holdem" }).success,
    ).toBe(true);
    expect(
      CreateTableRequest.safeParse({ ...poker, variant: "bridge" }).success,
    ).toBe(false);
    expect(
      CreateTableRequest.safeParse({ ...hokmTable, variant: "holdem" }).success,
    ).toBe(false);
  });

  it("allows no stake and no bots at a 21 table", () => {
    const twentyOne = {
      ...hokmTable,
      game: "twenty-one",
      botsAllowed: false,
      stake: 0,
    };
    expect(CreateTableRequest.safeParse(twentyOne).success).toBe(true);
    expect(
      CreateTableRequest.safeParse({ ...twentyOne, stake: 100 }).success,
    ).toBe(false);
    expect(
      CreateTableRequest.safeParse({ ...twentyOne, botsAllowed: true }).success,
    ).toBe(false);
  });

  it("lets the host choose the number of seats where the game has a range", () => {
    const ok = (change: object) =>
      CreateTableRequest.safeParse({ ...hokmTable, ...change }).success;
    // No number means the most seats. Hokm has 4 and nothing else.
    expect(CreateTableRequest.parse(hokmTable).seats).toBeUndefined();
    expect([3, 4, 5].map((seats) => ok({ seats }))).toEqual([
      false,
      true,
      false,
    ]);
    const charbarg = { game: "charbarg" };
    expect(
      [1, 2, 3, 4, 5, 2.5].map((seats) => ok({ ...charbarg, seats })),
    ).toEqual([false, true, true, true, false, false]);
    // Poker: up to 9 seats, but Five-Card Draw only up to 6.
    const poker = { game: "poker", variant: "holdem" };
    const draw = { game: "poker", variant: "five-card-draw" };
    expect([1, 2, 6, 9, 10].map((seats) => ok({ ...poker, seats }))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
    expect([2, 6, 7, 9].map((seats) => ok({ ...draw, seats }))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(seatRange("poker", "omaha")).toEqual({ min: 2, max: 9 });
    expect(seatRange("poker", "five-card-draw")).toEqual({ min: 2, max: 6 });
    expect(seatRange("twenty-one", null)).toEqual({ min: 5, max: 5 });
  });

  it("carries the settings of the game as plain JSON", () => {
    const shelem = {
      ...hokmTable,
      game: "shelem",
      options: { strict: false, triplePenalty: true, blinds: [1, 2] },
    };
    expect(CreateTableRequest.parse(shelem).options).toEqual(shelem.options);
    for (const options of [undefined, null, [], "x", { when: new Date() }]) {
      expect(
        CreateTableRequest.safeParse({ ...hokmTable, options }).success,
      ).toBe(false);
    }
  });

  it("refuses a negative stake, a part of a cent and a timer of 1 second", () => {
    for (const change of [{ stake: -1 }, { stake: 0.5 }, { turnSeconds: 1 }]) {
      expect(
        CreateTableRequest.safeParse({ ...hokmTable, ...change }).success,
      ).toBe(false);
    }
    expect(
      CreateTableRequest.safeParse({ ...hokmTable, turnSeconds: null }).success,
    ).toBe(true);
  });
});

describe("table socket", () => {
  it("reads the three messages a player may send", () => {
    const messages = [
      { type: "action", id: "a1", gameId: "g1", seq: 3, action: { take: 1 } },
      { type: "chat", text: "  hello  " },
      { type: "reaction", reaction: "nice-one" },
    ];
    const parsed = messages.map((m) => TableClientMessage.parse(m));
    expect(parsed[1]).toEqual({ type: "chat", text: "hello" });
  });

  it("refuses an unknown reaction, an empty chat line and an unknown type", () => {
    for (const message of [
      { type: "reaction", reaction: "boo" },
      { type: "chat", text: "   " },
      { type: "chat", text: "x".repeat(501) },
      { type: "sit", seat: 1 },
    ]) {
      expect(TableClientMessage.safeParse(message).success).toBe(false);
    }
  });

  it("reads a table message and a game message from the server", () => {
    const table: TableInfo = {
      id: "t1",
      ...CreateTableRequest.parse(hokmTable),
      host: { id: "u1", name: "Ali" },
      status: "playing",
      seats: [
        {
          kind: "person",
          user: { id: "u1", name: "Ali" },
          guest: false,
          connected: true,
          keptUntil: null,
          chips: null,
        },
        { kind: "bot", standsInFor: null, chips: null },
        { kind: "empty" },
        { kind: "bot", standsInFor: { id: "u2", name: "Sara" }, chips: null },
      ],
      sheet: null,
      chipValue: null,
      nextHandAt: null,
      stopped: null,
      watchers: [],
      createdAt: 1,
      you: {
        seat: 0,
        isHost: true,
        canSit: false,
        canStart: false,
        canInvite: true,
        canArrange: false,
        invited: null,
        left: null,
      },
    };
    expect(TableServerMessage.parse({ type: "table", table })).toEqual({
      type: "table",
      table,
    });
    const game = {
      type: "game",
      gameId: "g1",
      seq: 0,
      seatMap: [0, 1, 2, 3],
      players: [
        { user: { id: "u1", name: "Ali" }, left: false },
        { user: null, left: false },
        null,
        { user: { id: "u2", name: "Sara" }, left: true },
      ],
      timedOut: [],
      view: { viewer: 0, legalActions: [] },
      events: [],
      turn: [{ seat: 0, deadline: null }],
      now: 5,
    };
    expect(TableServerMessage.parse(game)).toEqual(game);
  });
});

describe("who owes whom", () => {
  const ali = { id: "u1", name: "Ali", guest: false };
  const nima = { id: "u2", name: "Nima", guest: true };

  it("reads my accounts, with a guest among the people", () => {
    const accounts = {
      owedToMe: 2000,
      iOwe: 500,
      net: 1500,
      accounts: [
        { user: nima, balance: 2000, games: 1, lastAt: 9 },
        { user: ali, balance: -500, games: 3, lastAt: 5 },
        { user: ali, balance: 0, games: 2, lastAt: 1 },
      ],
      others: [{ from: nima, to: ali, amount: 700 }],
    };
    expect(AccountsResponse.parse(accounts)).toEqual(accounts);
    // A person in the records always says if they are a guest.
    expect(Person.safeParse({ id: "u1", name: "Ali" }).success).toBe(false);
  });

  it("reads a game line and a payment line, with their signs", () => {
    const lines = [
      { kind: "payment", id: "l2", at: 9, amount: -500, markedBy: ali },
      {
        kind: "game",
        id: "l1",
        at: 5,
        amount: 2000,
        gameId: "g1",
        game: "hokm",
        tableName: "Friday night",
      },
    ];
    const account = { user: nima, balance: 1500, lines };
    expect(AccountResponse.parse(account)).toEqual(account);
    // A line from a poker table has the table, and no game.
    const fromTable = {
      kind: "table",
      id: "l3",
      at: 7,
      amount: -4000,
      tableId: "t1",
      game: "poker",
      tableName: "Slow Hold'em",
    };
    expect(AccountLine.parse(fromTable)).toEqual(fromTable);
    expect(
      AccountLine.safeParse({ ...fromTable, tableId: undefined }).success,
    ).toBe(false);
    for (const line of [
      { ...lines[0], kind: "gift" },
      { ...lines[0], markedBy: undefined },
      { ...lines[1], game: "bridge" },
      { ...lines[1], amount: 0.5 },
    ]) {
      expect(AccountLine.safeParse(line).success).toBe(false);
    }
  });

  it("takes only a whole amount above zero as paid, and as a debt", () => {
    expect(MarkPaidRequest.parse({ amount: 1 })).toEqual({ amount: 1 });
    for (const amount of [0, -1, 1.5, "10", null, undefined]) {
      expect(MarkPaidRequest.safeParse({ amount }).success).toBe(false);
      expect(Debt.safeParse({ from: ali, to: nima, amount }).success).toBe(
        false,
      );
    }
  });

  it("reads the slip of a game that a player left", () => {
    const slip = {
      gameId: "g1",
      game: "hokm",
      tableName: "Friday night",
      stake: 2000,
      reason: "player_left",
      leftBy: nima,
      lines: [{ from: nima, to: ali, amount: 2000 }],
    };
    expect(GameAccountsResponse.parse(slip)).toEqual(slip);
    expect(
      GameAccountsResponse.safeParse({ ...slip, reason: "bored" }).success,
    ).toBe(false);
    expect(fillPath(API.markPaid.path, { userId: "u2" })).toBe(
      "/api/accounts/u2/payments",
    );
    expect(fillPath(API.getGameAccounts.path, { gameId: "g1" })).toBe(
      "/api/games/g1/accounts",
    );
  });
});

describe("the slip of a poker table", () => {
  const ali = { id: "u1", name: "Ali", guest: false };
  const nima = { id: "u2", name: "Nima", guest: true };
  const slip = {
    tableId: "t1",
    game: "poker",
    tableName: "Slow Hold'em",
    closedAt: 9,
    chipValue: 100,
    players: [
      {
        user: ali,
        buyIns: 2,
        boughtIn: 20000,
        leftWith: 26000,
        net: 6000,
        settled: 4500,
      },
      {
        user: nima,
        buyIns: 1,
        boughtIn: 10000,
        leftWith: 5500,
        net: -4500,
        settled: -4500,
      },
    ],
    lines: [{ from: nima, to: ali, amount: 4500 }],
  };

  it("reads who won and lost, and who owes whom", () => {
    expect(TableAccountsResponse.parse(slip)).toEqual(slip);
    // Play chips: a chip is worth nothing, and nothing is owed.
    expect(
      TableAccountsResponse.parse({ ...slip, chipValue: 0, lines: [] }).lines,
    ).toEqual([]);
    expect(fillPath(API.getTableAccounts.path, { tableId: "t1" })).toBe(
      "/api/tables/t1/accounts",
    );
  });

  it("refuses a player with a part of a unit, or a buy-in below zero", () => {
    const [player] = slip.players;
    for (const change of [
      { net: 0.5 },
      { settled: "4500" },
      { boughtIn: -1 },
      { leftWith: -1 },
      { buyIns: 1.5 },
      { user: { id: "u1", name: "Ali" } },
    ]) {
      expect(TablePlayer.safeParse({ ...player, ...change }).success).toBe(
        false,
      );
    }
    expect(
      TableAccountsResponse.safeParse({ ...slip, closedAt: undefined }).success,
    ).toBe(false);
  });
});

describe("game history", () => {
  const ali = { id: "u1", name: "Ali", guest: false };
  const match = {
    kind: "match",
    id: "g1",
    game: "hokm",
    tableName: "Friday night",
    endedAt: 9,
    outcome: "won",
    net: 2000,
    stake: 2000,
    reason: "finished",
    side: 0,
    score: [7, 4],
    players: [
      { user: ali, side: 0, playedBy: "person" },
      { user: null, side: 1, playedBy: "bot" },
      { user: { ...ali, id: "u2" }, side: 0, playedBy: "bot" },
      { user: { ...ali, id: "u3" }, side: 1, playedBy: "nobody" },
    ],
  };
  const stay = {
    kind: "poker",
    id: "v1",
    game: "poker",
    tableName: "Slow Hold'em",
    endedAt: 5,
    outcome: "lost",
    net: -6500,
    buyIns: 2,
    boughtIn: 20000,
    leftWith: 13500,
  };

  it("reads a match and a stay at a poker table", () => {
    const history = { games: [match, stay], next: "m.5.g1" };
    expect(HistoryResponse.parse(history)).toEqual(history);
    expect(
      HistoryGame.parse({ ...match, reason: "player_left", score: null }),
    ).toMatchObject({ score: null });
    expect(fillPath(API.getHistoryBefore.path, { before: "m.5.a/b" })).toBe(
      "/api/history/before/m.5.a%2Fb",
    );
  });

  it("refuses a game of an unknown kind, outcome or player", () => {
    for (const game of [
      { ...match, kind: "round" },
      { ...match, outcome: "draw" },
      { ...match, reason: "table_closed" },
      { ...match, players: [{ user: ali, side: 0, playedBy: "ghost" }] },
      { ...stay, game: "hokm" },
      { ...stay, leftWith: -1 },
    ]) {
      expect(HistoryGame.safeParse(game).success).toBe(false);
    }
  });
});

describe("stats and the leaderboard", () => {
  const totals = { played: 5, won: 3, lost: 1, net: -500 };

  it("reads my numbers per game, for the games I played only", () => {
    const stats = {
      games: { hokm: totals, "twenty-one": { ...totals, net: 0 } },
      bestPartner: {
        user: { id: "u2", name: "Shirin", guest: false },
        played: 28,
        won: 19,
      },
    };
    expect(StatsResponse.parse(stats)).toEqual(stats);
    expect(StatsResponse.parse({ games: {}, bestPartner: null })).toEqual({
      games: {},
      bestPartner: null,
    });
    for (const games of [
      { bridge: totals },
      { hokm: { ...totals, played: -1 } },
      { hokm: { ...totals, net: 0.5 } },
      { hokm: { played: 5, won: 3, net: 0 } },
    ]) {
      expect(
        StatsResponse.safeParse({ games, bestPartner: null }).success,
      ).toBe(false);
    }
  });

  it("has a leaderboard for all games and for each game with a stake", () => {
    expect(LEADERBOARD_GAMES).toEqual([
      "hokm",
      "shelem",
      "spades",
      "poker",
      "charbarg",
    ]);
    for (const game of ["all", ...LEADERBOARD_GAMES]) {
      expect(LeaderboardFilter.parse(game)).toBe(game);
    }
    for (const game of ["twenty-one", "bridge", "", undefined]) {
      expect(LeaderboardFilter.safeParse(game).success).toBe(false);
    }
    const row = { rank: 1, user: { id: "u1", name: "Ali" }, totals };
    const board = {
      game: "poker",
      rows: [row],
      you: { ...row, rank: 14 },
      players: 14,
      memberCount: 20,
    };
    expect(LeaderboardResponse.parse(board)).toEqual(board);
    expect(
      LeaderboardResponse.safeParse({ ...board, rows: [{ ...row, rank: 0 }] })
        .success,
    ).toBe(false);
    expect(fillPath(API.getLeaderboard.path, { game: "all" })).toBe(
      "/api/leaderboard/all",
    );
  });
});

describe("endpoints", () => {
  it("fills ids into a path and escapes them", () => {
    expect(fillPath(API.sitDown.path, { tableId: "a/b" })).toBe(
      "/api/tables/a%2Fb/sit",
    );
    expect(() => fillPath(API.sitDown.path, {})).toThrow();
  });

  it("has no two calls with the same method and path", () => {
    const keys = Object.values(API).map((e) => `${e.method} ${e.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
