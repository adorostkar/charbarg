import type { Member } from "@charbarg/protocol";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiRefusal } from "../../src/api/client.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { SAMPLE_SETTINGS, sampleMembers } from "../../src/sample/admin.ts";
import { AdminScreen } from "../../src/screens/admin/AdminScreen.tsx";

type Props = Parameters<typeof AdminScreen>[0];
const euro = { code: "EUR", decimals: 2 };

function admin(over: Partial<Props> = {}, lang: Lang = "en") {
  return render(
    <I18nProvider currency={euro} lang={lang}>
      <AdminScreen
        settings={SAMPLE_SETTINGS}
        members={sampleMembers(lang)}
        onSaveCurrency={async () => {}}
        onSetInviteLimit={async () => {}}
        {...over}
      />
    </I18nProvider>,
  );
}
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const panel = (title: string) =>
  within(screen.getByRole("heading", { name: title }).closest("section")!);

afterEach(() => vi.useRealTimers());

describe("the currency", () => {
  test("the currency of the site is the chosen tile, and Save sends its code", async () => {
    const onSaveCurrency = vi.fn(async () => {});
    admin({ onSaveCurrency });
    expect(
      screen.getByRole("button", { name: "Euro" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await press("Dollar");
    await press("Save");
    expect(onSaveCurrency).toHaveBeenCalledExactlyOnceWith("USD");
    expect(await panel("Currency").findByText("Saved.")).toBeTruthy();
  });

  test("another currency is a code of three letters", async () => {
    const onSaveCurrency = vi.fn(async () => {});
    admin({ onSaveCurrency });
    expect(screen.queryByLabelText("Currency code")).toBeNull();
    await press("Other");
    await userEvent.type(screen.getByLabelText("Currency code"), "kr");
    await press("Save");
    expect(
      panel("Currency").getByText(
        "Enter a code of three letters, such as SEK.",
      ),
    ).toBeTruthy();
    expect(onSaveCurrency).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText("Currency code"));
    await userEvent.type(screen.getByLabelText("Currency code"), "sek");
    await press("Save");
    expect(onSaveCurrency).toHaveBeenCalledExactlyOnceWith("SEK");
  });

  test("a site with another currency opens with its code in the box", () => {
    admin({ settings: { currency: "SEK", inviteLimit: 5 } });
    expect(
      screen
        .getByRole("button", { name: "Other" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      (screen.getByLabelText("Currency code") as HTMLInputElement).value,
    ).toBe("SEK");
  });
});

describe("invites per member", () => {
  test("each step is saved at once", async () => {
    const onSetInviteLimit = vi.fn(async () => {});
    admin({ onSetInviteLimit });
    await press("One more");
    expect(onSetInviteLimit).toHaveBeenLastCalledWith(6);
    await press("One less");
    expect(onSetInviteLimit).toHaveBeenLastCalledWith(5);
    expect(onSetInviteLimit).toHaveBeenCalledTimes(2);
  });

  test("steps made while a save is on its way go out as one more save", async () => {
    const done: (() => void)[] = [];
    const onSetInviteLimit = vi.fn(
      () => new Promise<void>((resolve) => done.push(resolve)),
    );
    admin({ onSetInviteLimit });
    await press("One more");
    await press("One more");
    await press("One more");
    expect(panel("Invites").getByText("8")).toBeTruthy();
    // The list of members shows the new limit at once.
    expect(panel("Members").getByText("5 of 8")).toBeTruthy();
    expect(onSetInviteLimit.mock.calls).toEqual([[6]]);

    await act(async () => done[0]!());
    expect(onSetInviteLimit.mock.calls).toEqual([[6], [8]]);
    await act(async () => done[1]!());
    expect(onSetInviteLimit).toHaveBeenCalledTimes(2);
  });

  test("the number does not go below zero", async () => {
    admin({ settings: { currency: "EUR", inviteLimit: 1 } });
    await press("One less");
    await press("One less");
    expect(panel("Invites").getByText("0")).toBeTruthy();
  });

  test("when the server refuses, the old number comes back with the reason", async () => {
    const onSetInviteLimit = vi.fn(async () => {
      throw new ApiRefusal("forbidden");
    });
    admin({ onSetInviteLimit });
    await press("One more");
    const invites = panel("Invites");
    expect((await invites.findByRole("alert")).textContent).toBe(
      "You are not allowed to do this.",
    );
    expect(invites.getByText("5")).toBeTruthy();
  });
});

describe("the members", () => {
  test("the admin has no limit, a member shows used of the limit", () => {
    admin();
    const members = panel("Members");
    expect(members.getByText("21 members")).toBeTruthy();
    const first = members.getAllByRole("row")[1]!;
    expect(within(first).getByText("(admin)")).toBeTruthy();
    expect(within(first).getByText("ali@example.com")).toBeTruthy();
    expect(within(first).getByText("First account")).toBeTruthy();
    expect(within(first).getByText("4 · no limit")).toBeTruthy();
    const second = members.getAllByRole("row")[2]!;
    expect(within(second).getByText("Mar 2026")).toBeTruthy();
    expect(within(second).getByText("5 of 5")).toBeTruthy();
  });

  test("eight members show at first, and a link shows them all", async () => {
    admin();
    const members = panel("Members");
    expect(members.getAllByRole("row")).toHaveLength(9);
    await press("See all 21 members");
    expect(members.getAllByRole("row")).toHaveLength(22);
    expect(screen.queryByRole("button", { name: /See all/ })).toBeNull();
  });

  test("a short list has no link, and one member is one member", () => {
    const [first] = sampleMembers("en") as [Member];
    admin({ members: [first] });
    expect(panel("Members").getByText("1 member")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /See all/ })).toBeNull();
  });

  test("Persian shows the months of the same calendar, in Persian", () => {
    admin({}, "fa");
    const second = panel("اعضا").getAllByRole("row")[2]!;
    expect(within(second).getByText("مارس ۲۰۲۶")).toBeTruthy();
    expect(within(second).getByText("۵ از ۵")).toBeTruthy();
  });
});
