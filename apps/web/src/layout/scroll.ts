/**
 * Scrolls the page to its top. The page is the window, or the box of the
 * phone preview, which is marked with `data-scroll-root`.
 */
export function scrollPageToTop(): void {
  const page =
    document.querySelector("[data-scroll-root]") ??
    document.scrollingElement ??
    document.documentElement;
  page.scrollTop = 0;
}
