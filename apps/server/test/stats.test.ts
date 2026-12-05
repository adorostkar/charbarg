import {
  API,
  type CreateTableRequest,
  type GameId,
  LEADERBOARD_GAMES,
  type Totals,
} from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { UserRow } from "../src/db/schema.ts";
import { LEADERBOARD_ROWS } from "../src/records/stats.ts";
import {
  addEndedGame,
  addPokerVisit,
  addTable,
  addUser,
  botFor,
  gone,
  teamWon,
} from "./helpers/records.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/**
 * Stats and the leaderboard, through the real HTTP calls. The games are
 * written to the database as the table host writes them.
 */
describe("stats and the leaderboard", () => {
  let server: TestServer;
  let as: Record<string, Client>;
  let ali: UserRow;
  let sara: UserRow;
  let omid: UserRow;
  let mina: UserRow;

  const row = (id: string) =>
    server.db
      .selectFrom("users")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirstOrThrow();

  beforeEach(async () => {
    server = await startTestServer();
    as = { Ali: await server.admin() };
    const made: UserRow[] = [];
    for (const name of ["Sara", "Omid", "Mina"]) {
      const { browser, user } = await server.member(name);
      as[name] = browser;
      made.push(await row(user.id));
    }
    ali = await server.db
      .selectFrom("users")
      .selectAll()
      .where("role", "=", "admin")
      .executeTakeFirstOrThrow();
    [sara, omid, mina] = made as [UserRow, UserRow, UserRow];
  });
  afterEach(() => server.close());

  const totals = (
    played: number,
    won: number,
    lost: number,
    net: number,
  ): Totals => ({ played, won, lost, net });
  const board = (who: string, game: "all" | GameId) =>
    as[who]!.ok(API.getLeaderboard, undefined, { game });
  /** A leaderboard in short: "1 Ali 3/2/1 +2000". */
  const short = (
    rows: { rank: number; user: { name: string }; totals: Totals }[],
  ) =>
    rows.map(
      ({ rank, user, totals: t }) =>
        `${rank} ${user.name} ${t.played}/${t.won}/${t.lost} ${t.net}`,
    );

  /** The games of one evening, of every kind. */
  const evening = async () => {
    const hokm = await addTable(server.db, ali);
    const four = [ali, sara, omid, mina];
    // Hokm: Ali and Omid win twice and lose once against Sara and Mina.
    await addEndedGame(server.db, hokm, four, { result: teamWon(0) });
    await addEndedGame(server.db, hokm, four, { result: teamWon(0) });
    await addEndedGame(server.db, hokm, four, { result: teamWon(1) });
    // A bot took over for Omid, and they won: the win counts for him.
    await addEndedGame(server.db, hokm, [ali, sara, botFor(omid), mina], {
      result: teamWon(0),
    });
    // The table closed in a match: that one counts for nobody.
    await addEndedGame(server.db, hokm, four, { reason: "table_closed" });
    // Mina left a table with no bots: she lost, the other team won, and
    // her partner Sara neither won nor lost.
    await addEndedGame(
      server.db,
      await addTable(server.db, ali, { bots_allowed: 0, stake: 1000 }),
      [ali, sara, omid, gone(mina)],
      { reason: "player_left" },
    );
    // Shelem with a stake of zero: Ali and Sara beat Omid and a bot.
    await addEndedGame(
      server.db,
      await addTable(server.db, ali, { game: "shelem", stake: 0 }),
      [ali, omid, sara, null],
      { result: { winner: 0, score: [1180, 870] } },
    );
    // Charbarg for two: Sara beats Ali.
    await addEndedGame(
      server.db,
      await addTable(server.db, sara, {
        game: "charbarg",
        stake: 500,
        seat_count: 2,
      }),
      [ali, sara],
      { result: { winner: 1, winnerSeats: [1], score: [48, 62] } },
    );
    // 21: three rounds. Ali wins one, loses one, and one is a push.
    const twentyOne = await addTable(server.db, ali, {
      game: "twenty-one",
      stake: 0,
      seat_count: 5,
    });
    for (const nets of [
      [50, -25],
      [-50, -25],
      [0, 25],
    ]) {
      await addEndedGame(server.db, twentyOne, [ali, sara], {
        result: { seats: [...nets.map((net) => ({ net })), null, null, null] },
        seatMap: [0, 1, 2, 3, 4],
      });
    }
    // Poker: hands are not counted, stays are. Ali leaves ahead, comes
    // back and leaves behind. Omid leaves with what he came with.
    const poker = await addTable(server.db, omid, {
      game: "poker",
      variant: "holdem",
      stake: 10000,
    });
    await addEndedGame(server.db, poker, [ali, omid], {
      result: { seats: [{ net: 900 }, { net: -900 }], pots: [] },
    });
    await addPokerVisit(server.db, poker, ali, { leftWith: 16500 });
    await addPokerVisit(server.db, poker, ali, { leftWith: 12000, buyIns: 2 });
    await addPokerVisit(server.db, poker, omid, { leftWith: 10000 });
  };

  it("counts my games per game: played, won, lost and the money", async () => {
    await evening();
    expect(await as.Ali!.ok(API.getStats)).toEqual({
      games: {
        // Three wins and one loss in full matches, and a win because
        // Mina left. Money: +2000 +2000 -2000 +2000 +1000.
        hokm: totals(5, 4, 1, 5000),
        shelem: totals(1, 1, 0, 0),
        charbarg: totals(1, 0, 1, -500),
        // The push is not counted. 21 has no money.
        "twenty-one": totals(2, 1, 1, 0),
        // +6500 and -8000.
        poker: totals(2, 1, 1, -1500),
      },
      // Omid: five matches together, four won.
      bestPartner: {
        user: { id: omid.id, name: "Omid", guest: false },
        played: 5,
        won: 4,
      },
    });
    expect(await as.Sara!.ok(API.getStats)).toEqual({
      games: {
        // Sara neither won nor lost the match her partner left.
        hokm: totals(5, 1, 3, -4000),
        shelem: totals(1, 1, 0, 0),
        charbarg: totals(1, 1, 0, 500),
        "twenty-one": totals(3, 1, 2, 0),
      },
      // One win with Mina in five matches, one win with Ali in one.
      bestPartner: {
        user: { id: ali.id, name: "Ali", guest: false },
        played: 1,
        won: 1,
      },
    });
    // Omid broke even at poker: played, and neither won nor lost.
    expect((await as.Omid!.ok(API.getStats)).games.poker).toEqual(
      totals(1, 0, 0, 0),
    );
    expect((await as.Mina!.ok(API.getStats)).games.hokm).toEqual(
      totals(5, 1, 4, -6000),
    );

    // Someone who never played has no numbers and no partner.
    const { browser } = await server.member("Leila");
    expect(await browser.ok(API.getStats)).toEqual({
      games: {},
      bestPartner: null,
    });
  });

  it("ranks the members by wins, for one game and for all games with a stake", async () => {
    await evening();
    const hokm = await board("Sara", "hokm");
    expect(short(hokm.rows)).toEqual([
      "1 Ali 5/4/1 5000",
      "2 Omid 5/4/1 5000",
      "3 Sara 5/1/3 -4000",
      "4 Mina 5/1/4 -6000",
    ]);
    expect(hokm).toMatchObject({
      game: "hokm",
      players: 4,
      memberCount: 4,
      you: { rank: 3, user: { id: sara.id, name: "Sara" } },
    });
    expect(hokm.rows[0]!.user).toEqual({ id: ali.id, name: "Ali" });

    expect(short((await board("Ali", "charbarg")).rows)).toEqual([
      "1 Sara 1/1/0 500",
      "2 Ali 1/0/1 -500",
    ]);
    expect(short((await board("Ali", "poker")).rows)).toEqual([
      "1 Ali 2/1/1 -1500",
      "2 Omid 1/0/0 0",
    ]);
    // Nobody played Spades. Mina is on no poker list.
    expect(await board("Mina", "spades")).toEqual({
      game: "spades",
      rows: [],
      you: null,
      players: 0,
      memberCount: 4,
    });
    expect((await board("Mina", "poker")).you).toBeNull();

    // All games with a stake together. 21 is not in it.
    const all = await board("Ali", "all");
    expect(short(all.rows)).toEqual([
      "1 Ali 9/6/3 3000",
      "2 Omid 7/4/2 5000",
      "3 Sara 7/3/3 -3500",
      "4 Mina 5/1/4 -6000",
    ]);

    // For everyone and every game: the row on the board is the row of
    // their own stats, "all" is the sum of the games, and the money of
    // the match games adds up to zero over all members.
    for (const name of Object.keys(as)) {
      const mine = (await as[name]!.ok(API.getStats)).games;
      const sum = totals(0, 0, 0, 0);
      for (const game of LEADERBOARD_GAMES) {
        const you = (await board(name, game)).you;
        expect(you?.totals).toEqual(mine[game]);
        for (const key of ["played", "won", "lost", "net"] as const) {
          sum[key] += mine[game]?.[key] ?? 0;
        }
      }
      expect((await board(name, "all")).you?.totals).toEqual(sum);
    }
    for (const game of ["hokm", "shelem", "spades", "charbarg"] as const) {
      const rows = (await board("Ali", game)).rows;
      expect(rows.reduce((total, r) => total + r.totals.net, 0)).toBe(0);
    }
  });

  it("puts the better share of wins first when the wins are the same", async () => {
    const hokm = await addTable(server.db, ali, { stake: 0 });
    // Ali and Omid win one. Then Sara and Mina win one against bots, and
    // Ali and Omid lose two against bots.
    await addEndedGame(server.db, hokm, [ali, sara, omid, mina], {
      result: teamWon(0),
    });
    await addEndedGame(server.db, hokm, [null, sara, null, mina], {
      result: teamWon(1),
    });
    for (const loserScore of [2, 5]) {
      await addEndedGame(server.db, hokm, [ali, null, omid, null], {
        result: teamWon(1, loserScore),
      });
    }
    // Everyone has one win: Mina and Sara in 2 games, Ali and Omid in 3.
    expect(short((await board("Ali", "hokm")).rows)).toEqual([
      "1 Mina 2/1/1 0",
      "2 Sara 2/1/1 0",
      "3 Ali 3/1/2 0",
      "4 Omid 3/1/2 0",
    ]);
  });

  it("shows the first ten, and my own row when I am further down", async () => {
    const hokm = await addTable(server.db, ali, { stake: 0 });
    // Twelve more members. Number n beats Ali n times.
    for (let n = 1; n <= 12; n++) {
      const member = await addUser(
        server.db,
        `Member${String(n).padStart(2, "0")}`,
      );
      for (let game = 0; game < n; game++) {
        await addEndedGame(server.db, hokm, [ali, member, null, null], {
          result: teamWon(1),
        });
      }
    }
    const seen = await board("Ali", "hokm");
    expect(seen.rows).toHaveLength(LEADERBOARD_ROWS);
    expect(seen.rows.map((r) => r.user.name)).toEqual(
      [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(
        (n) => `Member${String(n).padStart(2, "0")}`,
      ),
    );
    expect(seen.rows.map((r) => r.rank)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    // Ali lost all 78 games: he is the last of 13.
    expect(seen.you).toEqual({
      rank: 13,
      user: { id: ali.id, name: "Ali" },
      totals: totals(78, 0, 78, 0),
    });
    expect(seen).toMatchObject({ players: 13, memberCount: 16 });
  });

  it("keeps guests off the leaderboard, until they sign up", async () => {
    const hokmTable: CreateTableRequest = {
      game: "hokm",
      variant: null,
      name: "Friday night",
      visibility: "private",
      botsAllowed: true,
      voice: false,
      turnSeconds: null,
      stake: 2000,
      options: {},
    };
    const tableId = (await as.Ali!.ok(API.createTable, hokmTable)).table.id;
    await as.Ali!.ok(
      API.inviteToTable,
      { email: "nima@example.com" },
      { tableId },
    );
    const guest = server.client();
    const nima = await row(
      (
        await guest.ok(API.joinAsGuest, {
          token: linkToken(server.mailer.last("nima@example.com")),
          name: "Nima",
          locale: "en",
        })
      ).user.id,
    );
    // Nima and Sara beat Ali and Omid.
    await addEndedGame(
      server.db,
      await addTable(server.db, ali),
      [ali, nima, omid, sara],
      { result: teamWon(1) },
    );

    // The guest has stats of their own, and no leaderboard.
    expect(await guest.ok(API.getStats)).toEqual({
      games: { hokm: totals(1, 1, 0, 2000) },
      bestPartner: {
        user: { id: sara.id, name: "Sara", guest: false },
        played: 1,
        won: 1,
      },
    });
    expect(
      await guest.fail(API.getLeaderboard, undefined, { game: "all" }),
    ).toEqual({
      status: 403,
      code: "forbidden",
    });
    const before = await board("Ali", "hokm");
    expect(short(before.rows)).toEqual([
      "1 Sara 1/1/0 2000",
      "2 Ali 1/0/1 -2000",
      "3 Omid 1/0/1 -2000",
    ]);
    expect(before).toMatchObject({ players: 3, memberCount: 4 });
    // A guest can still be someone's best partner.
    expect((await as.Sara!.ok(API.getStats)).bestPartner?.user).toEqual({
      id: nima.id,
      name: "Nima",
      guest: true,
    });

    // Nima signs up with the address of the guest invite. The games he
    // played as a guest are his, and he is on the board.
    await as.Ali!.ok(API.createInvite, { email: "nima@example.com" });
    const member = server.client();
    await member.ok(API.signUp, {
      token: linkToken(server.mailer.last("nima@example.com")),
      name: "Nima",
      password: "Nima password",
      locale: "en",
    });
    const after = await member.ok(API.getLeaderboard, undefined, {
      game: "hokm",
    });
    expect(short(after.rows)).toEqual([
      "1 Nima 1/1/0 2000",
      "2 Sara 1/1/0 2000",
      "3 Ali 1/0/1 -2000",
      "4 Omid 1/0/1 -2000",
    ]);
    expect(after).toMatchObject({
      players: 4,
      memberCount: 5,
      you: { rank: 1, user: { id: nima.id, name: "Nima" } },
    });
  });

  it("wants a login, and refuses a game that has no leaderboard", async () => {
    const nobody = server.client();
    expect((await nobody.fail(API.getStats)).code).toBe("unauthorized");
    expect(
      (await nobody.fail(API.getLeaderboard, undefined, { game: "all" })).code,
    ).toBe("unauthorized");
    for (const game of ["twenty-one", "bridge", "ALL"]) {
      expect(
        await as.Ali!.fail(API.getLeaderboard, undefined, { game }),
      ).toEqual({ status: 400, code: "bad_request" });
    }
  });
});
