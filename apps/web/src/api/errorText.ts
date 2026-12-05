import type { MessageKey } from "../i18n/messages.ts";
import { failureCode, type FailureCode } from "./client.ts";

/** The text for a failure code. Every code has one, in both languages. */
export function errorKey(code: FailureCode): MessageKey {
  return `err_${code}`;
}

/** The text for anything a call may throw. */
export function errorKeyOf(error: unknown): MessageKey {
  return errorKey(failureCode(error));
}
