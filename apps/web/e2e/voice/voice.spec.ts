import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { adminPage, newMember, type Person } from "../people.ts";
import { ADMIN, linkFromMail } from "../server.ts";
import { REFUSED_MIC } from "./playwright.config.ts";
import {
  HOW_TO_START,
  peopleInVoice,
  VOICE_COMPOSE,
  voiceIsUp,
} from "./service.ts";

/*
 * Voice at the table, on the real server, with the real voice service
 * and real browsers. Each browser has a made-up microphone that beeps.
 * The check does not trust the page: it measures the sound that arrived
 * in each browser, looks at the microphones the browser opened, and
 * asks the voice service itself who is in the room and who may talk.
 *
 * Ada and Sara sit at the table. Omid watches. Mina is a guest.
 */
test.describe.configure({ mode: "serial" });

const SARA: Person = {
  email: "sara@voice.test",
  name: "Sara",
  password: "sara-password-1",
};
const OMID: Person = {
  email: "omid@voice.test",
  name: "Omid",
  password: "omid-password-1",
};
const NIMA: Person = {
  email: "nima@voice.test",
  name: "Nima",
  password: "nima-password-1",
};
const MINA_EMAIL = "mina@voice.test";

declare global {
  interface Window {
    /** Every connection for sound that the page made. */
    voiceLines: RTCPeerConnection[];
    /** Every microphone that the browser opened for the page. */
    voiceMics: MediaStreamTrack[];
    /** How many times the page asked the browser for a microphone. */
    voiceMicAsked: number;
  }
}

/** Let the check see the sound and the microphones of a page. */
function spyOnSound(): void {
  window.voiceLines = [];
  window.voiceMics = [];
  window.voiceMicAsked = 0;
  const Real = window.RTCPeerConnection;
  window.RTCPeerConnection = new Proxy(Real, {
    construct(target, args: ConstructorParameters<typeof RTCPeerConnection>) {
      const line = new target(...args);
      window.voiceLines.push(line);
      return line;
    },
  });
  const devices = navigator.mediaDevices;
  const open = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async (wanted) => {
    window.voiceMicAsked += 1;
    const stream = await open(wanted);
    window.voiceMics.push(...stream.getAudioTracks());
    return stream;
  };
}

/** Give a person the spy, and say if their browser allows the microphone. */
async function equip(page: Page, allowMic: boolean): Promise<void> {
  await page.context().addInitScript(spyOnSound);
  if (process.env.VOICE_E2E_LOG) {
    page.on("console", (message) =>
      console.log(`[page ${message.type()}] ${message.text().slice(0, 400)}`),
    );
  }
  if (allowMic) await page.context().grantPermissions(["microphone"]);
}

/** The body of a reply: such as `{ table: { id } }`. */
type Reply = Record<string, Record<string, unknown> | undefined>;

/** Make a call of the site from a page, as that person. */
const call = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, url, json]) => {
      const reply = await fetch(url!, {
        method: m!,
        headers: json ? { "Content-Type": "application/json" } : undefined,
        body: json ?? undefined,
      });
      return {
        status: reply.status,
        json: (await reply.json().catch(() => null)) as Reply | null,
      };
    },
    [method, path, body === undefined ? null : JSON.stringify(body)] as const,
  );

/** How much sound arrived in a page so far, from everyone together. */
const soundIn = (page: Page) =>
  page.evaluate(async () => {
    let energy = 0;
    for (const line of window.voiceLines) {
      if (line.connectionState === "closed") continue;
      (await line.getStats()).forEach((entry: Record<string, unknown>) => {
        if (entry.type === "inbound-rtp" && entry.kind === "audio") {
          energy += (entry.totalAudioEnergy as number | undefined) ?? 0;
        }
      });
    }
    return energy;
  });

/** Sound arrives in this page now: it is more than it was a moment ago. */
async function hears(page: Page, why: string): Promise<void> {
  const before = await soundIn(page);
  await expect
    .poll(async () => (await soundIn(page)) - before, {
      message: why,
      timeout: 30_000,
    })
    .toBeGreaterThan(0.001);
}

