import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  FIRST_WORD_LIMIT_MS,
  LiveSocket,
  RATE_LIMIT_WAIT_MS,
  type EndReason,
  type SocketStatus,
} from "../../src/api/socket.ts";
import { FakeSocket } from "../support/fakeSocket.ts";

interface Hello {
  hello: string;
}

/** Every live socket of a test. They are closed after it. */
const made: { close: () => void }[] = [];

/** A live socket whose messages must look like `{ hello: "..." }`. */
function connect() {
  const messages: Hello[] = [];
  const statuses: [SocketStatus, EndReason | null][] = [];
  const live = new LiveSocket<Hello, { say: string }>({
    path: "/api/lobby/ws",
    parse: (json) =>
      typeof (json as Hello | null)?.hello === "string"
        ? (json as Hello)
        : null,
    onMessage: (message) => messages.push(message),
    onStatus: (status, reason) => statuses.push([status, reason]),
  });
  made.push(live);
  // The first connection is made a moment after `new`.
  vi.advanceTimersByTime(0);
  return { live, messages, statuses };
}
const newest = () => FakeSocket.all.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.reset();
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  // A socket that is left behind would answer the events of a later test.
  made.splice(0).forEach((live) => live.close());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("connects to the same site, and passes on the messages it knows", () => {
  const { messages, statuses } = connect();
  expect(newest().url).toBe("ws://localhost:3000/api/lobby/ws");
  newest().open();
  newest().message({ hello: "you" });
  newest().message({ other: 1 });
  newest().onmessage?.({ data: "not json" });
  expect(messages).toEqual([{ hello: "you" }]);
  expect(statuses).toEqual([["open", null]]);
});

test("sends only while the connection is open", () => {
  const { live } = connect();
  expect(live.send({ say: "early" })).toBe(false);
  newest().open();
  expect(live.send({ say: "hi" })).toBe(true);
  expect(newest().sent).toEqual([{ say: "hi" }]);
});

describe("a connection that breaks", () => {
  test("is made again, with a longer wait each time", () => {
    const { statuses } = connect();
    newest().open();
    for (const wait of [500, 1000, 2000, 4000, 8000, 8000]) {
      const before = FakeSocket.all.length;
      newest().drop();
      expect(statuses.at(-1)).toEqual(["lost", null]);
      vi.advanceTimersByTime(wait - 1);
      expect(FakeSocket.all).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all).toHaveLength(before + 1);
    }
  });

  test("starts with the short wait again after the server talked", () => {
    connect();
    newest().drop();
    vi.advanceTimersByTime(500);
    newest().drop();
    vi.advanceTimersByTime(1000);
    newest().open();
    newest().message({ hello: "again" });
    newest().drop();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(4);
  });

  test("a full server (1013) is asked again by itself, with a longer wait each time", () => {
    const { statuses } = connect();
    // A full server accepts the socket and closes it at once, with no
    // message. An open socket alone must not start the waits anew.
    for (const wait of [500, 1000, 2000, 4000, 8000, 8000]) {
      const before = FakeSocket.all.length;
      newest().open();
      newest().drop(1013);
      expect(statuses.at(-1)).toEqual(["lost", null]);
      vi.advanceTimersByTime(wait - 1);
      expect(FakeSocket.all).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all).toHaveLength(before + 1);
    }
  });

  test("is made again at once when the browser is online again", () => {
    connect();
    newest().drop();
    window.dispatchEvent(new Event("online"));
    expect(FakeSocket.all).toHaveLength(2);
    // The old timer is gone: no third socket comes from it.
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  test("waits out the ten seconds after too many messages", () => {
    connect();
    newest().open();
    newest().drop(4429);
    vi.advanceTimersByTime(RATE_LIMIT_WAIT_MS - 1);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);
  });
});

