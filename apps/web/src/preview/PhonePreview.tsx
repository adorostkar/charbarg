import type { ReactNode } from "react";
import { LayoutProvider } from "../layout/LayoutMode.tsx";
import "./phone-preview.css";

/** Addresses that start with this show the app in the phone preview. */
export const PHONE_PREVIEW_BASE = "/phone";

export function isPhonePreview(pathname: string): boolean {
  return (
    pathname === PHONE_PREVIEW_BASE ||
    pathname.startsWith(`${PHONE_PREVIEW_BASE}/`)
  );
}

/**
 * Shows the app in a 390 by 844 box in the middle of the window, with the
 * real phone layout. It is a tool for review in a browser that cannot be
 * made narrow. It is not part of the design.
 *
 * The app stays in the top document (there is no frame), so the element
 * picker of the browser can reach every part of it.
 *
 * How it works: the layout is forced to "phone", and the lengths that
 * follow the window (--vw, --vh, --dvh) are pointed at the box.
 */
export function PhonePreview(props: { children: ReactNode }) {
  return (
    <div className="phone-box">
      <LayoutProvider force="phone">
        <div className="phone-scroll" data-scroll-root>
          {props.children}
        </div>
      </LayoutProvider>
    </div>
  );
}
