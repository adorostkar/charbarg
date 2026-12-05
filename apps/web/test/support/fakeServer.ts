import type { Me, SiteInfo, TableInfo } from "@charbarg/protocol";
import { vi } from "vitest";

/** What a fake call answers: a body for a success, or a refusal. */
type Answer = unknown | { refuse: string; status?: number };
type Handler = (body: unknown) => Answer | Promise<Answer>;

/**
 * A stand-in for the server, for tests. `routes` maps "METHOD /path" to
 * the answer, or to a function that makes it from the request body.
 * A call with no route fails the test.
 */
export function fakeServer(routes: Record<string, Answer | Handler>) {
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
  };
}

export const SITE: SiteInfo = {
  currency: { code: "EUR", decimals: 2 },
  games: ["hokm", "twenty-one"],
};

export function person(over: Partial<Me> = {}): Me {
  return {
    id: "u-sara",
    name: "Sara",
    email: "sara@example.com",
    role: "member",
    locale: "en",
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
      },
      { kind: "empty" },
      { kind: "empty" },
      { kind: "empty" },
    ],
    watchers: [],
    createdAt: 1,
    you: {
      seat: null,
      isHost: false,
      canSit: true,
      canStart: false,
      canInvite: false,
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
  };
}
