import { API, type CreateTableRequest } from "@charbarg/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { VOICE_EVENTS_PATH, VOICE_EVENTS_TYPE } from "../src/voice/events.ts";
import { readToken, signToken } from "../src/voice/jwt.ts";
import { JOIN_TOKEN_SECONDS } from "../src/voice/livekit.ts";
import { FakeVoice, VOICE_KEY, VOICE_SECRET } from "./helpers/fake-voice.ts";
import { testGames } from "./helpers/games.ts";
import { type Client, linkToken, startTestServer } from "./helpers/server.ts";
import { TableSocket } from "./helpers/socket.ts";

type TestServer = Awaited<ReturnType<typeof startTestServer>>;

const voiceTable: CreateTableRequest = {
  game: "spades",
  variant: null,
  name: "Talk table",
  visibility: "open",
  botsAllowed: false,
  voice: true,
  turnSeconds: null,
  stake: 0,
  options: {},
};

describe("the signed tokens of voice", () => {
  const now = 1_800_000_000_000;
  const seconds = now / 1000;
  const good = { iss: "charbarg", nbf: seconds - 10, exp: seconds + 60 };

  it("reads back what it signed", () => {
    const token = signToken({ ...good, sub: "u1" }, "secret");
    expect(readToken(token, "secret", now)).toEqual({ ...good, sub: "u1" });
  });

  it("refuses a token of another secret, and one that was changed", () => {
    const token = signToken({ ...good, sub: "u1" }, "secret");
    expect(readToken(token, "other secret", now)).toBeNull();
    const [head, , signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...good, sub: "u2" }));
    expect(
      readToken(
        `${head}.${forged.toString("base64url")}.${signature}`,
        "secret",
        now,
      ),
    ).toBeNull();
    expect(readToken("not a token", "secret", now)).toBeNull();
    expect(readToken("", "secret", now)).toBeNull();
  });

  it("refuses a token that is too old, not good yet, or has no end", () => {
    const token = signToken(good, "secret");
    expect(readToken(token, "secret", now + 59_000)).not.toBeNull();
    expect(readToken(token, "secret", now + 60_000)).toBeNull();
    expect(readToken(token, "secret", now - 11_000)).toBeNull();
    expect(
      readToken(signToken({ iss: "x" }, "secret"), "secret", now),
    ).toBeNull();
  });

  it("refuses a token that says it needs no signature", () => {
    const part = (value: unknown) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    expect(
      readToken(`${part({ alg: "none" })}.${part(good)}.`, "secret", now),
    ).toBeNull();
  });
});

describe("the settings of voice", () => {
  it("runs without voice when no voice service is named", () => {
    expect(loadConfig({}).voice).toBeNull();
    // A secret alone turns nothing on.
    expect(loadConfig({ VOICE_SECRET }).voice).toBeNull();
  });

  it("sends browsers to the address of the site, or to the one that is set", () => {
    const env = { VOICE_API_URL: "http://voice:7880/", VOICE_SECRET };
    expect(
      loadConfig({ ...env, PUBLIC_URL: "https://cards.example.com" }).voice,
    ).toEqual({
      apiUrl: "http://voice:7880",
      url: "wss://cards.example.com",
      key: "charbarg",
      secret: VOICE_SECRET,
    });
    expect(loadConfig(env).voice?.url).toBe("ws://localhost:3000");
    expect(
      loadConfig({ ...env, VOICE_URL: "ws://127.0.0.1:7880" }).voice?.url,
    ).toBe("ws://127.0.0.1:7880");
  });

  it("does not start with voice on and no good secret", () => {
    const VOICE_API_URL = "http://voice:7880";
    expect(() => loadConfig({ VOICE_API_URL })).toThrow(/VOICE_SECRET/);
    expect(() =>
      loadConfig({ VOICE_API_URL, VOICE_SECRET: "too short" }),
    ).toThrow(/VOICE_SECRET.*32/s);
    expect(() =>
      loadConfig({ VOICE_API_URL: "voice:7880", VOICE_SECRET }),
    ).toThrow(/VOICE_API_URL/);
  });
});