/** No sound arrives in this page for a while. */
async function hearsNothing(page: Page, why: string): Promise<void> {
  // What was on its way a moment ago may still come in.
  await page.waitForTimeout(1500);
  const before = await soundIn(page);
  await page.waitForTimeout(3000);
  expect((await soundIn(page)) - before, why).toBeLessThan(0.00001);
}

/** How many microphones the browser has open for this page right now. */
const openMics = (page: Page) =>
  page.evaluate(
    () => window.voiceMics.filter((mic) => mic.readyState === "live").length,
  );
const micAsked = (page: Page) => page.evaluate(() => window.voiceMicAsked);

const voiceBox = (page: Page) => page.locator(".voice-box");
const micButton = (page: Page) =>
  voiceBox(page).getByRole("button", { name: /^Microphone:/ });
const soundButton = (page: Page) =>
  voiceBox(page).getByRole("button", { name: /^Sound of the table:/ });
/** The speaker mark of a person in the voice box. */
const markOf = (page: Page, name: string) =>
  voiceBox(page)
    .locator(".voice-box__person", { hasText: name })
    .locator(".voice-btn");
const note = (page: Page) => page.locator(".toast.is-on");

let ada: Page;
let sara: Page;
let omid: Page;
let tableId: string;
let ids: { ada: string; sara: string; omid: string };

const tablePath = () => `/tables/${tableId}?lang=en`;
const idOf = async (page: Page) =>
  (await call(page, "GET", "/api/session")).json!.user!.id as string;
/** The room of the table, as the voice service has it. */
const inVoice = () => peopleInVoice(tableId);
const whoMayTalk = async () =>
  (await inVoice())
    .filter((person) => person.mayTalk)
    .map((person) => person.id)
    .sort();
const whoIsIn = async () => (await inVoice()).map((person) => person.id).sort();

test.beforeAll(async ({ browser }) => {
  test.skip(!(await voiceIsUp()), HOW_TO_START);
  ada = await adminPage(browser);
  sara = await newMember(browser, ada, SARA);
  omid = await newMember(browser, ada, OMID);
  await equip(ada, true);
  await equip(sara, true);
  await equip(omid, true);
  ids = {
    ada: await idOf(ada),
    sara: await idOf(sara),
    omid: await idOf(omid),
  };

  // Ada opens a table with voice. She has seat 0.
  const made = await call(ada, "POST", "/api/tables", {
    game: "hokm",
    variant: null,
    name: "Voice table",
    visibility: "open",
    botsAllowed: true,
    voice: true,
    turnSeconds: null,
    stake: 0,
    options: {},
  });
  expect(made.status).toBe(200);
  tableId = made.json!.table!.id as string;
});

test("two people at a table hear each other, after each tapped Mic", async () => {
  await ada.goto(tablePath());
  await sara.goto(tablePath());
  await expect(voiceBox(sara)).toBeVisible();
  // Sara has no seat yet: she listens, and has a switch for the sound.
  await expect(soundButton(sara)).toHaveText("Sound on");
  await expect(micButton(sara)).toHaveCount(0);
  await sara.getByRole("button", { name: "Sit down" }).first().click();
  await expect(micButton(sara)).toHaveText("Mic off");
  await expect(micButton(ada)).toHaveText("Mic off");
  await expect.poll(whoMayTalk).toEqual([ids.ada, ids.sara].sort());

  // Nobody tapped Mic: no browser was asked for a microphone.
  expect(await micAsked(ada)).toBe(0);
  expect(await micAsked(sara)).toBe(0);
  await hearsNothing(sara, "nobody has the microphone on");

  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic on");
  expect(await openMics(ada)).toBe(1);
  await hears(sara, "Sara hears Ada");
  // Ada does not get her own sound back, and Sara sends nothing.
  await hearsNothing(ada, "only Ada talks");
  expect(await micAsked(sara)).toBe(0);

  await micButton(sara).click();
  await expect(micButton(sara)).toHaveText("Mic on");
  await hears(ada, "Ada hears Sara");
});

