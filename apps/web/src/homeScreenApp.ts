/*
 * The site opened from the home screen of a phone ("Add to Home
 * Screen"), where it runs as an app of its own with no browser bars.
 *
 * There the phone lays its status bar (the clock, the battery) over the
 * top edge of the page and fades what is under it. The styles keep the
 * page clear of that: see `.is-app` in `styles/base.css`. In a browser
 * nothing changes.
 */

/** Was the page opened from the home screen, as an app? */
export function isHomeScreenApp(win: Window = window): boolean {
  // An icon made before the site had a manifest says so only here.
  const { standalone } = win.navigator as Navigator & { standalone?: boolean };
  return (
    standalone === true ||
    win.matchMedia?.("(display-mode: standalone)").matches === true
  );
}

/** Mark the page, so the styles can make room for the status bar. */
export function markHomeScreenApp(win: Window = window): void {
  win.document.documentElement.classList.toggle("is-app", isHomeScreenApp(win));
}
