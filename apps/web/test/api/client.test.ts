import { API, ERROR_CODES } from "@charbarg/protocol";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  ApiRefusal,
  call,
  failureCode,
  onLoggedOut,
} from "../../src/api/client.ts";
import { errorKey } from "../../src/api/errorText.ts";
import { en, fa } from "../../src/i18n/messages.ts";

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const refused = (status: number, code: string) =>
  reply(status, { error: { code, message: "for developers" } });

function serverSays(...answers: (Response | Error)[]) {
  const fetch = vi.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next!;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => "no failure",
    (error: unknown) => failureCode(error),
  );

afterEach(() => vi.unstubAllGlobals());

describe("a call", () => {
  const me = {
    id: "u1",
    name: "Ali",
    email: "ali@example.com",
    role: "member",
    locale: "en",
    preferences: { sounds: true, autoPlay: false, handLayout: "rows" },
    guestTableId: null,
  };

  test("sends the body as JSON to the address of the protocol", async () => {
    const fetch = serverSays(reply(200, { user: me }));
    const result = await call(API.login, {
      email: "ali@example.com",
      password: "secret",
    });
    expect(result.user.name).toBe("Ali");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: '{"email":"ali@example.com","password":"secret"}',
    });
  });

  test("puts ids into the path, and sends no body when the call has none", async () => {
    const fetch = serverSays(reply(200, {}));
    await call(API.leaveTable, null, { tableId: "t 1" });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/tables/t%201/leave", {
      method: "POST",
      credentials: "same-origin",
      headers: undefined,
      body: undefined,
    });
  });

  test("a refusal throws with the code of the server", async () => {
    serverSays(refused(409, "table_full"));
    const failure = await call(API.sitDown, {}, { tableId: "t1" }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiRefusal);
    expect(failureCode(failure)).toBe("table_full");
  });

  test("no connection is its own failure", async () => {
    serverSays(new TypeError("Failed to fetch"));
    expect(await codeOf(call(API.getSession, null))).toBe("network");
  });

  test("an answer that is not from the server counts as no connection", async () => {
    serverSays(new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(await codeOf(call(API.getSession, null))).toBe("network");
  });

  test("a reply with an unknown shape is refused", async () => {
    serverSays(reply(200, { user: { id: 7 } }));
    expect(await codeOf(call(API.getSession, null))).toBe("internal");
  });

  test("a bug counts as an internal failure", () => {
    expect(failureCode(new TypeError("oops"))).toBe("internal");
  });
});

test("the owner of the login is told when the server says: not logged in", async () => {
  const told = vi.fn();
  const stop = onLoggedOut(told);
  serverSays(refused(401, "unauthorized"), refused(401, "invalid_credentials"));
  expect(await codeOf(call(API.listTables, null))).toBe("unauthorized");
  expect(told).toHaveBeenCalledTimes(1);

  // A wrong password is not a lost login.
  await codeOf(call(API.login, { email: "a@b.co", password: "x" }));
  expect(told).toHaveBeenCalledTimes(1);

  stop();
  serverSays(refused(401, "unauthorized"));
  await codeOf(call(API.listTables, null));
  expect(told).toHaveBeenCalledTimes(1);
});

test("every failure code has a text in both languages", () => {
  for (const code of [...ERROR_CODES, "network"] as const) {
    const key = errorKey(code);
    expect(en[key], `English for ${code}`).toBeTruthy();
    expect(fa[key], `Persian for ${code}`).toBeTruthy();
    expect(fa[key]).not.toBe(en[key]);
  }
});