test("the speaking mark follows who talks, and Mic off stops the sound at the source", async () => {
  // Both talk: each sees the mark of the other.
  await expect(markOf(sara, "Ada")).toHaveClass(/is-talking/);
  await expect(markOf(ada, "Sara")).toHaveClass(/is-talking/);

  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic off");
  // The browser let go of the microphone, and the voice service gets
  // nothing from Ada any more.
  expect(await openMics(ada)).toBe(0);
  await expect
    .poll(async () => (await inVoice()).find((p) => p.id === ids.ada)?.sends)
    .toBe(false);
  await expect(markOf(sara, "Ada")).not.toHaveClass(/is-talking/);
  await micButton(sara).click();
  await expect(micButton(sara)).toHaveText("Mic off");
  await hearsNothing(sara, "Ada turned the mic off");
  await hearsNothing(ada, "Sara turned the mic off");
  await expect(markOf(ada, "Sara")).not.toHaveClass(/is-talking/);

  // Sara mutes Ada for herself: Ada talks, and Sara's page plays nothing
  // of it. The mark is red, and a second tap brings Ada back.
  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic on");
  await hears(sara, "Sara hears Ada again");
  await markOf(sara, "Ada").click();
  await expect(markOf(sara, "Ada")).toHaveClass(/is-muted/);
  await expect(note(sara)).toHaveText("Ada is muted for you.");
  await hearsNothing(sara, "Sara muted Ada");
  await markOf(sara, "Ada").click();
  await expect(markOf(sara, "Ada")).not.toHaveClass(/is-muted/);
  await hears(sara, "Sara hears Ada again, after the second tap");
});

test("a person who watches hears the table and cannot send, also with a changed page", async () => {
  await omid.goto(tablePath());
  await expect(soundButton(omid)).toHaveText("Sound on");
  await expect(micButton(omid)).toHaveCount(0);
  await expect(voiceBox(omid)).toContainText("Listening only: You");
  await expect(voiceBox(ada)).toContainText("Listening only: Omid");
  // Ada still talks.
  await hears(omid, "Omid hears Ada");
  await expect(markOf(omid, "Ada")).toHaveClass(/is-talking/);
  await expect.poll(whoIsIn).toEqual([ids.ada, ids.omid, ids.sara].sort());
  expect(await whoMayTalk()).toEqual([ids.ada, ids.sara].sort());
  expect(await micAsked(omid)).toBe(0);

  // The sound switch: off is silence in this page, on brings it back.
  await soundButton(omid).click();
  await expect(soundButton(omid)).toHaveText("Sound off");
  await hearsNothing(omid, "Omid turned the sound off");
  await soundButton(omid).click();
  await expect(soundButton(omid)).toHaveText("Sound on");
  await hears(omid, "Omid turned the sound on again");

  // Ada stops, so that any sound from now on would be Omid's.
  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic off");
  await hearsNothing(sara, "nobody talks");

  // Omid changes his page by hand: he takes a token for himself, and
  // talks to the voice service with its own library, past our page.
  const way = await call(omid, "POST", `/api/tables/${tableId}/voice`);
  expect(way.json).toMatchObject({ status: "ready" });
  await omid.addScriptTag({
    path: new URL(
      "../../../../node_modules/livekit-client/dist/livekit-client.umd.js",
      import.meta.url,
    ).pathname,
  });
  await omid.evaluate(
    async ({ url, token }) => {
      interface Room {
        connect(url: string, token: string): Promise<void>;
        disconnect(): Promise<void>;
        localParticipant: {
          permissions?: { canPublish: boolean };
          setMicrophoneEnabled(on: boolean): Promise<unknown>;
        };
      }
      const kit = (
        window as unknown as {
          LivekitClient: { Room: new () => Room };
        }
      ).LivekitClient;
      const room = new kit.Room();
      await room.connect(url, token);
      (window as unknown as { hackedRoom: Room }).hackedRoom = room;
    },
    way.json as unknown as { url: string; token: string },
  );
  // His second connection took the place of the one of the page. The
  // page says so, and its sound is off.
  await expect(note(omid)).toHaveText(
    "Voice for this table is now open in another tab or device.",
  );
  await expect(soundButton(omid)).toHaveText("Sound off");
  const tried = await omid.evaluate(async () => {
    interface Room {
      localParticipant: {
        permissions?: { canPublish: boolean };
        setMicrophoneEnabled(on: boolean): Promise<unknown>;
      };
    }
    const room = (window as unknown as { hackedRoom: Room }).hackedRoom;
    // Give the server time to set him right, as it does for everyone.
    await new Promise((done) => setTimeout(done, 3000));
    const mayTalk = room.localParticipant.permissions?.canPublish === true;
    const sound = await room.localParticipant.setMicrophoneEnabled(true).then(
      () => "sent",
      (error: Error) => `refused: ${error.message}`,
    );
    return { mayTalk, sound };
  });
  expect(tried.mayTalk).toBe(false);
  expect(tried.sound).toMatch(/^refused/);
  // The voice service gave him no right, and nobody got sound from him.
  expect(await whoMayTalk()).toEqual([ids.ada, ids.sara].sort());
  expect((await inVoice()).find((p) => p.id === ids.omid)?.sends).toBe(false);
  await hearsNothing(ada, "a person who watches cannot send");
  await hearsNothing(sara, "a person who watches cannot send");

  // A tap on the sound switch takes the voice back to the page.
  await omid.evaluate(() =>
    (
      window as unknown as { hackedRoom: { disconnect(): Promise<void> } }
    ).hackedRoom.disconnect(),
  );
  await soundButton(omid).click();
  await expect(soundButton(omid)).toHaveText("Sound on");
  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic on");
  await hears(omid, "Omid hears Ada again");
});

