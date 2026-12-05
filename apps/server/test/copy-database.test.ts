import { API } from "@charbarg/protocol";
import { describe, expect, it } from "vitest";
import { runCli } from "../src/cli.ts";
import { copyDatabase } from "../src/db/copy.ts";
import { databaseKind } from "../src/db/database.ts";
import {
  createSqliteTestDatabase,
  createTestDatabase,
} from "./helpers/database.ts";
import {
  addEndedGame,
  addPokerVisit,
  addTable,
  teamWon,
} from "./helpers/records.ts";
import { ADMIN, startTestServer } from "./helpers/server.ts";

describe("copy to another database", () => {
  // The source is always SQLite. The target is SQLite too, or PostgreSQL
  // when TEST_DATABASE_URL is set.
  it("moves all data, and the server runs on the copy", async () => {
    const source = await createSqliteTestDatabase();
    const target = await createTestDatabase();
    try {
      const old = await startTestServer({ database: source });
      const admin = await old.admin();
      await admin.ok(API.updateAdminSettings, { currency: "USD" });
      await old.member("Sara");
      await admin.ok(API.createInvite, { email: "new@example.com" });
      // A match that Sara lost to the admin, counted, and paid in part.
      const [ali, sara] = await old.db
        .selectFrom("users")
        .selectAll()
        .orderBy("created_at")
        .execute();
      await addEndedGame(
        old.db,
        await addTable(old.db, ali!),
        [ali!, sara!, null, null],
        { result: teamWon(0) },
      );
      await admin.ok(API.markPaid, { amount: 500 }, { userId: sara!.id });
      // A poker table that closed: Sara lost 1000 to the admin there.
      const poker = await addTable(old.db, ali!, {
        game: "poker",
        variant: "holdem",
        stake: 10000,
        chip_value: 100,
      });
      await addPokerVisit(old.db, poker, ali!, { leftWith: 11000 });
      await addPokerVisit(old.db, poker, sara!, { leftWith: 9000 });
      const accounts = await admin.ok(API.getAccounts);
      expect(accounts.owedToMe).toBe(2500);
      await old.stop();

      const counts = await copyDatabase(source.url, target.url);
      expect(counts).toMatchObject({
        users: 2,
        invites: 2,
        settings: 1,
        games: 1,
        game_records: 1,
        game_results: 2,
        account_lines: 3,
        poker_visits: 2,
        table_records: 1,
      });

      const moved = await startTestServer({ database: target });
      expect(databaseKind(moved.config.databaseUrl)).toBe(
        process.env.TEST_DATABASE_URL ? "postgres" : "sqlite",
      );
      // The same people can log in with the same passwords, and the
      // admin still sees the settings and the invites.
      const adminAgain = await moved.admin();
      expect((await adminAgain.ok(API.getAdminSettings)).currency).toBe("USD");
      // Who owes whom came along, and the game is not counted again.
      expect(await adminAgain.ok(API.getAccounts)).toEqual(accounts);
      expect(
        (await adminAgain.ok(API.listInvites)).invites.map((i) => i.status),
      ).toEqual(["pending", "accepted"]);
      const { user } = await moved.client().ok(API.login, {
        email: "sara@example.com",
        password: "Sara password",
      });
      expect(user.role).toBe("member");
      // A login cookie from before the move still works.
      const cookie = admin.cookie;
      const sameBrowser = moved.client();
      sameBrowser.cookie = cookie;
      expect((await sameBrowser.ok(API.getSession)).user?.email).toBe(
        ADMIN.email,
      );
      await moved.stop();

      // A second copy is refused: the target has data now.
      const lines: string[] = [];
      const code = await runCli(
        ["copy-db", "--from", source.url, "--to", target.url],
        {
          env: {},
          out: (line) => lines.push(line),
          askPassword: async () => "",
        },
      );
      expect(code).toBe(1);
      expect(lines.join("\n")).toContain("not empty");
    } finally {
      await source.drop();
      await target.drop();
    }
  });
});
