/**
 * Scrolls the page to its top. The page is the window, or the box of the
 * phone preview (marked with `data-scroll-root`) when `from` is inside it.
 */
export function scrollPageToTop(from: Element | null): void {
  const box = from?.closest("[data-scroll-root]");
  (box ?? window).scrollTo({ top: 0 });
}
