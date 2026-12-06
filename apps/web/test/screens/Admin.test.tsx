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
        onSetMemberLimit={async () => {}}
        onRenewInvites={async () => {}}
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
    // The list of members shows the new number at once: Babak used 2.
    expect(panel("Members").getByText("6 of 8")).toBeTruthy();
    // A member with a number of their own keeps it.
    expect(panel("Members").getByText("5 of 10")).toBeTruthy();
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
  test("the admin has no limit, a member shows what is left of their number", () => {
    admin();
    const members = panel("Members");
    expect(members.getByText("21 members")).toBeTruthy();
    const first = members.getAllByRole("row")[1]!;
    expect(within(first).getByText("(admin)")).toBeTruthy();
    expect(within(first).getByText("ali@example.com")).toBeTruthy();
    expect(within(first).getByText("First account")).toBeTruthy();
    expect(within(first).getByText("no limit")).toBeTruthy();
    // Shirin has a number of her own, 10, and used 5.
    const second = members.getAllByRole("row")[2]!;
    expect(within(second).getByText("Mar 2026")).toBeTruthy();
    expect(within(second).getByText("5 of 10")).toBeTruthy();
    expect(within(second).getByText("own number")).toBeTruthy();
    // Babak follows the number of the site, 5, and used 2.
    const third = members.getAllByRole("row")[3]!;
    expect(within(third).getByText("3 of 5")).toBeTruthy();
    expect(within(third).queryByText("own number")).toBeNull();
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
    expect(within(second).getByText("۵ از ۱۰")).toBeTruthy();
  });
});

