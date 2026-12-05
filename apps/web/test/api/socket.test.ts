import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  LiveSocket,
  RATE_LIMIT_WAIT_MS,
  type EndReason,
  type SocketStatus,
} from "../../src/api/socket.ts";
import { FakeSocket } from "../support/fakeSocket.ts";

interface Hello {
  hello: string;
}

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
  return { live, messages, statuses };
}
const newest = () => FakeSocket.all.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.reset();
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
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

  test("starts with the short wait again after it was open", () => {
    connect();
    newest().drop();
    vi.advanceTimersByTime(500);
    newest().drop();
    vi.advanceTimersByTime(1000);
    newest().open();
    newest().drop();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(4);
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
