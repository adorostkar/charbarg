import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import {
  createMailer,
  DevMailer,
  FallbackMailer,
  type Mail,
  ResendMailer,
  SmtpMailer,
} from "../src/mail/mailer.ts";
import { type MailContent, renderMail } from "../src/mail/templates.ts";
import { startFakeSmtp } from "./helpers/smtp.ts";

const mail: Mail = {
  to: "sara@example.com",
  subject: "Hello",
  text: "Open https://cards.example.com/join/abc",
  html: "<p>Open</p>",
};

describe("development mailer", () => {
  it("sends nothing and keeps the mail in memory and in a file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "charbarg-server-mail-"));
    try {
      const mailer = new DevMailer(dir);
      await mailer.send(mail);
      expect(mailer.outbox).toEqual([mail]);
      expect(mailer.last("sara@example.com")).toBe(mail);
      const [file] = await readdir(dir);
      const saved = await readFile(join(dir, file!), "utf8");
      expect(saved).toContain("To: sara@example.com");
      expect(saved).toContain("https://cards.example.com/join/abc");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Resend mailer", () => {
  it("posts the mail to the Resend API with the key", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{"id":"1"}', { status: 200 });
    }) as typeof fetch;
    await new ResendMailer(
      "re_key",
      "Charbarg <c@example.com>",
      fakeFetch,
    ).send(mail);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect(new Headers(calls[0]!.init.headers).get("authorization")).toBe(
      "Bearer re_key",
    );
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      from: "Charbarg <c@example.com>",
      to: ["sara@example.com"],
      subject: "Hello",
      text: mail.text,
      html: mail.html,
    });
  });

  it("fails when Resend refuses", async () => {
    const refuse = (async () =>
      new Response('{"message":"bad key"}', { status: 401 })) as typeof fetch;
    await expect(
      new ResendMailer("re_key", "c@example.com", refuse).send(mail),
    ).rejects.toThrow(/401/);
  });
});

describe("SMTP mailer", () => {
  it("delivers the mail to an SMTP server", async () => {
    const smtp = await startFakeSmtp();
    try {
      await new SmtpMailer(
        `smtp://127.0.0.1:${smtp.port}`,
        "Charbarg <c@example.com>",
      ).send(mail);
      expect(smtp.messages).toHaveLength(1);
      expect(smtp.messages[0]).toContain("To: sara@example.com");
      expect(smtp.messages[0]).toContain("Subject: Hello");
      expect(smtp.messages[0]).toContain("https://cards.example.com/join/abc");
    } finally {
      await smtp.close();
    }
  });
});

describe("fallback", () => {
  const broken = {
    send: async () => {
      throw new Error("down");
    },
  };

  it("uses SMTP when Resend fails", async () => {
    const second = new DevMailer();
    const warnings: string[] = [];
    await new FallbackMailer([broken, second], (w) => warnings.push(w)).send(
      mail,
    );
    expect(second.outbox).toEqual([mail]);
    expect(warnings).toHaveLength(1);
  });

  it("does not send twice when the first mailer works", async () => {
    const first = new DevMailer();
    const second = new DevMailer();
    await new FallbackMailer([first, second]).send(mail);
    expect(first.outbox).toHaveLength(1);
    expect(second.outbox).toHaveLength(0);
  });

  it("fails when every mailer fails", async () => {
    await expect(
      new FallbackMailer([broken, broken]).send(mail),
    ).rejects.toThrow();
  });
});

describe("choice of mailer", () => {
  const choose = (env: Record<string, string | undefined>) => {
    const warnings: string[] = [];
    const mailer = createMailer(loadConfig(env), {
      info: () => {},
      warn: (message) => warnings.push(message),
    });
    return { mailer, warnings };
  };

  it("uses Resend and SMTP when they are set, with no warning", () => {
    const { mailer, warnings } = choose({
      PUBLIC_URL: "https://cards.example.com",
      RESEND_API_KEY: "re_key",
      SMTP_URL: "smtp://127.0.0.1:2525",
    });
    expect(mailer).toBeInstanceOf(FallbackMailer);
    expect(warnings).toEqual([]);
  });

  it("refuses to start an https site that can send no mail", () => {
    // However the address is typed.
    for (const PUBLIC_URL of [
      "https://cards.example.com",
      "HTTPS://cards.example.com",
    ]) {
      expect(() => choose({ PUBLIC_URL })).toThrow(
        /RESEND_API_KEY.*SMTP_URL.*MAIL_DEV=true/,
      );
    }
  });

  it("warns loudly when no mail is sent on purpose or in development", () => {
    for (const env of [
      { PUBLIC_URL: "https://cards.example.com", MAIL_DEV: "true" },
      { PUBLIC_URL: "http://localhost:3000" },
    ]) {
      const { mailer, warnings } = choose(env);
      expect(mailer).toBeInstanceOf(DevMailer);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("MAIL IS NOT SENT");
    }
  });
});