describe("the invites of one member", () => {
  /** Open the sheet of a member from their count in the list. */
  const openSheet = async (name: string) => {
    await userEvent.click(
      screen.getByRole("button", { name: new RegExp(`^Invites of ${name}:`) }),
    );
    return within(screen.getByRole("dialog", { name: `Invites of ${name}` }));
  };
  const facts = () =>
    [...document.querySelectorAll(".facts dt")].map(
      (label) =>
        `${label.textContent}: ${label.nextElementSibling!.textContent}`,
    );
  const idOf = (name: string) =>
    sampleMembers("en").find((member) => member.name === name)!.id;

  test("the list never reads wrong: a number made smaller than what was used, and a number of 0", async () => {
    admin();
    await press("See all 21 members");
    const row = (name: string) =>
      within(screen.getByText(name, { selector: "b" }).closest("tr")!);
    // Dariush used 4 and has 2 now: nothing left, not "4 of 2".
    expect(row("Dariush").getByText("0 of 2")).toBeTruthy();
    expect(row("Dariush").getByText("own number")).toBeTruthy();
    // Leila has 0.
    expect(row("Leila").getByText("Cannot invite")).toBeTruthy();
    // The admin has no number to change.
    expect(row("Ali").queryByRole("button")).toBeNull();
  });

  test("the sheet says what holds: the number, used, left, and the last renewal", async () => {
    admin();
    await openSheet("Kaveh");
    expect(facts()).toEqual([
      "Number of invites: 5 · the site number",
      "Used: 1",
      "Left: 4",
      "Last renewed: Nov 20, 2026",
    ]);
    await userEvent.keyboard("{Escape}");
    await openSheet("Shirin");
    expect(facts()).toEqual([
      "Number of invites: 10 · their own number",
      "Used: 5",
      "Left: 5",
      "Last renewed: Never",
    ]);
  });

  test("a number of their own is set with the stepper and Save", async () => {
    const onSetMemberLimit = vi.fn(async () => {});
    admin({ onSetMemberLimit });
    const sheet = await openSheet("Babak");
    // He follows the number of the site: that choice is pressed.
    expect(
      sheet
        .getByRole("button", { name: "The site number (5)" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(sheet.queryByRole("button", { name: "One more" })).toBeNull();
    await userEvent.click(
      sheet.getByRole("button", { name: "Their own number" }),
    );
    // The stepper starts at the number that holds now.
    await userEvent.click(sheet.getByRole("button", { name: "One more" }));
    await userEvent.click(sheet.getByRole("button", { name: "One more" }));
    expect(onSetMemberLimit).not.toHaveBeenCalled();
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(onSetMemberLimit).toHaveBeenCalledExactlyOnceWith(idOf("Babak"), 7);
    expect(await sheet.findByText("Saved.")).toBeTruthy();
  });

  test("the number can be typed, in Latin or Persian digits, and Enter saves it", async () => {
    const onSetMemberLimit = vi.fn(async () => {});
    admin({ onSetMemberLimit });
    const sheet = await openSheet("Babak");
    await userEvent.click(
      sheet.getByRole("button", { name: "Their own number" }),
    );
    const box = sheet.getByRole("textbox", {
      name: "Their own number",
    }) as HTMLInputElement;
    // The box starts at the number that holds now.
    expect(box.value).toBe("5");
    await userEvent.clear(box);
    await userEvent.type(box, "50");
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(onSetMemberLimit).toHaveBeenLastCalledWith(idOf("Babak"), 50);
    // A step goes on from the number that was typed.
    await userEvent.click(sheet.getByRole("button", { name: "One more" }));
    expect(box.value).toBe("51");
    await userEvent.clear(box);
    await userEvent.type(box, "۱۲{Enter}");
    expect(onSetMemberLimit).toHaveBeenLastCalledWith(idOf("Babak"), 12);
    expect(onSetMemberLimit).toHaveBeenCalledTimes(2);
  });

  test("a typed number says what it means like a stepped one: 0, and below what was used", async () => {
    admin();
    // Shirin used 5.
    const sheet = await openSheet("Shirin");
    const box = sheet.getByRole("textbox", { name: "Their own number" });
    await userEvent.clear(box);
    await userEvent.type(box, "4");
    expect(
      sheet.getByText(
        "Shirin has used 5. Nothing is taken back. They cannot send more.",
      ),
    ).toBeTruthy();
    expect(sheet.queryByText(/^With 0/)).toBeNull();
    await userEvent.clear(box);
    await userEvent.type(box, "0");
    expect(sheet.getByText(/^With 0, Shirin cannot invite/)).toBeTruthy();
    await userEvent.clear(box);
    await userEvent.type(box, "5");
    expect(sheet.queryByText(/Nothing is taken back/)).toBeNull();
  });

  test("what is not a whole number from 0 to 1000 is not sent, and the box says so", async () => {
    const onSetMemberLimit = vi.fn(async () => {});
    admin({ onSetMemberLimit });
    const sheet = await openSheet("Shirin");
    const box = sheet.getByRole("textbox", {
      name: "Their own number",
    }) as HTMLInputElement;
    for (const text of ["", "1001", "-3", "2.5", "ten"]) {
      await userEvent.clear(box);
      if (text) await userEvent.type(box, text);
      await userEvent.click(sheet.getByRole("button", { name: "Save" }));
      expect(
        sheet.getByText("Enter a whole number from 0 to 1000."),
        text,
      ).toBeTruthy();
      expect(box.getAttribute("aria-invalid"), text).toBe("true");
      expect(document.activeElement, text).toBe(box);
    }
    expect(onSetMemberLimit).not.toHaveBeenCalled();
    // Typing takes the words away. The most is 1000, and a step from a
    // number that is too large lands there.
    await userEvent.clear(box);
    await userEvent.type(box, "5000");
    expect(sheet.queryByText(/^Enter a whole number/)).toBeNull();
    await userEvent.click(sheet.getByRole("button", { name: "One less" }));
    expect(box.value).toBe("999");
    await userEvent.clear(box);
    await userEvent.type(box, "1000{Enter}");
    expect(onSetMemberLimit).toHaveBeenCalledExactlyOnceWith(
      idOf("Shirin"),
      1000,
    );
    // The number of the site needs no number in the box.
    await userEvent.clear(box);
    await userEvent.click(
      sheet.getByRole("button", { name: "The site number (5)" }),
    );
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(onSetMemberLimit).toHaveBeenLastCalledWith(idOf("Shirin"), null);
  });

  test("the number of their own is cleared: the number of the site holds again", async () => {
    const onSetMemberLimit = vi.fn(async () => {});
    admin({ onSetMemberLimit });
    const sheet = await openSheet("Shirin");
    await userEvent.click(
      sheet.getByRole("button", { name: "The site number (5)" }),
    );
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(onSetMemberLimit).toHaveBeenCalledExactlyOnceWith(
      idOf("Shirin"),
      null,
    );
  });

  test("a smaller number and 0 say what they mean before they are saved", async () => {
    const onSetMemberLimit = vi.fn(async () => {});
    admin({ onSetMemberLimit });
    // Shirin used 5 and has 10. Down to 4: less than she used.
    const sheet = await openSheet("Shirin");
    const less = sheet.getByRole("button", { name: "One less" });
    for (let i = 0; i < 5; i++) await userEvent.click(less);
    expect(sheet.queryByText(/Nothing is taken back/)).toBeNull();
    await userEvent.click(less);
    expect(
      sheet.getByText(
        "Shirin has used 5. Nothing is taken back. They cannot send more.",
      ),
    ).toBeTruthy();
    // Down to 0, and not below.
    for (let i = 0; i < 6; i++) await userEvent.click(less);
    expect(
      sheet.getByText(
        "With 0, Shirin cannot invite to the site. A guest to a table stays possible.",
      ),
    ).toBeTruthy();
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(onSetMemberLimit).toHaveBeenCalledExactlyOnceWith(idOf("Shirin"), 0);
  });

  test("Renew invites says what it does, asks the server, and says what is left", async () => {
    const onRenewInvites = vi.fn(async () => {});
    admin({ onRenewInvites });
    const sheet = await openSheet("Babak");
    expect(
      sheet.getByText(
        "The count starts again from zero. The people they invited stay.",
      ),
    ).toBeTruthy();
    await userEvent.click(sheet.getByRole("button", { name: "Renew invites" }));
    expect(onRenewInvites).toHaveBeenCalledExactlyOnceWith(idOf("Babak"));
    expect(
      await sheet.findByText(/^Renewed\. Babak has \d left\.$/),
    ).toBeTruthy();
  });

  test("a refusal of the server stands beside what was asked", async () => {
    admin({
      onSetMemberLimit: async () => {
        throw new ApiRefusal("bad_request");
      },
      onRenewInvites: async () => {
        throw new ApiRefusal("not_found");
      },
    });
    const sheet = await openSheet("Babak");
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(
      await sheet.findByText(
        "Something in this form is not right. Check it and try again.",
      ),
    ).toBeTruthy();
    expect(sheet.queryByText("Saved.")).toBeNull();
    await userEvent.click(sheet.getByRole("button", { name: "Renew invites" }));
    expect(
      await sheet.findByText("We could not find this. It may be gone."),
    ).toBeTruthy();
    expect(sheet.queryByText(/^Renewed/)).toBeNull();
  });
});
