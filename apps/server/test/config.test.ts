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
