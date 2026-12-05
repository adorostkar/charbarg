import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // These tests check what the server does, not how fast it is. Each
    // one makes its own database and hashes real passwords, which is slow
    // on a busy machine and with PostgreSQL. Give them room.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