test("a person who leaves the seat stops sending, and a person who leaves the table is gone from voice", async () => {
  await micButton(sara).click();
  await expect(micButton(sara)).toHaveText("Mic on");
  await hears(ada, "Ada hears Sara");

  // Sara gives up her seat, and keeps the page of the table open.
  expect(
    (await call(sara, "POST", `/api/tables/${tableId}/leave`)).status,
  ).toBe(200);
  // Her page closes the microphone and shows the switch of a watcher.
  await expect(soundButton(sara)).toBeVisible();
  await expect(micButton(sara)).toHaveCount(0);
  await expect.poll(() => openMics(sara)).toBe(0);
  // The server took the right away: the voice service has it so.
  await expect.poll(whoMayTalk).toEqual([ids.ada]);
  await hearsNothing(ada, "Sara left her seat");
  // She still listens.
  await hears(sara, "Sara still hears Ada");
  expect(await whoIsIn()).toEqual([ids.ada, ids.omid, ids.sara].sort());

  // Omid goes back to the lobby: he is gone from the voice of the table.
  await omid.goto("/?lang=en");
  await expect.poll(whoIsIn).toEqual([ids.ada, ids.sara].sort());
  await expect(voiceBox(ada)).not.toContainText("Omid");
  // Sara sits down again. The microphone waits for a new tap.
  await sara.getByRole("button", { name: "Sit down" }).first().click();
  await expect(micButton(sara)).toHaveText("Mic off");
  await expect.poll(whoMayTalk).toEqual([ids.ada, ids.sara].sort());
  expect(await openMics(sara)).toBe(0);
});

