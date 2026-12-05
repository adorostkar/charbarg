import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API } from "@charbarg/protocol";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { webRoutes } from "../src/http/web-routes.ts";
import { startTestServer } from "./helpers/server.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const INDEX = "<!doctype html><title>Charbarg</title>";
const SCRIPT = "console.log('the web app')";

describe("the pages of the built web app", () => {
  let dir: string;
  let server: TestServer | undefined;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "charbarg-web-test-"));
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "index.html"), INDEX);
    await writeFile(join(dir, "favicon.svg"), "<svg/>");
    await writeFile(join(dir, "assets", "index-abc123.js"), SCRIPT);
    await writeFile(join(tmpdir(), "charbarg-web-test-secret.txt"), "secret");
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(join(tmpdir(), "charbarg-web-test-secret.txt"), { force: true });
  });
  afterEach(async () => {
    delete process.env.WEB_DIR;
    await server?.close();
    server = undefined;
  });

  const start = async (webDir: string | null = dir) => {
    if (webDir !== null) process.env.WEB_DIR = webDir;
    server = await startTestServer();
    return server.app;
  };

  it("sends the page at the root, and asks the browser to check it every time", async () => {
    const app = await start();
    const page = await app.inject({ url: "/" });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(page.headers["cache-control"]).toBe("no-cache");
    expect(page.body).toBe(INDEX);
  });

  it("sends the same page for every page address, so a reload works", async () => {
    const app = await start();
    for (const url of [
      "/signin",
      "/tables/abc?lang=fa",
      "/join/a-b_c",
      "/index.html",
    ]) {
      const page = await app.inject({ url });
      expect(page.statusCode, url).toBe(200);
      expect(page.headers["cache-control"], url).toBe("no-cache");
      expect(page.body, url).toBe(INDEX);
    }
  });

  it("lets a browser keep a file with a hash in its name", async () => {
    const app = await start();
    const script = await app.inject({ url: "/assets/index-abc123.js" });
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(script.headers["cache-control"]).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(script.body).toBe(SCRIPT);

    const icon = await app.inject({ url: "/favicon.svg" });
    expect(icon.headers["content-type"]).toBe("image/svg+xml");
    expect(icon.headers["cache-control"]).toBe("no-cache");
  });

  it("answers 304 when the browser holds the file already", async () => {
    const app = await start();
    const first = await app.inject({ url: "/" });
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^"[\w-]+"$/);
    // A proxy that packs replies sends the tag back as a weak one.
    for (const held of [etag, `W/${etag}`, `"other", W/${etag}`]) {
      const again = await app.inject({
        url: "/tables/abc",
        headers: { "if-none-match": held },
      });
      expect(again.statusCode, held).toBe(304);
      expect(again.body, held).toBe("");
      expect(again.headers["cache-control"], held).toBe("no-cache");
    }
    const changed = await app.inject({
      url: "/",
      headers: { "if-none-match": '"other"' },
    });
    expect(changed.statusCode).toBe(200);
  });

  it("answers HEAD with the headers and no body", async () => {
    const app = await start();
    const head = await app.inject({ method: "HEAD", url: "/" });
    expect(head.statusCode).toBe(200);
    expect(head.headers["content-length"]).toBe(String(INDEX.length));
    expect(head.body).toBe("");
  });

  it("never sends a page for an address under /api", async () => {
    const app = await start();
    for (const url of ["/api", "/api/", "/api/nothing", "/api/tables/x/y/z"]) {
      const missing = await app.inject({ url });
      expect(missing.statusCode, url).toBe(404);
      expect(missing.json().error.code, url).toBe("not_found");
    }
    const session = await app.inject({ url: API.getSession.path });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ user: null });
    expect(session.headers["cache-control"]).toBe("no-store");
  });

  it("answers 404 for a file of an older build", async () => {
    const app = await start();
    const missing = await app.inject({ url: "/assets/index-old999.js" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("not_found");
  });

  it("cannot be led to a file outside the build", async () => {
    const app = await start();
    for (const url of [
      "/../charbarg-web-test-secret.txt",
      "/%2e%2e/charbarg-web-test-secret.txt",
      "/..%2fcharbarg-web-test-secret.txt",
      "/assets/../../charbarg-web-test-secret.txt",
      "/%",
    ]) {
      const reply = await app.inject({ url });
      expect(reply.body, url).not.toContain("secret");
    }
  });

  it("sends pages only for GET", async () => {
    const app = await start();
    const post = await app.inject({ method: "POST", url: "/signin" });
    expect(post.statusCode).toBe(404);
  });

  it("refuses a page of another site, like every call", async () => {
    const app = await start();
    const other = await app.inject({
      url: "/",
      headers: { origin: "https://evil.example.com" },
    });
    expect(other.statusCode).toBe(403);
  });

  it("keeps a login alive on a page load too", async () => {
    const app = await start();
    const admin = await server!.admin();
    server!.advance(2 * 24 * 60 * 60 * 1000);
    const page = await app.inject({
      url: "/",
      headers: { cookie: admin.cookie! },
    });
    expect(page.statusCode).toBe(200);
    expect(String(page.headers["set-cookie"])).toContain("charbarg_session=");
  });

  it("serves no pages when WEB_DIR is not set", async () => {
    const app = await start(null);
    const page = await app.inject({ url: "/" });
    expect(page.statusCode).toBe(404);
    expect(page.json().error.code).toBe("not_found");
  });

  it("does not start with a folder that has no build", async () => {
    const empty = await mkdtemp(join(tmpdir(), "charbarg-web-test-"));
    try {
      expect(() => webRoutes(Fastify(), empty)).toThrow(
        /WEB_DIR has no index\.html/,
      );
      expect(() => webRoutes(Fastify(), join(empty, "nothing"))).toThrow(
        /WEB_DIR cannot be read/,
      );
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});
