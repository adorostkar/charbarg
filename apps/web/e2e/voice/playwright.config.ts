import { defineConfig, devices } from "@playwright/test";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { API_URL, WEB_PORT, WEB_URL } from "../server.ts";
import {
  VOICE_API_URL,
  VOICE_KEY,
  VOICE_SECRET,
  VOICE_URL,
} from "./service.ts";

/**
 * The sound of the made-up microphones: a voice-like hum that goes on
 * and on, in short bursts like the parts of words. The beep that the
 * browser makes by itself is too short for the voice service to count
 * as talking.
 */
function humFile(): string {
  const file = join(tmpdir(), "charbarg-voice-check-hum.wav");
  if (existsSync(file)) return file;
  const rate = 48_000;
  const seconds = 4;
  const samples = rate * seconds;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // plain samples
  wav.writeUInt16LE(1, 22); // one channel
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    // A low tone with overtones, as a voice has.
    const tone =
      Math.sin(2 * Math.PI * 160 * t) +
      0.6 * Math.sin(2 * Math.PI * 320 * t) +
      0.4 * Math.sin(2 * Math.PI * 640 * t) +
      0.3 * Math.sin(2 * Math.PI * 1280 * t);
    // Four bursts a second, each a little longer than the gap after it.
    const burst = (t * 4) % 1 < 0.75 ? 1 : 0;
    wav.writeInt16LE(Math.round(tone * burst * 0.3 * 32767), 44 + i * 2);
  }
  writeFileSync(file, wav);
  return file;
}

/**
 * A made-up microphone in place of a real one. The browser says "yes"
 * by itself when a page asks for the microphone.
 */
export const FAKE_MIC = [
  "--use-fake-device-for-media-stream",
  `--use-file-for-fake-audio-capture=${humFile()}`,
  "--use-fake-ui-for-media-stream",
];
/** The same, but the browser says "no" when a page asks. */
export const REFUSED_MIC = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream=deny",
];

/** The folder of the web app: the commands below run there. */
const WEB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * The check of voice at the table, in real browsers with made-up
 * microphones: `npm run e2e:voice`. It is apart from the other checks,
 * because it needs the voice service. Start that first:
 *
 *     docker compose -f apps/web/e2e/voice/compose.yml up -d
 *
 * Without it the check says so and is skipped.
 *
 * It starts the web app and the server on the ports of the other
 * checks, with voice turned on. So it cannot run at the same time as
 * `npm run e2e` in the same folder.
 */
export default defineConfig({
  testDir: ".",
  outputDir: resolve(WEB_DIR, "test-results"),
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  // One story with five browsers and real sound. Give it room on a busy
  // machine.
  timeout: 300_000,
  expect: { timeout: 20_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: WEB_URL,
    launchOptions: { args: FAKE_MIC },
  },
  webServer: [
    {
      command: "node e2e/start-server.ts",
      cwd: WEB_DIR,
      url: `${API_URL}/api/session`,
      reuseExistingServer: false,
      env: {
        VOICE_API_URL,
        VOICE_URL,
        VOICE_KEY,
        VOICE_SECRET,
        // The voice service runs in a container. On Linux it reaches
        // the server of the check only if that listens on all addresses.
        ...(process.platform === "linux" ? { HOST: "0.0.0.0" } : {}),
      },
    },
    {
      command: `npm run dev -- --port ${WEB_PORT} --strictPort --bypass-lock`,
      cwd: WEB_DIR,
      url: WEB_URL,
      env: { API_TARGET: API_URL },
      reuseExistingServer: false,
    },
  ],
});
