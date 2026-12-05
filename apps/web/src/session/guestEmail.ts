/*
 * The address a guest invite was sent to. The server tells it when the
 * guest link is opened, and never again: a guest has no login email. The
 * browser keeps it, so that the table can say where the result is kept.
 */

const key = (userId: string) => `charbarg.guest-email.${userId}`;

/** Keep the address of a guest in this browser. */
export function saveGuestEmail(userId: string, email: string): void {
  try {
    localStorage.setItem(key(userId), email);
  } catch {
    // No storage: the page says it without the address.
  }
}

/** The address of a guest, if this browser kept it. */
export function guestEmailOf(userId: string): string | null {
  try {
    return localStorage.getItem(key(userId));
  } catch {
    return null;
  }
}
