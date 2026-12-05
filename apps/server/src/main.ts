import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { migrate } from "./db/migrations.ts";
import { createServer } from "./server.ts";

async function build() {
  const config = loadConfig();
  const db = openDatabase(config.databaseUrl);
  await migrate(db);
  const { app } = await createServer({ config, db });
  return { config, db, app };
}

// A wrong setting must stop the start with a clear line, not a stack.
const { config, db, app } = await build().catch((error: unknown) => {
  console.error(`Charbarg cannot start. ${(error as Error).message}`);
  process.exit(1);
});

const admin = await db
  .selectFrom("users")
  .select("id")
  .where("role", "=", "admin")
  .executeTakeFirst();
if (!admin) {
  app.log.warn(
    "There is no admin account yet. Make one with: npm run cli -w @charbarg/server -- create-admin",
  );
}

let closing = false;
async function shutDown(): Promise<void> {
  if (closing) return;
  closing = true;
  await app.close();
  await db.destroy();
}
process.on("SIGINT", () => void shutDown());
process.on("SIGTERM", () => void shutDown());

await app.listen({ host: config.host, port: config.port });