test("a guest can talk when seated", async ({ browser }) => {
  expect(
    (
      await call(ada, "POST", `/api/tables/${tableId}/invites`, {
        email: MINA_EMAIL,
        locale: "en",
      })
    ).status,
  ).toBe(200);
  const link = await linkFromMail(MINA_EMAIL);
  const context = await browser.newContext();
  const mina = await context.newPage();
  await equip(mina, true);
  await mina.goto("/?lang=en");
  const joined = await call(mina, "POST", "/api/auth/guest", {
    token: link.split("/").at(-1),
    name: "Mina",
    locale: "en",
  });
  expect(joined.status).toBe(200);
  const minaId = joined.json!.user!.id as string;

  await mina.goto(tablePath());
  // A guest who watches listens, like everyone.
  await expect(soundButton(mina)).toHaveText("Sound on");
  await hears(mina, "Mina hears Ada");
  await mina.getByRole("button", { name: "Sit down" }).first().click();
  await expect(micButton(mina)).toHaveText("Mic off");
  await expect.poll(whoMayTalk).toEqual([ids.ada, minaId, ids.sara].sort());

  // Ada stops, Mina talks: the sound that Ada gets is Mina's.
  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic off");
  await micButton(mina).click();
  await expect(micButton(mina)).toHaveText("Mic on");
  await hears(ada, "Ada hears Mina");
  await expect(markOf(ada, "Mina")).toHaveClass(/is-talking/);

  // The guest gives up the seat and closes the browser: gone from the
  // table and from its voice.
  expect(
    (await call(mina, "POST", `/api/tables/${tableId}/leave`)).status,
  ).toBe(200);
  await expect.poll(whoMayTalk).toEqual([ids.ada, ids.sara].sort());
  await context.close();
  await expect.poll(whoIsIn).toEqual([ids.ada, ids.sara].sort());
});

test("a page that is loaded again comes back with the microphone, if the browser does not ask", async () => {
  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic on");
  await hears(sara, "Sara hears Ada");

  // Ada allowed the microphone for the site: no question after a reload.
  await ada.reload();
  await expect(micButton(ada)).toHaveText("Mic on");
  expect(await openMics(ada)).toBe(1);
  await hears(sara, "Sara hears Ada after the reload");

  // Sara had the microphone off: it stays off, and nothing is asked.
  await sara.reload();
  await expect(micButton(sara)).toHaveText("Mic off");
  await sara.waitForTimeout(2000);
  expect(await micAsked(sara)).toBe(0);
  await hears(sara, "Sara hears Ada after her own reload");
});

test("a page that is loaded again asks again, if the browser would ask", async () => {
  // The browser forgets that Ada allowed the microphone.
  await ada.context().clearPermissions();
  await ada.reload();
  await expect(voiceBox(ada)).toBeVisible();
  await ada.waitForTimeout(3000);
  // No microphone without a tap.
  await expect(micButton(ada)).toHaveText("Mic off");
  expect(await micAsked(ada)).toBe(0);
  await hearsNothing(sara, "Ada's microphone did not come back");

  // She taps Mic. The browser asks, and the answer is yes.
  await micButton(ada).click();
  await expect(micButton(ada)).toHaveText("Mic on");
  expect(await micAsked(ada)).toBe(1);
  await hears(sara, "Sara hears Ada");
});

test("the page says so when the browser refuses the microphone", async ({
  playwright,
}) => {
  // Nima's browser says "no" to every question about the microphone.
  const strict = await playwright.chromium.launch({ args: REFUSED_MIC });
  try {
    const nima = await newMember(strict, ada, NIMA);
    await equip(nima, false);
    await nima.goto(tablePath());
    await nima.getByRole("button", { name: "Sit down" }).first().click();
    await expect(micButton(nima)).toHaveText("Mic off");
    await expect
      .poll(whoMayTalk)
      .toContain((await call(nima, "GET", "/api/session")).json!.user!.id);
    await micButton(nima).click();
    await expect(note(nima)).toHaveText(
      "The browser did not allow the microphone. Allow it in the browser settings, then tap Mic again.",
    );
    await expect(micButton(nima)).toHaveText("Mic off");
    expect(await micAsked(nima)).toBe(1);
    expect(await openMics(nima)).toBe(0);
    // He hears the table all the same.
    await hears(nima, "Nima hears Ada");
    expect(
      (await call(nima, "POST", `/api/tables/${tableId}/leave`)).status,
    ).toBe(200);
  } finally {
    await strict.close();
  }
  await expect.poll(whoIsIn).toEqual([ids.ada, ids.sara].sort());
});

