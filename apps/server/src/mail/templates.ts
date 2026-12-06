import { DIRECTION_MARKS, type GameId, type Locale } from "@charbarg/protocol";
import type { Mail } from "./mailer.ts";

/** Every mail the site sends, with the facts it needs. */
export type MailContent =
  | { kind: "siteInvite"; inviter: string; link: string; days: number }
  | { kind: "passwordReset"; name: string; link: string; minutes: number }
  | {
      kind: "tableInvite";
      name: string;
      inviter: string;
      table: string;
      game: GameId;
      link: string;
    }
  | {
      kind: "guestInvite";
      inviter: string;
      table: string;
      game: GameId;
      link: string;
      hours: number;
    }
  | {
      /** To the host of a table: a guest asks for an invite. */
      kind: "inviteAsk";
      /** The host. */
      name: string;
      guest: string;
      guestEmail: string;
      table: string;
      game: GameId;
      /** Did the guest play at the table, or only watch? */
      played: boolean;
      /**
       * Has the host an invite to the site left? If not, the mail says
       * that they can invite the guest to a table only.
       */
      canInviteToSite: boolean;
      /** Opens the invite form with the address of the guest. */
      link: string;
    };

/** A mail before it is laid out as text and as HTML. */
interface Parts {
  subject: string;
  /** Paragraphs above the link. */
  before: string[];
  /** The words on the link button. */
  action: string;
  /** Paragraphs below the link. */
  after: string[];
}

const GAME_NAMES: Record<Locale, Record<GameId, string>> = {
  en: {
    hokm: "Hokm",
    shelem: "Shelem",
    spades: "Spades",
    "twenty-one": "21",
    poker: "Poker",
    charbarg: "Charbarg",
  },
  fa: {
    hokm: "حکم",
    shelem: "شلم",
    spades: "اسپیدز",
    "twenty-one": "۲۱",
    poker: "پوکر",
    charbarg: "چهاربرگ",
  },
};

/** 15 becomes ۱۵. */
function persianNumber(n: number): string {
  return String(n).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!);
}

function english(mail: MailContent): Parts {
  switch (mail.kind) {
    case "siteInvite":
      return {
        subject: `${mail.inviter} invites you to Charbarg`,
        before: [
          "Hello,",
          `${mail.inviter} invites you to Charbarg, a private site where friends play card games.`,
          "Open this link to make your account:",
        ],
        action: "Make your account",
        after: [
          `The link works once, for ${mail.days} days. If you did not expect this email, you can ignore it.`,
        ],
      };
    case "passwordReset":
      return {
        subject: "Reset your Charbarg password",
        before: [
          `Hello ${mail.name},`,
          "Someone asked for a new password for your Charbarg account. Open this link to choose one:",
        ],
        action: "Choose a new password",
        after: [
          `The link works once, for ${mail.minutes} minutes. If it was not you, ignore this email. Your password stays the same.`,
        ],
      };
    case "tableInvite": {
      const game = GAME_NAMES.en[mail.game];
      return {
        subject: `${mail.inviter} invites you to a ${game} table`,
        before: [
          `Hello ${mail.name},`,
          `${mail.inviter} invites you to the ${game} table "${mail.table}" on Charbarg.`,
          "Open this link to go to the table:",
        ],
        action: "Open the table",
        after: [],
      };
    }
    case "guestInvite": {
      const game = GAME_NAMES.en[mail.game];
      return {
        subject: `${mail.inviter} invites you to a ${game} table`,
        before: [
          "Hello,",
          `${mail.inviter} invites you to play ${game} at the table "${mail.table}" on Charbarg, a private site where friends play card games.`,
          "You need no account. Open this link to come in as a guest:",
        ],
        action: "Come in as a guest",
        after: [
          `The link works once, for ${mail.hours} hours. As a guest you can play at this table only.`,
        ],
      };
    }
    case "inviteAsk": {
      const game = GAME_NAMES.en[mail.game];
      const who = `${mail.guest} (${mail.guestEmail})`;
      return {
        subject: `${mail.guest} asks for an invite`,
        before: [
          `Hello ${mail.name},`,
          mail.played
            ? `${who} played as a guest at your ${game} table "${mail.table}" and asks for an invite.`
            : `${who} was a guest at your ${game} table "${mail.table}" and asks for an invite.`,
          mail.canInviteToSite
            ? "Open this link to invite them, to the site or to a table:"
            : "You have no invites to the site left, so you can invite them to a table only. Open this link to do that:",
        ],
        action: "Send an invite",
        after: [
          ...(mail.canInviteToSite
            ? []
            : ["The admin of the site can give you more invites."]),
          "If you do not want to invite them, you can ignore this email. Nobody else was told.",
        ],
      };
    }
  }
}