describe("mail texts", () => {
  const link = "https://cards.example.com/join/abc";
  const contents: MailContent[] = [
    { kind: "siteInvite", inviter: "Ali", link, days: 7 },
    { kind: "passwordReset", name: "Sara", link, minutes: 60 },
    {
      kind: "tableInvite",
      name: "Sara",
      inviter: "Ali",
      table: "Friday",
      game: "hokm",
      link,
    },
    {
      kind: "guestInvite",
      inviter: "Ali",
      table: "Friday",
      game: "hokm",
      link,
      hours: 24,
    },
    {
      kind: "inviteAsk",
      name: "Ali",
      guest: "Mina",
      guestEmail: "mina@example.com",
      table: "Friday",
      game: "hokm",
      played: true,
      canInviteToSite: true,
      link,
    },
  ];

  it("has every mail in English and in Persian, with the link", () => {
    for (const content of contents) {
      const en = renderMail("en", "sara@example.com", content);
      const fa = renderMail("fa", "sara@example.com", content);
      for (const rendered of [en, fa]) {
        expect(rendered.to).toBe("sara@example.com");
        expect(rendered.text).toContain(link);
        expect(rendered.html).toContain(`href="${link}"`);
      }
      expect(en.subject).toMatch(/^[\x20-\x7e]+$/);
      expect(en.html).toContain('dir="ltr"');
      expect(fa.subject).toMatch(/[\u0600-\u06ff]/);
      expect(fa.text).toMatch(/[\u0600-\u06ff]/);
      expect(fa.html).toContain('dir="rtl"');
      expect(fa.subject).not.toBe(en.subject);
    }
  });

  it("writes numbers with Persian digits in Persian", () => {
    const fa = renderMail("fa", "s@example.com", contents[0]!);
    expect(fa.text).toContain("۷ روز");
    expect(fa.text).not.toMatch(/7 /);
  });

  it("keeps a name from breaking the page or the subject line", () => {
    const rendered = renderMail("en", "s@example.com", {
      kind: "siteInvite",
      inviter: 'Ali <script>alert("x")</script>\nBcc: x@example.com',
      link,
      days: 7,
    });
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.subject).not.toMatch(/[\r\n]/);
  });

  it("keeps a name and a table name from adding lines of their own to a mail", () => {
    // Names like these cannot be chosen any more. One from before that
    // rule could still be in the database.
    const evil =
      "Ad\u202Emin\n\nLog in: \u2066evil.example/x\r\n\u2028\tnow\u0000";
    const one = "Admin Log in: evil.example/x now";
    for (const locale of ["en", "fa"] as const) {
      for (const content of contents) {
        const plain = renderMail(locale, "s@example.com", content);
        const changed = renderMail(locale, "s@example.com", {
          ...content,
          ...("inviter" in content ? { inviter: evil } : {}),
          ...("name" in content ? { name: evil } : {}),
          ...("table" in content ? { table: evil } : {}),
        } as MailContent);
        // As many lines and paragraphs as the mail with plain names.
        expect(changed.text.split("\n")).toHaveLength(
          plain.text.split("\n").length,
        );
        expect(changed.html.split("<p ")).toHaveLength(
          plain.html.split("<p ").length,
        );
        for (const part of [changed.subject, changed.text, changed.html]) {
          // No control character but the line breaks of the layout.
          expect(part).not.toMatch(/[^\P{Cc}\n]|[\u2028\u2029]/u);
          // No mark that turns the text around.
          expect(part).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
        }
        // The name is there, as one line.
        expect(changed.text).toContain(one);
        expect(changed.html).toContain(one);
      }
    }
  });
});