describe("a new connection that hangs", () => {
  test("is given up after ten seconds, the page hears that it is lost, and the next try follows", () => {
    const { statuses } = connect();
    const first = newest();
    // The browser waits for the server, and tells the page nothing.
    vi.advanceTimersByTime(FIRST_WORD_LIMIT_MS - 1);
    expect(statuses).toEqual([]);
    expect(FakeSocket.all).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(statuses).toEqual([["lost", null]]);
    expect(first.readyState).toBe(FakeSocket.CLOSED);
    // The next try comes after the first of the growing waits.
    vi.advanceTimersByTime(499);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);

    // That one hangs too: the wait after it is longer. Then one works.
    vi.advanceTimersByTime(FIRST_WORD_LIMIT_MS + 999);
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(3);
    newest().open();
    newest().message({ hello: "you" });
    expect(statuses.at(-1)).toEqual(["open", null]);
    // It stays: a connection that talked is not given up.
    vi.advanceTimersByTime(10 * FIRST_WORD_LIMIT_MS);
    expect(FakeSocket.all).toHaveLength(3);
    expect(newest().readyState).toBe(FakeSocket.OPEN);
  });

  test("a socket that opens and stays silent counts as hanging too", () => {
    const { statuses } = connect();
    newest().open();
    vi.advanceTimersByTime(FIRST_WORD_LIMIT_MS);
    expect(statuses).toEqual([
      ["open", null],
      ["lost", null],
    ]);
    expect(FakeSocket.all[0]!.readyState).toBe(FakeSocket.CLOSED);
  });

  test("the person does not wait for the next try: it is made at once", () => {
    const { live } = connect();
    vi.advanceTimersByTime(FIRST_WORD_LIMIT_MS);
    expect(FakeSocket.all).toHaveLength(1);
    live.retryNow();
    expect(FakeSocket.all).toHaveLength(2);
  });

  test("a page that goes away takes its limit with it", () => {
    const { live, statuses } = connect();
    live.close();
    vi.advanceTimersByTime(10 * FIRST_WORD_LIMIT_MS);
    expect(statuses).toEqual([]);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe("open in too many other tabs (4409)", () => {
  test("the page stops and does not connect again by itself", () => {
    const { statuses } = connect();
    newest().open();
    newest().message({ hello: "you" });
    newest().drop(4409);
    expect(statuses.at(-1)).toEqual(["closed", "replaced"]);
    // Not after a wait, not when the browser is online again, and not
    // when the person comes back to the tab.
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.all).toHaveLength(1);
  });

  test("it connects again when the person asks, and works as before", () => {
    const { live, messages, statuses } = connect();
    newest().open();
    newest().drop(4409);
    live.reopen();
    expect(statuses.at(-1)).toEqual(["connecting", null]);
    expect(FakeSocket.all).toHaveLength(2);
    newest().open();
    newest().message({ hello: "back" });
    expect(messages).toEqual([{ hello: "back" }]);
    expect(statuses.at(-1)).toEqual(["open", null]);
    // A break after that is a lost connection again: it tries by itself.
    newest().drop();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(3);
    // Asked twice, or while it is not closed: nothing more is made.
    live.reopen();
    expect(FakeSocket.all).toHaveLength(3);
  });

  test("replaced a second time, it stops again", () => {
    const { live, statuses } = connect();
    newest().open();
    newest().drop(4409);
    live.reopen();
    newest().open();
    newest().drop(4409);
    expect(statuses.at(-1)).toEqual(["closed", "replaced"]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(2);
  });
});

test("a socket that is made and closed in one go never reaches the server", () => {
  const live = new LiveSocket<Hello>({
    path: "/api/lobby/ws",
    parse: () => null,
    onMessage: () => {},
    onStatus: () => {},
  });
  live.close();
  vi.advanceTimersByTime(60_000);
  expect(FakeSocket.all).toHaveLength(0);
});

test.each([
  [4401, "unauthorized"],
  [4403, "forbidden"],
  [4404, "not_found"],
  [4410, "table_closed"],
] as const)(
  "close code %i ends the connection for good, as %s",
  (code, reason) => {
    const { statuses } = connect();
    newest().open();
    newest().drop(code);
    expect(statuses.at(-1)).toEqual(["closed", reason]);
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("online"));
    expect(FakeSocket.all).toHaveLength(1);
  },
);

test("after close() nothing is told and nothing is made again", () => {
  const { live, statuses } = connect();
  newest().drop();
  live.close();
  vi.advanceTimersByTime(60_000);
  expect(FakeSocket.all).toHaveLength(1);

  const second = connect();
  newest().open();
  second.live.close();
  expect(newest().readyState).toBe(FakeSocket.CLOSED);
  expect(second.statuses).toEqual([["open", null]]);
  expect(statuses).toEqual([["lost", null]]);
});
