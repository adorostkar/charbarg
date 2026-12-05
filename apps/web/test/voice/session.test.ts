import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RETRY_MS,
  RIGHT_WAIT_MS,
  VoiceGone,
  VoiceSession,
  type VoiceProblem,
} from "../../src/voice/session.ts";
import { FakeVoice } from "./fakeLink.ts";

describe("the voice of a table in a page", () => {
  let voice: FakeVoice;
  let notes: VoiceProblem[];
  let changes: number;
  let sessions: VoiceSession[];

  beforeEach(() => {
    vi.useFakeTimers();
    voice = new FakeVoice();
    notes = [];
    changes = 0;
    sessions = [];
  });
  afterEach(() => {
    for (const session of sessions) session.stop();
    vi.useRealTimers();
  });

  /** A page that opens table `t1`. A second call is the page loaded again. */
  const page = () => {
    const session = new VoiceSession({
      tableId: "t1",
      join: voice.join,
      open: voice.open,
      micAllowed: async () => voice.micAllowed,
      store: voice.store,
      onChange: () => (changes += 1),
      onNote: (problem) => notes.push(problem),
    });
    sessions.push(session);
    return session;
  };
  /** Let everything that is on its way happen. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  /** A page of a person who sits at the table and is in its voice. */
  const seated = async () => {
    voice.canTalk = true;
    const session = page();
    session.setPlace("seat");
    await settle();
    return session;
  };

  describe("coming in", () => {
    it("does nothing until the person is at the table", async () => {
      const session = page();
      await settle();
      expect(voice.joins).toBe(0);
      expect(session.snapshot.status).toBe("idle");
    });

    it("comes in for a person who watches, with the sound on and no microphone", async () => {
      const session = page();
      session.setPlace("watch");
      expect(session.snapshot.status).toBe("connecting");
      await settle();
      expect(session.snapshot).toMatchObject({
        status: "on",
        soundOn: true,
        micOn: false,
        problem: null,
      });
      expect(voice.link.token).toBe("token-1");
      // A tap on "Mic" does nothing for a person with no seat.
      session.toggleMic();
      await settle();
      expect(voice.link.micOpened).toBe(0);
      expect(notes).toEqual([]);
    });

    it("leaves when the person leaves the table, and when the page goes away", async () => {
      const session = await seated();
      session.setPlace("away");
      expect(voice.link.closed).toBe(true);
      expect(session.snapshot.status).toBe("idle");
      session.setPlace("watch");
      await settle();
      expect(voice.links).toHaveLength(2);
      session.stop();
      expect(voice.link.closed).toBe(true);
    });

    it("drops a connection that opens after the person left", async () => {
      const session = page();
      session.setPlace("watch");
      session.setPlace("away");
      await settle();
      expect(voice.links.every((link) => link.closed)).toBe(true);
      expect(session.snapshot.status).toBe("idle");
    });
  });

  describe("a site without voice, and a voice service that is down", () => {
    it("shows that voice is not available, and does not try again", async () => {
      voice.reply = { status: "unavailable", reason: "off" };
      const session = page();
      session.setPlace("seat");
      await settle();
      expect(session.snapshot).toMatchObject({
        status: "unavailable",
        problem: "off",
        micOn: false,
        soundOn: false,
      });
      // No note that nobody asked for: the page shows the problem.
      expect(notes).toEqual([]);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(voice.joins).toBe(1);
      // A tap on "Mic" says it, and opens nothing.
      session.toggleMic();
      await settle();
      expect(notes).toEqual(["off"]);
      expect(voice.joins).toBe(1);
    });

    it("tries again by itself when the voice service does not answer", async () => {
      voice.reply = { status: "unavailable", reason: "down" };
      const session = page();
      session.setPlace("watch");
      await settle();
      expect(session.snapshot).toMatchObject({
        status: "unavailable",
        problem: "down",
      });
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]!);
      expect(voice.joins).toBe(2);
      // It is back: the next try gets in.
      voice.reply = {
        status: "ready",
        url: "wss://voice.test",
        token: "token-2",
      };
      await vi.advanceTimersByTimeAsync(RETRY_MS[1]!);
      expect(session.snapshot).toMatchObject({ status: "on", problem: null });
      expect(notes).toEqual([]);
    });

    it("tries again when the address of the voice service cannot be reached", async () => {
      voice.unreachable = true;
      const session = page();
      session.setPlace("watch");
      await settle();
      expect(session.snapshot.problem).toBe("down");
      voice.unreachable = false;
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]!);
      expect(session.snapshot.status).toBe("on");
    });

    it("tells a person who tapped Mic while it was still connecting", async () => {
      voice.reply = { status: "unavailable", reason: "down" };
      const session = page();
      session.setPlace("seat");
      // The answer of the server is not here yet.
      session.toggleMic();
      await settle();
      expect(session.snapshot).toMatchObject({ problem: "down", micOn: false });
      expect(notes).toEqual(["down"]);
      // A tap while it is known to be down tells it once, not twice.
      session.toggleMic();
      await settle();
      expect(notes).toEqual(["down", "down"]);
      // The tap is forgotten: the microphone does not open by itself
      // when voice comes back.
      voice.reply = { status: "ready", url: "wss://voice.test", token: "t" };
      voice.canTalk = true;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(session.snapshot.status).toBe("on");
      expect(voice.link.micOpened).toBe(0);
    });

    it("stops when the table is gone", async () => {
      voice.reply = new VoiceGone("not_found");
      const session = page();
      session.setPlace("watch");
      await settle();
      expect(session.snapshot).toMatchObject({ status: "idle", problem: null });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(voice.joins).toBe(1);
      expect(notes).toEqual([]);
    });
  });

  describe("the microphone", () => {
    it("stays closed until the person taps Mic", async () => {
      const session = await seated();
      expect(session.snapshot).toMatchObject({ status: "on", micOn: false });
      expect(voice.link.micOpened).toBe(0);
      session.toggleMic();
      await settle();
      expect(voice.link.micOpen).toBe(true);
      expect(session.snapshot.micOn).toBe(true);
    });

    it("closes the microphone for real on the next tap", async () => {
      const session = await seated();
      session.toggleMic();
      await settle();
      session.toggleMic();
      await settle();
      expect(voice.link.micOpen).toBe(false);
      expect(session.snapshot.micOn).toBe(false);
    });

    it("waits for the right to talk, which comes a moment after coming in", async () => {
      const session = page();
      session.setPlace("seat");
      await settle();
      session.toggleMic();
      await settle();
      expect(voice.link.micOpen).toBe(false);
      voice.link.giveRight(true);
      await settle();
      expect(voice.link.micOpen).toBe(true);
      expect(session.snapshot).toMatchObject({ micOn: true, problem: null });
      expect(notes).toEqual([]);
    });

    it("says so when the right to talk does not come", async () => {
      const session = page();
      session.setPlace("seat");
      await settle();
      session.toggleMic();
      await vi.advanceTimersByTimeAsync(RIGHT_WAIT_MS);
      expect(session.snapshot).toMatchObject({
        micOn: false,
        problem: "notReady",
      });
      expect(notes).toEqual(["notReady"]);
      // The right comes later: the microphone stays closed until a new tap.
      voice.link.giveRight(true);
      await settle();
      expect(voice.link.micOpened).toBe(0);
    });

    it("opens after the connection is up, when the tap came before", async () => {
      voice.canTalk = true;
      const session = page();
      session.setPlace("seat");
      session.toggleMic();
      await settle();
      expect(session.snapshot).toMatchObject({ status: "on", micOn: true });
    });

    it.each(["micRefused", "noMic", "micFailed"] as const)(
      "says %s when the microphone does not open",
      async (problem) => {
        voice.micProblem = problem;
        const session = await seated();
        session.toggleMic();
        await settle();
        expect(session.snapshot).toMatchObject({ micOn: false, problem });
        expect(notes).toEqual([problem]);
        // The person allowed it in the browser and taps again.
        voice.link.micProblem = null;
        session.toggleMic();
        await settle();
        expect(session.snapshot).toMatchObject({ micOn: true, problem: null });
      },
    );

    it("closes when the person gives up the seat", async () => {
      const session = await seated();
      session.toggleMic();
      await settle();
      session.setPlace("watch");
      await settle();
      expect(voice.link.micOpen).toBe(false);
      expect(session.snapshot).toMatchObject({ status: "on", micOn: false });
      // Still in the voice of the table, to listen.
      expect(voice.link.closed).toBe(false);
      // With a seat again, the microphone waits for a new tap.
      session.setPlace("seat");
      voice.link.giveRight(true);
      await settle();
      expect(voice.link.micOpen).toBe(false);
    });

    it("closes when the server takes the right to talk away", async () => {
      const session = await seated();
      session.toggleMic();
      await settle();
      voice.link.giveRight(false);
      await settle();
      expect(session.snapshot.micOn).toBe(false);
      expect(voice.link.micOpen).toBe(false);
    });
  });

  describe("a page that is loaded again", () => {
    it("opens the microphone again with no tap, if the browser does not ask", async () => {
      const first = await seated();
      first.toggleMic();
      await settle();
      first.stop();
      voice.micAllowed = true;
      const second = await seated();
      expect(voice.links).toHaveLength(2);
      expect(voice.link.micOpen).toBe(true);
      expect(second.snapshot.micOn).toBe(true);
    });

    it("waits for a tap, if the browser would ask again", async () => {
      const first = await seated();
      first.toggleMic();
      await settle();
      first.stop();
      voice.micAllowed = false;
      const second = await seated();
      expect(voice.link.micOpened).toBe(0);
      expect(second.snapshot.micOn).toBe(false);
      expect(notes).toEqual([]);
      // Not at the next load either.
      second.stop();
      voice.micAllowed = true;
      await seated();
      expect(voice.link.micOpened).toBe(0);
    });

    it("keeps the microphone closed for a person who had turned it off", async () => {
      const first = await seated();
      first.toggleMic();
      await settle();
      first.toggleMic();
      await settle();
      first.stop();
      voice.micAllowed = true;
      await seated();
      expect(voice.link.micOpened).toBe(0);
    });

    it("does not open the microphone of a person who has no seat any more", async () => {
      const first = await seated();
      first.toggleMic();
      await settle();
      first.stop();
      voice.micAllowed = true;
      voice.canTalk = false;
      const second = page();
      second.setPlace("watch");
      await settle();
      expect(voice.link.micOpened).toBe(0);
    });

    it("remembers who was muted and that the sound was off", async () => {
      const first = page();
      first.setPlace("watch");
      await settle();
      first.toggleMuted("sara");
      first.toggleSound();
      first.stop();
      const second = page();
      second.setPlace("watch");
      await settle();
      expect(second.snapshot).toMatchObject({
        muted: ["sara"],
        soundOn: false,
      });
      expect(voice.link.quiet).toEqual({ ids: ["sara"], everyone: true });
    });
  });

  describe("the sound", () => {
    it("mutes one person for me only, and brings them back", async () => {
      const session = await seated();
      session.toggleMuted("sara");
      expect(session.snapshot.muted).toEqual(["sara"]);
      expect(voice.link.quiet).toEqual({ ids: ["sara"], everyone: false });
      session.toggleMuted("sara");
      expect(session.snapshot.muted).toEqual([]);
      expect(voice.link.quiet).toEqual({ ids: [], everyone: false });
    });

    it("turns the sound of the table off and on for a person who watches", async () => {
      const session = page();
      session.setPlace("watch");
      await settle();
      session.toggleSound();
      expect(session.snapshot.soundOn).toBe(false);
      expect(voice.link.quiet.everyone).toBe(true);
      session.toggleSound();
      await settle();
      expect(session.snapshot.soundOn).toBe(true);
      expect(voice.link.quiet.everyone).toBe(false);
    });

    it("plays after the first tap, when the browser held the sound back", async () => {
      voice.canPlay = false;
      const session = page();
      session.setPlace("watch");
      await settle();
      expect(session.snapshot).toMatchObject({
        status: "on",
        soundOn: false,
        needsTap: true,
      });
      session.tapped();
      await settle();
      expect(voice.link.played).toBe(1);
      expect(session.snapshot).toMatchObject({
        soundOn: true,
        needsTap: false,
      });
      // No more asking after that.
      session.tapped();
      expect(voice.link.played).toBe(1);
    });

    it("tells who talks", async () => {
      const session = await seated();
      voice.link.events.talking(["sara", "omid"]);
      expect(session.snapshot.talking).toEqual(["sara", "omid"]);
      voice.link.events.talking([]);
      expect(session.snapshot.talking).toEqual([]);
    });
  });

  describe("a connection that ends", () => {
    it("comes back by itself after it was lost, with the microphone as it was", async () => {
      const session = await seated();
      session.toggleMic();
      await settle();
      const lost = voice.link;
      lost.events.ended("lost");
      expect(session.snapshot).toMatchObject({
        status: "connecting",
        micOn: false,
        talking: [],
      });
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]!);
      expect(voice.link).not.toBe(lost);
      expect(session.snapshot).toMatchObject({ status: "on", micOn: true });
    });

    it("comes back after the server put the person out for a moment", async () => {
      const session = page();
      session.setPlace("watch");
      await settle();
      voice.link.events.ended("removed");
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]!);
      expect(voice.links).toHaveLength(2);
      expect(session.snapshot.status).toBe("on");
    });

    it("does not fight with another tab of the same person", async () => {
      const session = await seated();
      session.toggleMic();
      await settle();
      voice.link.events.ended("elsewhere");
      expect(session.snapshot).toMatchObject({
        status: "unavailable",
        problem: "elsewhere",
        micOn: false,
      });
      expect(notes).toEqual(["elsewhere"]);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(voice.links).toHaveLength(1);
      // A tap on "Mic" takes the voice back to this tab.
      session.toggleMic();
      await settle();
      expect(voice.links).toHaveLength(2);
      expect(session.snapshot).toMatchObject({ status: "on", micOn: true });
    });

    it("ignores what an old connection still says", async () => {
      const session = await seated();
      const old = voice.link;
      old.events.ended("lost");
      await vi.advanceTimersByTimeAsync(RETRY_MS[0]!);
      old.events.talking(["sara"]);
      old.events.ended("lost");
      expect(session.snapshot).toMatchObject({ status: "on", talking: [] });
    });
  });
});