describe("voice at a table", () => {
  let voice: FakeVoice;
  let server: TestServer;
  let ali: Client;
  let sara: Client;
  let omid: Client;
  let sockets: TableSocket[];
  /** The ids of the accounts, by name. */
  let ids: Record<string, string>;

  const start = (env: Record<string, string> = {}) =>
    startTestServer({
      games: testGames(),
      listen: true,
      env: { VOICE_API_URL: voice.url, VOICE_SECRET, ...env },
    });

  beforeEach(async () => {
    voice = await new FakeVoice().start();
    server = await start();
    ali = await server.admin();
    const saraIn = await server.member("Sara");
    const omidIn = await server.member("Omid");
    sara = saraIn.browser;
    omid = omidIn.browser;
    ids = {
      ali: (await ali.ok(API.getSession)).user!.id,
      sara: saraIn.user.id,
      omid: omidIn.user.id,
    };
    sockets = [];
  });
  afterEach(async () => {
    await Promise.all(sockets.map((socket) => socket.close()));
    await server.close();
    await voice.stop();
  });

  const open = async (who: Client, changes: Partial<CreateTableRequest> = {}) =>
    (await who.ok(API.createTable, { ...voiceTable, ...changes })).table.id;
  /** Open the page of a table: a socket to it. */
  const watch = async (who: Client, tableId: string) => {
    const socket = new TableSocket(server.address!, tableId, who);
    sockets.push(socket);
    await socket.waitFor((message) => message.type === "table");
    return socket;
  };
  const join = (who: Client, tableId: string) =>
    who.ok(API.joinVoice, undefined, { tableId });
  const post = (event: { body: string; authorization?: string }) =>
    server.app.inject({
      method: "POST",
      url: VOICE_EVENTS_PATH,
      headers: {
        "content-type": VOICE_EVENTS_TYPE,
        ...(event.authorization ? { authorization: event.authorization } : {}),
      },
      payload: event.body,
    });
  /** Ask for a token and come into the room with it, as a page does. */
  const comeIn = async (who: Client, tableId: string) => {
    const reply = await join(who, tableId);
    if (reply.status !== "ready") throw new Error("Voice is not ready");
    expect((await post(voice.comeIn(reply.token))).statusCode).toBe(200);
    return reply.token;
  };
  const people = async (
    tableId: string,
    wanted: { talk: string[]; listen: string[] },
  ) => {
    const sorted = { talk: wanted.talk.sort(), listen: wanted.listen.sort() };
    await voice
      .until(
        () => JSON.stringify(voice.people(tableId)) === JSON.stringify(sorted),
      )
      .catch(() => {});
    expect(voice.people(tableId)).toEqual(sorted);
  };

  describe("who is let in", () => {
    it("gives a seated person a token that only lets them listen", async () => {
      const tableId = await open(ali);
      const before = Date.now();
      const reply = await join(ali, tableId);
      expect(reply).toMatchObject({
        status: "ready",
        url: "wss://cards.example.com",
      });
      if (reply.status !== "ready") return;
      const claims = readToken(reply.token, VOICE_SECRET, Date.now())!;
      expect(claims).toMatchObject({
        iss: VOICE_KEY,
        sub: ids.ali,
        video: {
          room: tableId,
          roomJoin: true,
          canSubscribe: true,
          // Never in the token: the server gives it in the room.
          canPublish: false,
          canPublishData: false,
        },
      });
      const exp = (claims.exp as number) * 1000;
      expect(exp).toBeGreaterThan(before);
      expect(exp).toBeLessThanOrEqual(Date.now() + JOIN_TOKEN_SECONDS * 1000);
      // The token is too old one minute later.
      expect(
        readToken(
          reply.token,
          VOICE_SECRET,
          Date.now() + JOIN_TOKEN_SECONDS * 1000,
        ),
      ).toBeNull();
      // The room is there for the browser to come into.
      expect(voice.rooms.has(tableId)).toBe(true);
    });

    it("lets in only the people at the table", async () => {
      const tableId = await open(ali);
      const id = { tableId };
      expect(await server.client().fail(API.joinVoice, undefined, id)).toEqual({
        status: 401,
        code: "unauthorized",
      });
      // Sara may see the table, but she does not sit and has not opened it.
      expect(await sara.fail(API.joinVoice, undefined, id)).toEqual({
        status: 403,
        code: "forbidden",
      });
      await watch(sara, tableId);
      expect((await join(sara, tableId)).status).toBe("ready");
      // A table Sara may not see looks like no table at all.
      await ali.ok(API.leaveTable, undefined, id);
      const hidden = await open(ali, { visibility: "private" });
      for (const unknown of [hidden, "no-such-table"]) {
        expect(
          await sara.fail(API.joinVoice, undefined, { tableId: unknown }),
        ).toEqual({ status: 404, code: "not_found" });
      }
    });

    it("has no voice at a table that was opened without it", async () => {
      const tableId = await open(ali, { voice: false });
      expect(await ali.fail(API.joinVoice, undefined, { tableId })).toEqual({
        status: 400,
        code: "bad_request",
      });
      // Only the look at the rooms that every start makes.
      expect(voice.calls).toEqual(["ListRooms"]);
    });

    it("says so when the voice service does not answer", async () => {
      const tableId = await open(ali);
      voice.broken = true;
      expect(await join(ali, tableId)).toEqual({
        status: "unavailable",
        reason: "down",
      });
      voice.broken = false;
      expect((await join(ali, tableId)).status).toBe("ready");
    });
  });

  describe("who may talk", () => {
    it("lets a seated person talk and a person who watches only listen", async () => {
      const tableId = await open(ali);
      await comeIn(ali, tableId);
      await people(tableId, { talk: [ids.ali!], listen: [] });
      await watch(sara, tableId);
      await comeIn(sara, tableId);
      await people(tableId, { talk: [ids.ali!], listen: [ids.sara!] });
      // Sara sits down: now she may talk.
      await sara.ok(API.sitDown, {}, { tableId });
      await people(tableId, { talk: [ids.ali!, ids.sara!], listen: [] });
    });

    it("takes the right to talk away when a person leaves the seat", async () => {
      const tableId = await open(ali);
      await watch(sara, tableId);
      await sara.ok(API.sitDown, {}, { tableId });
      await comeIn(ali, tableId);
      await comeIn(sara, tableId);
      await people(tableId, { talk: [ids.ali!, ids.sara!], listen: [] });
      // Sara gives up the seat and keeps the page open: she watches.
      await sara.ok(API.leaveTable, undefined, { tableId });
      await people(tableId, { talk: [ids.ali!], listen: [ids.sara!] });
    });

    it("puts a person out who leaves the table", async () => {
      const tableId = await open(ali);
      const page = await watch(sara, tableId);
      await watch(omid, tableId);
      await omid.ok(API.sitDown, {}, { tableId });
      await comeIn(ali, tableId);
      await comeIn(sara, tableId);
      await comeIn(omid, tableId);
      await people(tableId, {
        talk: [ids.ali!, ids.omid!],
        listen: [ids.sara!],
      });
      // Sara closes the page. Omid gives up the seat with no page open.
      await page.close();
      await people(tableId, { talk: [ids.ali!, ids.omid!], listen: [] });
      await Promise.all(sockets.splice(0).map((socket) => socket.close()));
      await omid.ok(API.leaveTable, undefined, { tableId });
      await people(tableId, { talk: [ids.ali!], listen: [] });
    });

    it("gives nothing for a token from before the person left the seat", async () => {
      const tableId = await open(ali);
      const page = await watch(sara, tableId);
      await sara.ok(API.sitDown, {}, { tableId });
      const old = await join(sara, tableId);
      if (old.status !== "ready") throw new Error("Voice is not ready");
      await sara.ok(API.leaveTable, undefined, { tableId });
      // She still watches: the old token lets her listen, not talk.
      await post(voice.comeIn(old.token));
      await people(tableId, { talk: [], listen: [ids.sara!] });
      // After she closed the page, the same token lets her in for a
      // moment, and the server puts her out.
      await page.close();
      await people(tableId, { talk: [], listen: [] });
      await post(voice.comeIn(old.token));
      await voice.until(() =>
        voice.calls.includes(`RemoveParticipant ${tableId} ${ids.sara}`),
      );
      await people(tableId, { talk: [], listen: [] });
    });

    it("lets a guest talk when seated, and only at the table of the invite", async () => {
      const tableId = await open(ali);
      await ali.ok(
        API.inviteToTable,
        { email: "mina@example.com" },
        { tableId },
      );
      const mina = server.client();
      const { user } = await mina.ok(API.joinAsGuest, {
        token: linkToken(server.mailer.last("mina@example.com")),
        name: "Mina",
        locale: "en",
      });
      await watch(mina, tableId);
      await comeIn(mina, tableId);
      await people(tableId, { talk: [], listen: [user.id] });
      await mina.ok(API.sitDown, {}, { tableId });
      await people(tableId, { talk: [user.id], listen: [] });
      // Another table does not exist for a guest.
      const other = await open(sara);
      expect(
        await mina.fail(API.joinVoice, undefined, { tableId: other }),
      ).toEqual({ status: 404, code: "not_found" });
    });

    it("closes the room when the table closes", async () => {
      const tableId = await open(ali);
      await watch(sara, tableId);
      await comeIn(ali, tableId);
      await comeIn(sara, tableId);
      await people(tableId, { talk: [ids.ali!], listen: [ids.sara!] });
      // The last person leaves: the table is gone.
      await ali.ok(API.leaveTable, undefined, { tableId });
      await voice.until(() => !voice.rooms.has(tableId));
      expect(voice.calls).toContain(`DeleteRoom ${tableId}`);
    });

    it("tries again when the voice service fails for a moment", async () => {
      const tableId = await open(ali);
      await watch(sara, tableId);
      await sara.ok(API.sitDown, {}, { tableId });
      await comeIn(sara, tableId);
      await people(tableId, { talk: [ids.sara!], listen: [] });
      voice.broken = true;
      await sara.ok(API.leaveTable, undefined, { tableId });
      await new Promise((resolve) => setTimeout(resolve, 300));
      // Nothing got through: the service still has the old right.
      expect(voice.people(tableId).talk).toEqual([ids.sara]);
      voice.broken = false;
      await people(tableId, { talk: [], listen: [ids.sara!] });
    });
  });

  describe("the events of the voice service", () => {
    it("takes only an event that the voice service signed", async () => {
      const tableId = await open(ali);
      const token = await comeIn(ali, tableId);
      await people(tableId, { talk: [ids.ali!], listen: [] });
      const calls = voice.calls.length;
      const good = voice.event("participant_joined", tableId, ids.ali!);
      const refused = [
        // Signed with another secret.
        voice.event("participant_joined", tableId, ids.ali!, "x".repeat(40)),
        // Signed for another body.
        { ...good, body: good.body.replace(tableId, "another-table") },
        // The token of a browser is not the signature of an event.
        { ...good, authorization: token },
        // An old signature.
        {
          ...good,
          authorization: signToken(
            {
              ...readToken(good.authorization, VOICE_SECRET, Date.now()),
              exp: 1,
            },
            VOICE_SECRET,
          ),
        },
        { body: good.body },
      ];
      for (const event of refused) {
        const reply = await post(event);
        expect(reply.statusCode).toBe(401);
        expect(reply.json().error.code).toBe("unauthorized");
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(voice.calls.length).toBe(calls);
      expect((await post(good)).statusCode).toBe(200);
      await voice.until(() => voice.calls.length > calls);
    });
  });

  describe("after a restart", () => {
    it("sets right the rooms that were left from before", async () => {
      const tableId = await open(ali);
      await watch(sara, tableId);
      await sara.ok(API.sitDown, {}, { tableId });
      await comeIn(ali, tableId);
      await comeIn(sara, tableId);
      await people(tableId, { talk: [ids.ali!, ids.sara!], listen: [] });
      await Promise.all(sockets.splice(0).map((socket) => socket.close()));
      await server.stop();
      // While the server is away: a room of a table that is gone, and a
      // stranger who talks in the room of this table.
      voice.rooms.set("gone-table", new Map());
      voice.rooms
        .get(tableId)!
        .set("stranger", { identity: "stranger", canPublish: true });
      server = await start({ DATABASE_URL: server.database.url });
      await voice.until(() => !voice.rooms.has("gone-table"));
      // The two still have their seats, so they still talk.
      await people(tableId, { talk: [ids.ali!, ids.sara!], listen: [] });
    });

    it("waits for a voice service that comes up after the server", async () => {
      await server.stop();
      voice.rooms.set("gone-table", new Map());
      voice.broken = true;
      server = await start({ DATABASE_URL: server.database.url });
      expect(voice.rooms.has("gone-table")).toBe(true);
      voice.broken = false;
      await voice.until(() => !voice.rooms.has("gone-table"));
    });
  });
});

describe("a site without voice", () => {
  let server: TestServer;
  afterEach(() => server.close());

  it("does not show the voice of a table from the time when the site had voice", async () => {
    // The site has voice. A table is opened with voice.
    const voice = await new FakeVoice().start();
    const withVoice = { VOICE_API_URL: voice.url, VOICE_SECRET };
    server = await startTestServer({ games: testGames(), env: withVoice });
    const ali = await server.admin();
    expect((await ali.ok(API.getSite)).voice).toBe(true);
    const { table } = await ali.ok(API.createTable, voiceTable);
    expect(table.voice).toBe(true);
    expect((await ali.ok(API.listTables)).tables[0]!.voice).toBe(true);
    // A table that did not ask for voice has none, on any site.
    await ali.ok(API.leaveTable, undefined, { tableId: table.id });
    const quiet = await ali.ok(API.createTable, {
      ...voiceTable,
      voice: false,
    });
    expect(quiet.table.voice).toBe(false);
    await ali.ok(API.leaveTable, undefined, { tableId: quiet.table.id });
    const kept = (await ali.ok(API.createTable, voiceTable)).table;
    await server.stop();
    await voice.stop();

    // The site starts again without voice. The table is still there.
    server = await startTestServer({
      database: server.database,
      games: testGames(),
    });
    const again = server.client();
    again.cookie = ali.cookie;
    expect((await again.ok(API.getSite)).voice).toBe(false);
    const seen = (await again.ok(API.getTable, undefined, { tableId: kept.id }))
      .table;
    expect(seen.voice).toBe(false);
    // The call for voice says why there is none.
    expect(
      await again.ok(API.joinVoice, undefined, { tableId: kept.id }),
    ).toEqual({ status: "unavailable", reason: "off" });
    // The table keeps its setting: it has voice again once the site has.
    const [row] = await server.db
      .selectFrom("tables")
      .select("voice")
      .where("id", "=", kept.id)
      .execute();
    expect(row!.voice).toBe(1);
  });

  it("gives a new table no voice, and takes no events", async () => {
    server = await startTestServer({ games: testGames() });
    const ali = await server.admin();
    expect((await ali.ok(API.getSite)).voice).toBe(false);
    // The form asks for voice. The table does not claim it.
    const { table } = await ali.ok(API.createTable, voiceTable);
    expect(table.voice).toBe(false);
    expect(
      (await ali.fail(API.joinVoice, undefined, { tableId: table.id })).code,
    ).toBe("bad_request");
    const reply = await server.app.inject({
      method: "POST",
      url: VOICE_EVENTS_PATH,
      headers: { "content-type": VOICE_EVENTS_TYPE },
      payload: "{}",
    });
    expect(reply.statusCode).toBe(404);
  });
});
