import type { InviteAllowance, InvitesResponse } from "@charbarg/protocol";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import { sampleTables } from "../../src/sample/lobby.ts";
import { InviteForm } from "../../src/screens/lobby/InviteForm.tsx";
import { InvitesList, siteInvites } from "../../src/screens/lobby/Invites.tsx";

const euro = { code: "EUR", decimals: 2 };
/** My own Hokm table, to invite to. */
const myTable = sampleTables("en")[0]!;

const allowance = (
  limit: number,
  used: number,
  own: number | null = null,
): InviteAllowance => ({
  limit,
  own,
  used,
  left: Math.max(0, limit - used),
  renewedAt: null,
});

const invites = (mine: InviteAllowance): InvitesResponse => ({
  invites: [],
  total: 0,
  counts: { site: 0, guest: 0 },
  allowance: mine,
  limit: mine.limit,
  used: mine.used,
});

function form(mine: InviteAllowance, table: typeof myTable | null = myTable) {
  const onSend = vi.fn();
  render(
    <I18nProvider currency={euro} lang="en">
      <InviteForm
        table={table}
        onSend={onSend}
        invites={invites(mine)}
        onSeeInvites={() => {}}
      />
    </I18nProvider>,
  );
  return onSend;
}

const choices = () =>
  within(screen.getByRole("group", { name: "Invite to" }))
    .getAllByRole("button")
    .map((button) => button.textContent);

test("a member with invites left has the whole form, and reads how many are left", () => {
  form(allowance(5, 2));
  expect(choices()).toEqual(["Join Charbarg", "My Hokm table"]);
  expect(screen.getByText("3 of 5 site invites left")).toBeTruthy();
  expect(screen.queryByRole("note")).toBeNull();
});

test("a number that the admin made smaller than what was used reads as none left", () => {
  // 4 used, and the number is 2 now: not "4 of 2".
  expect(siteInvites(allowance(2, 4, 2))).toBe("none");
  form(allowance(2, 4, 2));
  expect(screen.queryByText(/of 2/)).toBeNull();
  expect(
    screen.getByText("You have no invites to the site left."),
  ).toBeTruthy();
});

test("a member with none left reads that in place of the form to the site, and can still invite to their table", async () => {
  const onSend = form(allowance(3, 3));
  expect(screen.getByRole("note").textContent).toBe(
    "You have no invites to the site left.You can still invite a guest to a table.",
  );
  // The words about signing up are gone, and so is the choice of the site.
  expect(screen.queryByText(/Charbarg is invite-only/)).toBeNull();
  expect(choices()).toEqual(["My Hokm table"]);
  await userEvent.type(
    screen.getByLabelText("Email address"),
    "sina@example.com",
  );
  await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
  expect(onSend).toHaveBeenLastCalledWith({
    to: "table",
    tableId: myTable.id,
    email: "sina@example.com",
  });
  // The quiet line keeps the way to the list, with no count.
  expect(screen.getByRole("button", { name: "Your invites" })).toBeTruthy();
  expect(screen.queryByText(/site invites left/)).toBeNull();
});

test("a member with a number of 0 reads that they cannot invite to the site", () => {
  form(allowance(0, 0, 0));
  expect(screen.getByRole("note").textContent).toBe(
    "You cannot invite to the site.You can still invite a guest to a table.",
  );
  expect(choices()).toEqual(["My Hokm table"]);
});

test("with no table of their own there is no form at all, only the words and the way to the list", () => {
  form(allowance(0, 0, 0), null);
  expect(screen.getByRole("note")).toBeTruthy();
  expect(screen.queryByLabelText("Email address")).toBeNull();
  expect(screen.queryByRole("button", { name: "Send invite" })).toBeNull();
  expect(screen.getByRole("button", { name: "Your invites" })).toBeTruthy();
});

test("the last invite is sent, and the page still says so when the form goes", async () => {
  const page = (mine: InviteAllowance) => (
    <I18nProvider currency={euro} lang="en">
      <InviteForm
        table={null}
        onSend={async () => {}}
        invites={invites(mine)}
        onSeeInvites={() => {}}
      />
    </I18nProvider>
  );
  const shown = render(page(allowance(1, 0, 1)));
  await userEvent.type(
    screen.getByLabelText("Email address"),
    "sina@example.com",
  );
  await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
  await screen.findByText("Invite sent to sina@example.com");
  // The server counted it: none is left.
  shown.rerender(page(allowance(1, 1, 1)));
  expect(screen.queryByLabelText("Email address")).toBeNull();
  expect(screen.getByText("Invite sent to sina@example.com")).toBeTruthy();
  expect(
    screen.getByText("You have no invites to the site left."),
  ).toBeTruthy();
});

test("the list of my invites says the same, and counts one person as one", () => {
  const list = (mine: InviteAllowance) =>
    render(
      <I18nProvider currency={euro} lang="en">
        <InvitesList invites={invites(mine)} />
      </I18nProvider>,
    );
  const none = list(allowance(3, 3));
  expect(
    screen.getByText(
      "You have no invites to the site left. You can still invite a guest to a table.",
    ),
  ).toBeTruthy();
  none.unmount();
  const zero = list(allowance(0, 0, 0));
  expect(screen.getByText(/^You cannot invite to the site\./)).toBeTruthy();
  zero.unmount();
  // What is left, not the whole number: 1 of 3.
  list(allowance(3, 2));
  expect(
    screen.getByText(/^You can invite 1 person to the site\./),
  ).toBeTruthy();
});
