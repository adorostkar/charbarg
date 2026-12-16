import type { Me, SiteInfo, TableInfo } from "@charbarg/protocol";
import { vi } from "vitest";
import { FakeSocket } from "./fakeSocket.ts";

/** What a fake call answers: a body for a success, or a refusal. */
type Answer = unknown | { refuse: string; status?: number };
type Handler = (body: unknown) => Answer | Promise<Answer>;

/** The close code of a socket for a refusal of the server. */
const CLOSE_CODE: Record<string, number> = {
  unauthorized: 4401,
  forbidden: 4403,
  not_found: 4404,
  table_closed: 4410,
};

/**
 * A stand-in for the server, for tests. `routes` maps "METHOD /path" to
 * the answer, or to a function that makes it from the request body.
 * A call with no route fails the test.
 *
 * The sockets answer from the same routes. The lobby socket opens and
 * sends the tables of "GET /api/tables". The socket of a table opens and
 * sends the table of "GET /api/tables/<id>". A refusal there closes the
 * socket with its close code. A socket with no route does not connect.
 */
export function fakeServer(routes: Record<string, Answer | Handler>) {
  FakeSocket.reset();
  FakeSocket.onCreate = (socket) =>
    // The page sets its handlers right after it makes the socket.
    queueMicrotask(() => {
      const table = /^\/api\/tables\/([^/]+)\/ws$/.exec(socket.path);
      const route =
        socket.path === "/api/lobby/ws"
          ? "GET /api/tables"
          : table
            ? `GET /api/tables/${table[1]}`
            : null;
      const answer = route === null ? undefined : routes[route];
      if (answer === undefined || typeof answer === "function") {
        return socket.drop();
      }
      if (answer && typeof answer === "object" && "refuse" in answer) {
        return socket.drop(CLOSE_CODE[(answer as { refuse: string }).refuse]);
      }
      socket.open();
      socket.message(
        table
          ? { type: "table", ...(answer as object) }
          : { type: "tables", ...(answer as object) },
      );
    });
  vi.stubGlobal("WebSocket", FakeSocket);
  const calls: { route: string; body: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const route = `${init?.method ?? "GET"} ${path}`;
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ route, body });
    if (!(route in routes)) throw new Error(`no fake answer for ${route}`);
    const made = routes[route];
    const answer =
      typeof made === "function" ? await (made as Handler)(body) : made;
    if (answer && typeof answer === "object" && "refuse" in answer) {
      const { refuse, status = 409 } = answer as {
        refuse: string;
        status?: number;
      };
      return new Response(
        JSON.stringify({ error: { code: refuse, message: refuse } }),
        { status },
      );
    }
    return new Response(JSON.stringify(answer), { status: 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return {
    calls,
    /** The bodies sent to one route, in order. */
    sent: (route: string) =>
      calls.filter((one) => one.route === route).map((one) => one.body),
    /** Change or add an answer while the test runs. */
    set: (route: string, answer: Answer | Handler) => {
      routes[route] = answer;
    },
    /** Send a message over the open socket to a path. */
    tell: (path: string, message: unknown) => {
      const socket = FakeSocket.to(path);
      if (!socket) throw new Error(`no open socket to ${path}`);
      socket.message(message);
    },
  };
}

export const SITE: SiteInfo = {
  currency: { code: "EUR", decimals: 2 },
  games: ["hokm", "twenty-one"],
  voice: true,
  seatGraceSeconds: 120,
  idleTurnSeconds: 300,
};

export function person(over: Partial<Me> = {}): Me {
  return {
    id: "u-sara",
    name: "Sara",
    email: "sara@example.com",
    role: "member",
    locale: "en",
    preferences: { sounds: true, autoPlay: false, handLayout: "rows" },
    guestTableId: null,
    ...over,
  };
}

/** A waiting Hokm table of another member, with one free seat for me. */
export function table(over: Partial<TableInfo> = {}): TableInfo {
  return {
    id: "t9",
    game: "hokm",
    variant: null,
    name: "Evening Hokm",
    host: { id: "u-omid", name: "Omid" },
    visibility: "open",
    botsAllowed: true,
    voice: true,
    turnSeconds: null,
    stake: 1000,
    options: {},
    status: "waiting",
    seats: [
      {
        kind: "person",
        user: { id: "u-omid", name: "Omid" },
        guest: false,
        connected: true,
        keptUntil: null,
        chips: null,
      },
      { kind: "empty" },
      { kind: "empty" },
      { kind: "empty" },
    ],
    sheet: null,
    chipValue: null,
    stopped: null,
    nextHandAt: null,
    watchers: [],
    createdAt: 1,
    you: {
      seat: null,
      isHost: false,
      canSit: true,
      canStart: false,
      canInvite: false,
      canArrange: false,
      invited: null,
      left: null,
    },
    ...over,
  };
}

/** The answers of a server where `me` is signed in. */
export function signedIn(me: Me, tables: TableInfo[] = []) {
  return {
    "GET /api/session": { user: me },
    "GET /api/site": SITE,
    "GET /api/tables": { tables },
    // Nothing is owed, unless a test says more.
    "GET /api/accounts": {
      owedToMe: 0,
      iOwe: 0,
      net: 0,
      accounts: [],
      others: [],
    },
    // No invite was sent, by a member who may send 5.
    "GET /api/invites": {
      invites: [],
      total: 0,
      counts: { site: 0, guest: 0 },
      allowance: { limit: 5, own: null, used: 0, left: 5, renewedAt: null },
      limit: 5,
      used: 0,
    },
    // Nobody has finished a game, unless a test says more.
    "GET /api/stats": { games: {}, bestPartner: null },
    "GET /api/history": { games: [], next: null },
    "GET /api/leaderboard/all": {
      game: "all",
      rows: [],
      you: null,
      players: 0,
      memberCount: 1,
    },
  };
}
