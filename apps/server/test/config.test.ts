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

  it("names the setting that is wrong", () => {
    expect(() => loadConfig({ PORT: "eighty" })).toThrow(/PORT/);
    expect(() => loadConfig({ PUBLIC_URL: "cards" })).toThrow(/PUBLIC_URL/);
  });
});
