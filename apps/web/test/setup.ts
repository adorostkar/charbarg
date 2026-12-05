import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Take the rendered page away after each test, so tests do not see each other.
afterEach(cleanup);

// jsdom has no modal dialogs yet. These stand-ins open and close the
// element the way a browser does, without the top layer.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
}
