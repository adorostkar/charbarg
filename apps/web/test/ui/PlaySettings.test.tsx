import type { PreferenceChanges, Preferences } from "@charbarg/protocol";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { LayoutProvider } from "../../src/layout/LayoutMode.tsx";
import { PlaySettings } from "../../src/ui/PlaySettings.tsx";

const euro = { code: "EUR", decimals: 2 };
const START: Preferences = {
  sounds: true,
  autoPlay: false,
  handLayout: "rows",
};

function settings(
  preferences: Preferences,
  onChange: (changes: PreferenceChanges) => Promise<void> = async () => {},
  more: { lang?: Lang } = {},
) {
  return (
    <I18nProvider currency={euro} lang={more.lang ?? "en"}>
      <PlaySettings preferences={preferences} onChange={onChange} />
    </I18nProvider>
  );
}

/** The button "On" or "Off" of one switch. */
const choice = (name: string, value: string) =>
  within(screen.getByRole("group", { name })).getByRole("button", {
    name: value,
  });
const isOn = (name: string) =>
  choice(name, "On").getAttribute("aria-pressed") === "true";

test("the switch shows what the account has", () => {
  const page = render(settings(START));
  expect(isOn("Auto-play")).toBe(false);
  expect(choice("Auto-play", "Off").getAttribute("aria-pressed")).toBe("true");
  page.rerender(settings({ ...START, autoPlay: true }));
  expect(isOn("Auto-play")).toBe(true);
});

test("the game has no sounds yet, so there is no switch for them, in any state of the account", () => {
  const page = render(settings(START));
  expect(screen.queryByRole("group", { name: "Game sounds" })).toBeNull();
  page.rerender(settings({ ...START, sounds: false }));
  expect(screen.queryByRole("group", { name: "Game sounds" })).toBeNull();
  expect(screen.queryByText(/sound/i)).toBeNull();
  // Only auto-play is a switch.
  expect(screen.getAllByRole("button", { name: "On" })).toHaveLength(1);
});

test("a tap sends only the switch that changed, and a tap on what is chosen sends nothing", async () => {
  const onChange = vi.fn(async () => {});
  render(settings(START, onChange));
  await userEvent.click(choice("Auto-play", "Off"));
  expect(onChange).not.toHaveBeenCalled();

  await userEvent.click(choice("Auto-play", "On"));
  expect(onChange).toHaveBeenLastCalledWith({ autoPlay: true });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toBe("");
});

test("a save that fails is said in one line, and the next change takes the line away", async () => {
  const onChange = vi
    .fn<(changes: PreferenceChanges) => Promise<void>>()
    .mockRejectedValueOnce(new Error("no connection"))
    .mockResolvedValue(undefined);
  render(settings(START, onChange));
  await userEvent.click(choice("Auto-play", "On"));
  expect(await screen.findByText(/This was not saved/)).toBeTruthy();
  // The page that holds the account put the old value back.
  expect(isOn("Auto-play")).toBe(false);

  await userEvent.click(choice("Auto-play", "On"));
  expect(screen.getByRole("status").textContent).toBe("");
});

test("auto-play says what it does", () => {
  render(settings(START));
  expect(screen.getByText(/the game plays it for you/)).toBeTruthy();
});

test("in Persian the switch has a Persian name", () => {
  render(settings(START, undefined, { lang: "fa" }));
  const auto = within(screen.getByRole("group", { name: "بازی خودکار" }));
  expect(
    auto.getByRole("button", { name: "خاموش" }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(screen.queryByRole("group", { name: "صدای بازی" })).toBeNull();
});

/** The tile of one layout of my hand. */
const layout = (name: string) =>
  within(screen.getByRole("group", { name: "My cards" })).getByRole("button", {
    name,
  });

test("the layout of my hand: three tiles with a drawing each, and a tap sends the new one alone", async () => {
  const onChange = vi.fn(async () => {});
  render(settings(START, onChange));
  // A person who never chose has two rows.
  expect(START.handLayout).toBe("rows");
  expect(layout("Two rows").getAttribute("aria-pressed")).toBe("true");
  for (const name of ["Big cards", "Fan", "Two rows"]) {
    expect(layout(name).querySelector("svg.layout-drawing")).toBeTruthy();
  }
  // A tap on the chosen one sends nothing.
  await userEvent.click(layout("Two rows"));
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(layout("Fan"));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ handLayout: "fan" });
});

test("the tiles show what the account has, and say on a wide screen that two rows are for the phone", () => {
  const fan = { ...START, handLayout: "fan" as const };
  const page = render(settings(fan));
  expect(layout("Fan").getAttribute("aria-pressed")).toBe("true");
  expect(layout("Two rows").getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByText(/is for the phone/)).toBeNull();
  page.unmount();
  render(<LayoutProvider force="desktop">{settings(fan)}</LayoutProvider>);
  expect(screen.getByText(/is for the phone/)).toBeTruthy();
});