function persian(mail: MailContent): Parts {
  switch (mail.kind) {
    case "siteInvite":
      return {
        subject: `${mail.inviter} شما را به چهاربرگ دعوت کرده است`,
        before: [
          "سلام،",
          `${mail.inviter} شما را به چهاربرگ دعوت کرده است؛ سایتی خصوصی برای بازی ورق با دوستان.`,
          "برای ساختن حساب، این پیوند را باز کنید:",
        ],
        action: "ساختن حساب",
        after: [
          `این پیوند فقط یک بار و تا ${persianNumber(mail.days)} روز کار می‌کند. اگر منتظر این ایمیل نبودید، آن را نادیده بگیرید.`,
        ],
      };
    case "passwordReset":
      return {
        subject: "رمز عبور تازه برای چهاربرگ",
        before: [
          `سلام ${mail.name}،`,
          "برای حساب شما در چهاربرگ رمز عبور تازه خواسته شده است. برای انتخاب رمز تازه، این پیوند را باز کنید:",
        ],
        action: "انتخاب رمز تازه",
        after: [
          `این پیوند فقط یک بار و تا ${persianNumber(mail.minutes)} دقیقه کار می‌کند. اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید؛ رمز شما همان می‌ماند.`,
        ],
      };
    case "tableInvite": {
      const game = GAME_NAMES.fa[mail.game];
      return {
        subject: `${mail.inviter} شما را به میز ${game} دعوت کرده است`,
        before: [
          `سلام ${mail.name}،`,
          `${mail.inviter} شما را به میز ${game} «${mail.table}» در چهاربرگ دعوت کرده است.`,
          "برای رفتن سر میز، این پیوند را باز کنید:",
        ],
        action: "رفتن سر میز",
        after: [],
      };
    }
    case "guestInvite": {
      const game = GAME_NAMES.fa[mail.game];
      return {
        subject: `${mail.inviter} شما را به میز ${game} دعوت کرده است`,
        before: [
          "سلام،",
          `${mail.inviter} شما را به بازی ${game} سر میز «${mail.table}» در چهاربرگ دعوت کرده است؛ سایتی خصوصی برای بازی ورق با دوستان.`,
          "به حساب کاربری نیاز ندارید. برای ورود به‌عنوان مهمان، این پیوند را باز کنید:",
        ],
        action: "ورود به‌عنوان مهمان",
        after: [
          `این پیوند فقط یک بار و تا ${persianNumber(mail.hours)} ساعت کار می‌کند. به‌عنوان مهمان فقط سر همین میز می‌توانید بازی کنید.`,
        ],
      };
    }
    case "inviteAsk": {
      const game = GAME_NAMES.fa[mail.game];
      const who = `${mail.guest} (${mail.guestEmail})`;
      return {
        subject: `${mail.guest} از شما دعوت‌نامه می‌خواهد`,
        before: [
          `سلام ${mail.name}،`,
          mail.played
            ? `${who} به‌عنوان مهمان سر میز ${game} شما، «${mail.table}»، بازی کرد و از شما دعوت‌نامه می‌خواهد.`
            : `${who} مهمان میز ${game} شما، «${mail.table}»، بود و از شما دعوت‌نامه می‌خواهد.`,
          mail.canInviteToSite
            ? "برای دعوت کردن به سایت یا به یک میز، این پیوند را باز کنید:"
            : "دعوت‌نامه‌ای برای سایت ندارید، پس فقط می‌توانید او را به یک میز دعوت کنید. برای این کار، این پیوند را باز کنید:",
        ],
        action: "فرستادن دعوت‌نامه",
        after: [
          ...(mail.canInviteToSite
            ? []
            : ["مدیر سایت می‌تواند به شما دعوت‌نامهٔ بیشتری بدهد."]),
          "اگر نمی‌خواهید دعوت کنید، این ایمیل را نادیده بگیرید. به کس دیگری چیزی گفته نشده است.",
        ],
      };
    }
  }
}

/**
 * A text that a person chose, made safe for a mail: one line, with no
 * control character and no mark that turns the text around. New names cannot hold these: the protocol refuses
 * them. A name from before that rule may, so it is cleaned here too.
 */
function oneLine(text: string): string {
  return text
    .replace(DIRECTION_MARKS, "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** The same mail, with every text that a person chose made one line. */
function cleaned(mail: MailContent): MailContent {
  switch (mail.kind) {
    case "siteInvite":
      return { ...mail, inviter: oneLine(mail.inviter) };
    case "passwordReset":
      return { ...mail, name: oneLine(mail.name) };
    case "tableInvite":
      return {
        ...mail,
        name: oneLine(mail.name),
        inviter: oneLine(mail.inviter),
        table: oneLine(mail.table),
      };
    case "guestInvite":
      return {
        ...mail,
        inviter: oneLine(mail.inviter),
        table: oneLine(mail.table),
      };
    case "inviteAsk":
      return {
        ...mail,
        name: oneLine(mail.name),
        guest: oneLine(mail.guest),
        guestEmail: oneLine(mail.guestEmail),
        table: oneLine(mail.table),
      };
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Lay a mail out in one language, as plain text and as HTML. */
export function renderMail(
  locale: Locale,
  to: string,
  content: MailContent,
): Mail {
  const safe = cleaned(content);
  const parts = locale === "fa" ? persian(safe) : english(safe);
  const text = [...parts.before, content.link, ...parts.after].join("\n\n");

  const paragraph = (line: string) =>
    `<p style="margin:0 0 14px">${escapeHtml(line)}</p>`;
  const link = escapeHtml(content.link);
  const html = [
    `<div lang="${locale}" dir="${locale === "fa" ? "rtl" : "ltr"}" style="font-family:Vazirmatn,Tahoma,Arial,sans-serif;font-size:15px;line-height:1.7;color:#172b5c;background:#f6efdf;padding:24px">`,
    ...parts.before.map(paragraph),
    `<p style="margin:0 0 14px"><a href="${link}" style="display:inline-block;background:#e0a11f;color:#101f45;font-weight:700;text-decoration:none;padding:10px 18px">${escapeHtml(parts.action)}</a></p>`,
    `<p style="margin:0 0 14px;direction:ltr;word-break:break-all"><a href="${link}" style="color:#0e6769">${link}</a></p>`,
    ...parts.after.map(paragraph),
    "</div>",
  ].join("\n");

  // A subject is one line.
  const subject = parts.subject.replace(/\s+/g, " ").trim();
  return { to, subject, text, html };
}
