import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

/*
 * The pages of the site, served by the server itself.
 *
 * WEB_DIR names the folder with the built web app (`apps/web/dist` after
 * `npm run build -w @charbarg/web`). With it, one process serves the
 * pages and the calls on one origin, so the real site needs no second
 * web server. Without it, the server serves no pages: in development
 * they come from Vite.
 *
 * - A file of the build is sent as it is.
 * - Every other address is a page of the web app, such as `/tables/abc`.
 *   It gets `index.html`, and the web app shows the right page.
 * - An address under `/api` never gets a page. One under `/assets` that
 *   is not a file does not get one either.
 *
 * The build is small, so all files are read once, at the start. An
 * address can only name one of these files. It cannot reach any other
 * file on the disk.
 */

/** Vite puts a hash of the content in the name of every file in here. */
const HASHED = "/assets/";

/**
 * A file with a hash in its name never changes, so a browser may keep it
 * for a year. `private`: a cache between the browser and the server must
 * not keep it, because a reply can carry the login cookie.
 */
const KEEP = "private, max-age=31536000, immutable";
/** Ask the server every time. An unchanged file costs a `304` reply. */
const ASK = "no-cache";

const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

interface WebFile {
  body: Buffer;
  type: string;
  etag: string;
  cache: string;
}

/** Every file of the build, by its address. */
function readBuild(dir: string): Map<string, WebFile> {
  const files = new Map<string, WebFile>();
  const read = (folder: string, address: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        read(path, `${address}${entry.name}/`);
        continue;
      }
      const body = readFileSync(path);
      const hash = createHash("sha256").update(body).digest("base64url");
      files.set(address + entry.name, {
        body,
        type:
          TYPES[extname(entry.name).toLowerCase()] ??
          "application/octet-stream",
        etag: `"${hash.slice(0, 27)}"`,
        cache: address.startsWith(HASHED) ? KEEP : ASK,
      });
    }
  };
  try {
    read(dir, "/");
  } catch (error) {
    throw new Error(`WEB_DIR cannot be read. ${(error as Error).message}`, {
      cause: error,
    });
  }
  if (!files.has("/index.html")) {
    throw new Error(
      `WEB_DIR has no index.html: ${dir}. Build the web app first.`,
    );
  }
  return files;
}

/** Does the browser hold this very file already? */
function isFresh(request: FastifyRequest, file: WebFile): boolean {
  const held = request.headers["if-none-match"];
  if (held === undefined) return false;
  // A proxy that packs the reply marks the tag as weak: W/"...".
  return held
    .split(",")
    .some((tag) => tag.trim().replace(/^W\//, "") === file.etag);
}

/** The path of an address, without the query. `null` if it is broken. */
function pathOf(url: string): string | null {
  try {
    return decodeURIComponent(url.split("?", 1)[0] ?? "");
  } catch {
    return null;
  }
}

/**
 * Serve the built web app from `dir`: the setting WEB_DIR. With `null`
 * the server sends no pages.
 */
export function webRoutes(app: FastifyInstance, dir: string | null): void {
  if (dir === null) return;
  const files = readBuild(dir);
  const index = files.get("/index.html")!;

  const notFound = (_request: FastifyRequest, reply: FastifyReply) => {
    reply.callNotFound();
  };
  // A call that does not exist is not a page.
  app.get("/api", notFound);
  app.get("/api/*", notFound);

  app.get(
    "/*",
    // The log is for the calls. Page loads would fill it.
    { logLevel: "warn" },
    (request, reply) => {
      const path = pathOf(request.url);
      const file = (path === null ? undefined : files.get(path)) ?? index;
      if (file === index && path?.startsWith(HASHED)) {
        // An old page asks for a file of an older build.
        return reply.callNotFound();
      }
      reply.header("cache-control", file.cache).header("etag", file.etag);
      if (isFresh(request, file)) return reply.status(304).send();
      return reply.type(file.type).send(file.body);
    },
  );
}