test("on the phone the buttons are under the cloth, also in Persian", async () => {
  await sara.setViewportSize({ width: 390, height: 844 });
  await sara.goto(`/tables/${tableId}?lang=fa`);
  const foot = sara.locator(".table-foot");
  const mic = foot.getByRole("button", { name: /^میکروفون:/ });
  await expect(mic).toHaveText("خاموش");
  await expect(sara.locator("html")).toHaveAttribute("dir", "rtl");
  await mic.click();
  await expect(mic).toHaveText("روشن");
  await hears(ada, "Ada hears Sara, who is on the phone");
  await mic.click();
  await expect(mic).toHaveText("خاموش");
  await sara.setViewportSize({ width: 1280, height: 720 });
  await sara.goto(tablePath());
});

test("the site works while the voice service is down, and voice comes back by itself", async () => {
  const compose = (...args: string[]) =>
    execFileSync("docker", ["compose", "-f", VOICE_COMPOSE, ...args], {
      stdio: "ignore",
    });
  compose("stop", "voice");
  try {
    // The people at the table lose the voice. The table stays.
    await expect(micButton(ada)).toHaveText("Mic off", { timeout: 60_000 });
    await ada.reload();
    await expect(
      ada.getByRole("heading", { name: "Voice table" }),
    ).toBeVisible();
    await expect(micButton(ada)).toHaveText("Mic off");
    // The voice box says so with no tap, and the button is dimmed.
    await expect(voiceBox(ada).locator('[role="status"]')).toHaveText(
      "Voice is not available right now.",
    );
    await expect(micButton(ada)).toHaveClass(/is-dim/);
    await micButton(ada).click();
    await expect(note(ada)).toHaveText("Voice is not available right now.");
    await expect(micButton(ada)).toHaveText("Mic off");
    expect(await micAsked(ada)).toBe(0);

    // On the phone there is no voice box. The button under the cloth is
    // dimmed, and a tap on it says why, with no need to open the chat.
    await sara.setViewportSize({ width: 390, height: 844 });
    const phoneMic = sara
      .locator(".table-foot")
      .getByRole("button", { name: /^Microphone:/ });
    await expect(phoneMic).toHaveClass(/is-dim/, { timeout: 60_000 });
    await expect(phoneMic).toHaveText("Mic off");
    await phoneMic.click();
    await expect(note(sara)).toHaveText("Voice is not available right now.");
    await expect(note(sara)).toBeInViewport();
    await expect(sara.getByRole("dialog")).toHaveCount(0);
    await sara.setViewportSize({ width: 1280, height: 720 });
    // The rest of the table works: Ada writes, Sara reads it.
    await ada.getByLabel("Write a message").last().fill("No voice, but hello");
    await ada.keyboard.press("Enter");
    await expect(sara.locator(".chat").last()).toContainText(
      "No voice, but hello",
    );
  } finally {
    compose("start", "voice");
  }
  // The pages find the voice service again with no reload.
  await expect.poll(voiceIsUp, { timeout: 60_000 }).toBe(true);
  await expect
    .poll(whoIsIn, { timeout: 90_000 })
    .toEqual([ids.ada, ids.sara].sort());
  await micButton(sara).click();
  await expect(micButton(sara)).toHaveText("Mic on");
  await hears(ada, "Ada hears Sara after the voice service came back");
});

test("when the table closes, everyone is out of its voice", async () => {
  for (const page of [sara, ada]) {
    expect(
      (await call(page, "POST", `/api/tables/${tableId}/leave`)).status,
    ).toBe(200);
  }
  await expect.poll(whoIsIn).toEqual([]);
  expect(ADMIN.name).toBe("Ada");
});
