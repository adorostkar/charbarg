import type { Lang } from "../i18n/format.ts";
import type { VoiceProblem } from "./session.ts";

/** What voice says to the person: a problem, or what it waits for. */
export type VoiceNote = VoiceProblem | "connecting" | "needsTap";

const en: Record<VoiceNote, string> = {
  off: "Voice is not available right now.",
  down: "Voice is not available right now.",
  connecting: "Voice is connecting.",
  needsTap: "Tap anywhere to hear the table.",
  elsewhere: "Voice for this table is now open in another tab or device.",
  notReady: "You cannot talk yet. Try again in a moment.",
  micRefused:
    "The browser did not allow the microphone. Allow it in the browser settings, then tap Mic again.",
  noMic: "No microphone was found.",
  micFailed: "The microphone did not start. Try again.",
};

const fa: Record<VoiceNote, string> = {
  off: "صدا الان در دسترس نیست.",
  down: "صدا الان در دسترس نیست.",
  connecting: "صدا در حال وصل شدن است.",
  needsTap: "برای شنیدن صدای میز، یک جای صفحه را لمس کنید.",
  elsewhere: "صدای این میز الان در یک برگه یا دستگاه دیگر باز است.",
  notReady: "هنوز نمی‌توانید حرف بزنید. کمی بعد دوباره امتحان کنید.",
  micRefused:
    "مرورگر اجازهٔ میکروفون را نداد. در تنظیمات مرورگر اجازه بدهید و دوباره میکروفون را روشن کنید.",
  noMic: "میکروفونی پیدا نشد.",
  micFailed: "میکروفون روشن نشد. دوباره امتحان کنید.",
};

const TEXT: Record<Lang, Record<VoiceNote, string>> = { en, fa };

/** The text of a note about voice, in the language of the person. */
export function voiceText(lang: Lang, note: VoiceNote): string {
  return TEXT[lang][note];
}
