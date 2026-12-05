import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Button } from "../../src/ui/Button.tsx";

test("a busy button is marked as disabled and does nothing, also in a form", async () => {
  const onClick = vi.fn();
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const { rerender } = render(
    <form onSubmit={onSubmit}>
      <Button type="submit" busy onClick={onClick}>
        Send
      </Button>
    </form>,
  );
  const button = screen.getByRole("button", { name: "Send" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  await userEvent.click(button);
  button.focus();
  await userEvent.keyboard("{Enter}");
  expect(onClick).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
  // It keeps the focus, so a keyboard user does not lose their place.
  expect(document.activeElement).toBe(button);

  rerender(
    <form onSubmit={onSubmit}>
      <Button type="submit" onClick={onClick}>
        Send
      </Button>
    </form>,
  );
  expect(button.hasAttribute("aria-disabled")).toBe(false);
  await userEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(onSubmit).toHaveBeenCalledTimes(1);
});
