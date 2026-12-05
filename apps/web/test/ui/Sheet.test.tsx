import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { Sheet } from "../../src/ui/Sheet.tsx";

const euro = { code: "EUR", decimals: 2 };

function sheet(open: boolean, onClose = () => {}) {
  return (
    <I18nProvider currency={euro} lang="en">
      <Sheet open={open} onClose={onClose} title="New table">
        <p>The form</p>
      </Sheet>
    </I18nProvider>
  );
}

test("a closed sheet shows nothing, an open one shows its title and content", () => {
  const { rerender } = render(sheet(false));
  expect(screen.queryByText("The form")).toBeNull();

  rerender(sheet(true));
  const dialog = screen.getByRole("dialog", { name: "New table" });
  expect((dialog as HTMLDialogElement).open).toBe(true);
  expect(screen.getByText("The form")).toBeTruthy();

  rerender(sheet(false));
  expect(screen.queryByText("The form")).toBeNull();
});

test("the Close button and a click on the dark area ask to close", async () => {
  const onClose = vi.fn();
  render(sheet(true, onClose));
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("dialog"));
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("a click inside the sheet does not close it", async () => {
  const onClose = vi.fn();
  render(sheet(true, onClose));
  await userEvent.click(screen.getByText("The form"));
  expect(onClose).not.toHaveBeenCalled();
});

test("when the browser closes the dialog (Escape), the owner is told once", () => {
  const onClose = vi.fn();
  const { rerender } = render(sheet(true, onClose));
  (screen.getByRole("dialog") as HTMLDialogElement).close();
  expect(onClose).toHaveBeenCalledTimes(1);

  // The owner then closes the sheet. That must not report a second time.
  rerender(sheet(false, onClose));
  expect(onClose).toHaveBeenCalledTimes(1);
});
