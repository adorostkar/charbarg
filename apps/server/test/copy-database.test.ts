import { API } from "@charbarg/protocol";
import { describe, expect, it } from "vitest";
import { runCli } from "../src/cli.ts";
import { copyDatabase } from "../src/db/copy.ts";
import { databaseKind } from "../src/db/database.ts";
import {
  createSqliteTestDatabase,
  createTestDatabase,
} from "./helpers/database.ts";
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
      await old.stop();

      const counts = await copyDatabase(source.url, target.url);
      expect(counts).toMatchObject({ users: 2, invites: 2, settings: 1 });

      const moved = await startTestServer({ database: target });
      expect(databaseKind(moved.config.databaseUrl)).toBe(
        process.env.TEST_DATABASE_URL ? "postgres" : "sqlite",
      );
      // The same people can log in with the same passwords, and the
      // admin still sees the settings and the invites.
      const adminAgain = await moved.admin();
      expect((await adminAgain.ok(API.getAdminSettings)).currency).toBe("USD");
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
