import { describe, expect, it } from "vitest";
import {
  API,
  CreateTableRequest,
  fillPath,
  LoginRequest,
  seatRange,
  SignUpRequest,
  TableClientMessage,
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
        },
        { kind: "bot", standsInFor: null },
        { kind: "empty" },
        { kind: "bot", standsInFor: { id: "u2", name: "Sara" } },
      ],
      watchers: [],
      createdAt: 1,
      you: {
        seat: 0,
        isHost: true,
        canSit: false,
        canStart: false,
        canInvite: true,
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
      view: { viewer: 0, legalActions: [] },
      events: [],
      turn: [{ seat: 0, deadline: null }],
      now: 5,
    };
    expect(TableServerMessage.parse(game)).toEqual(game);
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
