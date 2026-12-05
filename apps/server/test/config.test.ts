import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";

describe("settings", () => {
  it("has defaults that work on a developer machine", () => {
    const config = loadConfig({});
    expect(config.databaseUrl).toBe("sqlite:data/charbarg.db");
    expect(config.trustProxy).toBe(false);
    expect(config.mail.resendApiKey).toBeNull();
  });

  it("reads values from the environment", () => {
    const config = loadConfig({
      PORT: "8080",
      PUBLIC_URL: "https://cards.example.com/",
      TRUST_PROXY: "1",
      DATABASE_URL: "postgres://u:p@db:5432/charbarg",
      SMTP_URL: "",
    });
    expect(config.port).toBe(8080);
    expect(config.publicUrl).toBe("https://cards.example.com");
    expect(config.trustProxy).toBe(1);
    expect(config.databaseUrl).toBe("postgres://u:p@db:5432/charbarg");
    expect(config.mail.smtpUrl).toBeNull();
    expect(loadConfig({ TRUST_PROXY: "true" }).trustProxy).toBe(true);
    expect(loadConfig({ TRUST_PROXY: "10.0.0.0/8" }).trustProxy).toBe(
      "10.0.0.0/8",
    );
  });

  it("lifts the rate limits only for a server that is not a real site", () => {
    expect(loadConfig({}).rateLimits).toBe(true);
    expect(loadConfig({ RATE_LIMITS: "on" }).rateLimits).toBe(true);
    // The default address is http://localhost:3000.
    expect(loadConfig({ RATE_LIMITS: "off" }).rateLimits).toBe(false);
    expect(
      loadConfig({ RATE_LIMITS: "off", PUBLIC_URL: "http://127.0.0.1:38612" })
        .rateLimits,
    ).toBe(false);
    for (const PUBLIC_URL of [
      "https://cards.example.com",
      "https://localhost:3000",
    ]) {
      expect(() => loadConfig({ RATE_LIMITS: "off", PUBLIC_URL })).toThrow(
        /RATE_LIMITS=off is for a test server only.*https PUBLIC_URL/,
      );
      // With the limits on, the same address is fine.
      expect(loadConfig({ PUBLIC_URL }).rateLimits).toBe(true);
    }
    expect(() => loadConfig({ RATE_LIMITS: "no" })).toThrow(/RATE_LIMITS/);
  });

  it("knows an https site however the address is typed", () => {
    for (const PUBLIC_URL of [
      "https://cards.example.com",
      "HTTPS://cards.example.com",
      "Https://Cards.Example.com/",
    ]) {
      expect(loadConfig({ PUBLIC_URL }).https).toBe(true);
    }
    for (const PUBLIC_URL of [
      "http://localhost:3000",
      "HTTP://cards.example.com",
      // The word is in the address, but it is not the scheme.
      "http://https.example.com",
    ]) {
      expect(loadConfig({ PUBLIC_URL }).https).toBe(false);
    }
    expect(loadConfig({}).https).toBe(false);
  });

  it("refuses both test settings on an https site in capital letters, and in production", () => {
    const settings = [
      { RATE_LIMITS: "off" },
      { TEST_DEAL_SEED: "story-1" },
    ] as const;
    for (const setting of settings) {
      const name = Object.keys(setting)[0]!;
      for (const PUBLIC_URL of [
        "HTTPS://cards.example.com",
        "Https://cards.example.com",
      ]) {
        expect(() => loadConfig({ ...setting, PUBLIC_URL })).toThrow(
          new RegExp(`${name}.* is for a test server only.*https PUBLIC_URL`),
        );
      }
      // The image of the site sets NODE_ENV. There a test setting is
      // refused whatever the address is, also plain http.
      for (const NODE_ENV of ["production", "Production", " production "]) {
        for (const PUBLIC_URL of [undefined, "http://cards.example.com"]) {
          expect(() =>
            loadConfig({ ...setting, NODE_ENV, PUBLIC_URL }),
          ).toThrow(
            new RegExp(
              `${name}.* is for a test server only.*NODE_ENV=production`,
            ),
          );
        }
      }
      // Any other value, as of a test run or a developer, is fine.
      for (const NODE_ENV of [undefined, "", "test", "development"]) {
        expect(() => loadConfig({ ...setting, NODE_ENV })).not.toThrow();
      }
    }
    // Production with no test setting is the normal site.
    const site = loadConfig({
      NODE_ENV: "production",
      PUBLIC_URL: "https://cards.example.com",
    });
    expect([site.rateLimits, site.testDealSeed]).toEqual([true, null]);
  });

  it("reads the folder of the built web app, and has none by default", () => {
    expect(loadConfig({}).webDir).toBeNull();
    // An empty value means "not set", as for every setting.
    expect(loadConfig({ WEB_DIR: "" }).webDir).toBeNull();
    expect(loadConfig({ WEB_DIR: "/app/apps/web/dist" }).webDir).toBe(
      "/app/apps/web/dist",
    );
  });

  it("names the setting that is wrong", () => {
    expect(() => loadConfig({ PORT: "eighty" })).toThrow(/PORT/);
    expect(() => loadConfig({ PUBLIC_URL: "cards" })).toThrow(/PUBLIC_URL/);
  });
});
