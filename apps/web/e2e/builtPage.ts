import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

/*
 * The built page, as a real site sends it: the files of `vite build`,
 * with a page policy that allows only the scripts of the site itself.
 * So no `eval` and no `new Function`: the browser refuses them and says
 * so. The checks open pages here to see that the app needs neither.
 */

/** The policy of the check. A real site adds more; this is the part about scripts. */
export const PAGE_POLICY = "script-src 'self'";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/**
 * A small script of the site that tries `new Function` and says in
 * `window.policyProbe` if the browser let it. A check loads it to see
 * that the policy is at work.
 */
export const POLICY_PROBE = "/policy-probe.js";
const PROBE_SCRIPT = `
  try { new Function(""); window.policyProbe = "allowed"; }
  catch { window.policyProbe = "refused"; }
`;

export interface BuiltPage {
  url: string;
  close: () => Promise<void>;
}

/** Build the app into a folder of its own and serve it on a free port. */
export async function serveBuiltPage(): Promise<BuiltPage> {
  const folder = mkdtempSync(join(tmpdir(), "charbarg-built-"));
  execFileSync(
    "npx",
    [
      "vite",
      "build",
      "--outDir",
      folder,
      "--emptyOutDir",
      "--logLevel",
      "error",
    ],
    { stdio: "inherit" },
  );
  const index = readFileSync(join(folder, "index.html"));
  const server: Server = createServer((request, reply) => {
    const path = new URL(request.url ?? "/", "http://site").pathname;
    reply.setHeader("Content-Security-Policy", PAGE_POLICY);
    if (path === "/api/session") {
      // Nobody is signed in. The page checks this reply against its
      // schema, as it does with every reply of the real server.
      reply.setHeader("Content-Type", "application/json");
      reply.end(JSON.stringify({ user: null }));
      return;
    }
    if (path === POLICY_PROBE) {
      reply.setHeader("Content-Type", TYPES[".js"]!);
      reply.end(PROBE_SCRIPT);
      return;
    }
    if (path.startsWith("/api/")) {
      reply.statusCode = 404;
      reply.end();
      return;
    }
    const file = join(folder, normalize(path));
    if (file.startsWith(folder) && extname(file) && existsSync(file)) {
      reply.setHeader("Content-Type", TYPES[extname(file)] ?? "");
      reply.end(readFileSync(file));
      return;
    }
    // Every other address is a page of the app.
    reply.setHeader("Content-Type", TYPES[".html"]!);
    reply.end(index);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise((done) => server.close(done));
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
