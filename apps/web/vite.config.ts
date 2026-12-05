/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * In development the pages come from Vite and the calls go to the server.
 * Vite passes everything under /api on to the server, sockets too. So the
 * browser sees one site, as it will behind nginx: the login cookie and the
 * origin check of the server work the same way.
 */
const apiTarget = process.env.API_TARGET ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/api": { target: apiTarget, ws: true } },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["test/setup.ts"],
  },
});
