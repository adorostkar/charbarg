import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { MicButton, VoiceButton } from "../../src/ui/Voice.tsx";

const euro = { code: "EUR", decimals: 2 };

test("a muted player shows as muted even while talking, and the tap unmutes", async () => {
  const onToggle = vi.fn();
  const { rerender } = render(
    <I18nProvider currency={euro} lang="en">
      <VoiceButton name="Mina" talking onToggle={onToggle} />
    </I18nProvider>,
  );
  const talking = screen.getByRole("button", { name: "Mute Mina" });
  expect(talking.classList.contains("is-talking")).toBe(true);
  expect(talking.getAttribute("aria-pressed")).toBe("false");

  rerender(
    <I18nProvider currency={euro} lang="en">
      <VoiceButton name="Mina" talking muted onToggle={onToggle} />
    </I18nProvider>,
  );
  const muted = screen.getByRole("button", { name: "Unmute Mina" });
  expect(muted.classList.contains("is-muted")).toBe(true);
  expect(muted.classList.contains("is-talking")).toBe(false);
  expect(muted.getAttribute("aria-pressed")).toBe("true");

  await userEvent.click(muted);
  expect(onToggle).toHaveBeenCalledTimes(1);
});

test("the mic button says its state in text and for screen readers", () => {
  render(
    <I18nProvider currency={euro} lang="en">
      <MicButton on={false} onToggle={() => {}} />
    </I18nProvider>,
  );
  const mic = screen.getByRole("button", { name: "Microphone: Mic off" });
  expect(mic.textContent).toBe("Mic off");
  expect(mic.getAttribute("aria-pressed")).toBe("false");
});
