import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readToken, signToken } from "../../src/voice/jwt.ts";

export const VOICE_KEY = "charbarg";
export const VOICE_SECRET = "a secret of the tests, 32 characters or more";

interface Person {
  identity: string;
  canPublish: boolean;
}

/**
 * A stand-in for the voice service (LiveKit): the calls of its room API
 * that the server uses, with rooms and people in memory. It takes a
 * call only with a token that is signed with the shared secret and
 * allows that call, as the real one does.
 */
export class FakeVoice {
  /** The people in each room. */
  readonly rooms = new Map<string, Map<string, Person>>();
  /** Every call that was taken, such as `RemoveParticipant t1 u2`. */
  readonly calls: string[] = [];
  /** Every call that was refused for its token. */
  readonly refused: string[] = [];
  /** Answer every call with an error, as a broken service would. */
  broken = false;
  url = "";
  readonly #server: Server;
  #waiting: (() => void)[] = [];

  constructor() {
    this.#server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const method = request.url!.split("/").pop()!;
        const body = JSON.parse(Buffer.concat(chunks).toString()) as Record<
          string,
          unknown
        >;
        const [status, reply] = this.#answer(
          method,
          body,
          request.headers.authorization,
        );
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(reply));
        for (const wake of this.#waiting.splice(0)) wake();
      });
    });
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve) =>
      this.#server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = this.#server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}`;
    return this;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      this.#server.close(() => resolve());
      this.#server.closeAllConnections();
    });
  }

  #answer(
    method: string,
    body: Record<string, unknown>,
    authorization: string | undefined,
  ): [number, unknown] {
    const room = String(body.room ?? body.name ?? "");
    const identity = String(body.identity ?? "");
    const call = [method, room, identity].filter(Boolean).join(" ");
    const claims = readToken(
      (authorization ?? "").replace(/^Bearer /, ""),
      VOICE_SECRET,
      Date.now(),
    );
    const grant = (claims?.video ?? {}) as Record<string, unknown>;
    const allowed =
      claims?.iss === VOICE_KEY &&
      (method === "ListRooms"
        ? grant.roomList === true
        : method === "CreateRoom" || method === "DeleteRoom"
          ? grant.roomCreate === true
          : grant.roomAdmin === true && grant.room === room);
    if (!allowed) {
      this.refused.push(call);
      return [401, { code: "unauthenticated", msg: "permissions denied" }];
    }
    if (this.broken) return [500, { code: "internal", msg: "broken" }];
    this.calls.push(call);
    const people = this.rooms.get(room);
    const person = people?.get(identity);
    switch (method) {
      case "CreateRoom":
        if (!people) this.rooms.set(room, new Map());
        return [200, { name: room }];
      case "DeleteRoom":
        if (!people) return [404, { code: "not_found", msg: "no room" }];
        this.rooms.delete(room);
        return [200, {}];
      case "ListRooms":
        return [
          200,
          { rooms: [...this.rooms.keys()].map((name) => ({ name })) },
        ];
      case "ListParticipants":
        return [
          200,
          {
            participants: [...(people?.values() ?? [])].map((one) => ({
              identity: one.identity,
              permission: { can_subscribe: true, can_publish: one.canPublish },
            })),
          },
        ];
      case "UpdateParticipant":
        if (!person) return [404, { code: "not_found", msg: "no person" }];
        person.canPublish =
          (body.permission as { canPublish?: boolean }).canPublish === true;
        return [200, {}];
      case "RemoveParticipant":
        if (!person) return [404, { code: "not_found", msg: "no person" }];
        people!.delete(identity);
        return [200, {}];
      default:
        return [404, { code: "bad_route", msg: method }];
    }
  }

  /**
   * A browser comes into a room with a token of the server, as the real
   * service lets it: only with a good token for an open room. Returns
   * the event that the real service would then post to the server.
   */
  comeIn(token: string): { body: string; authorization: string } {
    const claims = readToken(token, VOICE_SECRET, Date.now());
    const grant = (claims?.video ?? {}) as Record<string, unknown>;
    const room = String(grant.room);
    const people = this.rooms.get(room);
    if (claims?.iss !== VOICE_KEY || grant.roomJoin !== true || !people) {
      throw new Error("The voice service would refuse this token");
    }
    const identity = String(claims.sub);
    people.set(identity, { identity, canPublish: grant.canPublish === true });
    return this.event("participant_joined", room, identity);
  }

  /** An event, signed as the real service signs it. */
  event(
    event: string,
    room: string,
    identity: string,
    secret = VOICE_SECRET,
  ): { body: string; authorization: string } {
    const body = JSON.stringify({
      event,
      room: { name: room },
      participant: { identity },
    });
    const now = Math.floor(Date.now() / 1000);
    const authorization = signToken(
      {
        iss: VOICE_KEY,
        nbf: now,
        exp: now + 300,
        sha256: createHash("sha256").update(body).digest("base64"),
      },
      secret,
    );
    return { body, authorization };
  }

  /** Who may send sound in a room, and who only listens. */
  people(room: string): { talk: string[]; listen: string[] } {
    const all = [...(this.rooms.get(room)?.values() ?? [])];
    const ids = (canPublish: boolean) =>
      all
        .filter((person) => person.canPublish === canPublish)
        .map((person) => person.identity)
        .sort();
    return { talk: ids(true), listen: ids(false) };
  }

  /** Wait until `check` is true. It is looked at after every call. */
  async until(check: () => boolean, timeoutMs = 5000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!check()) {
      const left = deadline - Date.now();
      if (left <= 0) {
        throw new Error(
          `The voice service did not get there. Calls: ${this.calls.join(", ")}`,
        );
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, 200));
        this.#waiting.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}
