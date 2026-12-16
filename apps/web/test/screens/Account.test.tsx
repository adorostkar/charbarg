import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { ApiRefusal } from "../../src/api/client.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { sampleMe } from "../../src/sample/people.ts";
import { AccountScreen } from "../../src/screens/account/AccountScreen.tsx";

const euro = { code: "EUR", decimals: 2 };
type Props = Parameters<typeof AccountScreen>[0];
const nothing = async () => {};

function show(over: Partial<Props> = {}) {
  const props: Props = {
    me: sampleMe("en"),
    onRename: nothing,
    onChangePassword: nothing,
    others: 0,
    onEndOthers: nothing,
    onSetPreferences: nothing,
    onSignOut: () => {},
    ...over,
  };
  return render(
    <I18nProvider currency={euro} lang="en">
      <AccountScreen {...props} />
    </I18nProvider>,
  );
}
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
/** The lines that say what became of a change, without the empty ones. */
const results = () =>
  screen
    .getAllByRole("status")
    .map((line) => line.textContent)
    .filter(Boolean);

describe("my account: the name", () => {
  test("a new name is sent trimmed, and a line says it is changed", async () => {
    const onRename = vi.fn(nothing);
    show({ onRename });
    expect(box("Your name").value).toBe("Ali");
    // The same name is not sent.
    await press("Change name");
    expect(onRename).not.toHaveBeenCalled();

    await userEvent.clear(box("Your name"));
    await press("Change name");
    expect(results()).toEqual(["Please enter a name."]);

    await userEvent.type(box("Your name"), "  Alireza ");
    await press("Change name");
    expect(onRename).toHaveBeenCalledExactlyOnceWith("Alireza");
    expect(results()).toEqual(["Your name is changed."]);
    expect(box("Your name").value).toBe("Alireza");
  });

  test("a name another person has is said at the name box, not beside the button", async () => {
    show({
      onRename: async () => {
        throw new ApiRefusal("name_taken");
      },
    });
    await userEvent.clear(box("Your name"));
    await userEvent.type(box("Your name"), "Shirin");
    await press("Change name");
    expect(screen.getByRole("alert").textContent).toBe("This name is taken.");
    expect(box("Your name").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(box("Your name"));
    expect(results()).toEqual([]);
  });
});

describe("my account: the password", () => {
  test("needs the current password and a new one of 8 characters", async () => {
    const onChangePassword = vi.fn(nothing);
    show({ onChangePassword });
    await press("Change password");
    expect(results()).toEqual(["Enter your current password."]);
    await userEvent.type(box("Current password"), "old password");
    await userEvent.type(box("New password"), "1234567");
    await press("Change password");
    expect(results()).toEqual(["The password needs at least 8 characters."]);
    expect(onChangePassword).not.toHaveBeenCalled();

    await userEvent.type(box("New password"), "8");
    await press("Change password");
    expect(onChangePassword).toHaveBeenCalledExactlyOnceWith(
      "old password",
      "12345678",
    );
    expect(results()).toEqual([
      "Your password is changed. Your other devices are signed out.",
    ]);
    // Both boxes are empty again: nothing of a password stays on the page.
    expect(box("Current password").value).toBe("");
    expect(box("New password").value).toBe("");
  });

  test("a current password that is not right is said at its box, and what was typed stays", async () => {
    show({
      onChangePassword: async () => {
        throw new ApiRefusal("wrong_password");
      },
    });
    await userEvent.type(box("Current password"), "not it");
    await userEvent.type(box("New password"), "12345678");
    await press("Change password");
    expect(screen.getByRole("alert").textContent).toBe(
      "The current password is not right.",
    );
    expect(document.activeElement).toBe(box("Current password"));
    expect(box("New password").value).toBe("12345678");
    expect(results()).toEqual([]);
  });

  test("another refusal stands beside the button", async () => {
    show({
      onChangePassword: async () => {
        throw new ApiRefusal("rate_limited");
      },
    });
    await userEvent.type(box("Current password"), "old password");
    await userEvent.type(box("New password"), "12345678");
    await press("Change password");
    expect(results()).toEqual(["Too many tries. Wait a little and try again."]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("my account: the switches for play", () => {
  test("the box has both switches, says what each does, and a tap saves it", async () => {
    const onSetPreferences = vi.fn(nothing);
    show({ onSetPreferences });
    expect(screen.getByRole("heading", { name: "At the table" })).toBeTruthy();
    const auto = within(screen.getByRole("group", { name: "Auto-play" }));
    const sounds = within(screen.getByRole("group", { name: "Game sounds" }));
    // Sounds are on and auto-play is off until the person changes them.
    expect(
      sounds.getByRole("button", { name: "On" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      auto.getByRole("button", { name: "Off" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByText(/does not change the voice/)).toBeTruthy();
    expect(screen.getByText(/the game plays it for you/)).toBeTruthy();

    await userEvent.click(auto.getByRole("button", { name: "On" }));
    expect(onSetPreferences).toHaveBeenCalledExactlyOnceWith({
      autoPlay: true,
    });
  });
});

describe("my account: the rest", () => {
  test("the language changes at once, in the language of each button", async () => {
    show();
    expect(
      screen
        .getByRole("button", { name: "English" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await press("فارسی");
    expect(screen.getByRole("heading", { name: "حساب من" })).toBeTruthy();
    expect(document.documentElement.dir).toBe("rtl");
    await press("English");
    expect(screen.getByRole("heading", { name: "My account" })).toBeTruthy();
  });

  test("other devices: a plain line when there are none, else the count and one button", async () => {
    const { unmount } = show({ others: 0 });
    expect(screen.getByText("You are signed in only here.")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Sign out everywhere else" }),
    ).toBeNull();
    unmount();

    show({ others: 1 });
    expect(
      screen.getByText("You are signed in on 1 other device."),
    ).toBeTruthy();
    cleanup();

    const onEndOthers = vi.fn(nothing);
    show({ others: 3, onEndOthers });
    expect(
      screen.getByText("You are signed in on 3 other devices."),
    ).toBeTruthy();
    await press("Sign out everywhere else");
    expect(onEndOthers).toHaveBeenCalledTimes(1);
  });

  test("the count is not known: no box about other devices", () => {
    show({ others: null });
    expect(screen.queryByRole("heading", { name: "Other devices" })).toBeNull();
  });

  test("the address is shown and cannot be changed, and the way out is at the end", async () => {
    const onSignOut = vi.fn();
    show({ onSignOut });
    expect(screen.getByText("ali@example.com")).toBeTruthy();
    expect(
      screen.getByText("The email address cannot be changed here."),
    ).toBeTruthy();
    // No box takes an address.
    expect(
      document.querySelector('input[type="email"]:not([hidden])'),
    ).toBeNull();
    await press("Sign out");
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
