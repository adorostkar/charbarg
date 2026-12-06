import type { MemberInviteOutcome, TablePerson } from "@charbarg/protocol";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiRefusal } from "../../src/api/client.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import { sampleTables } from "../../src/sample/lobby.ts";
import { sampleTableMembers } from "../../src/sample/members.ts";
import { InviteForm } from "../../src/screens/lobby/InviteForm.tsx";
import {
  MEMBERS_FRESH_MS,
  MemberPicker,
  type TableMembers,
} from "../../src/screens/lobby/MemberPicker.tsx";

const euro = { code: "EUR", decimals: 2 };
/** My own Hokm table, to invite to. */
const myTable = sampleTables("en")[0]!;

const person = (
  name: string,
  more: Partial<TablePerson> = {},
): TablePerson => ({
  user: { id: name.toLowerCase(), name },
  online: false,
  seated: false,
  busy: false,
  invitedAt: null,
  canInvite: true,
  ...more,
});

/** Five members: one of each kind. */
const FIVE = [
  person("Babak", { online: true }),
  person("Mina", { online: true, busy: true }),
  person("Omid", { online: true, invitedAt: 5, canInvite: false }),
  person("Shirin", { online: true, seated: true, canInvite: false }),
  person("Dariush", { invitedAt: 1 }),
];

/** A server that knows these people, and answers an invite like this. */
function serverOf(
  people: TablePerson[],
  outcomes: Record<string, MemberInviteOutcome> = {},
) {
  const invite = vi.fn<TableMembers["invite"]>(async (...asked) => {
    const userIds = asked[1];
    return {
      results: userIds.map((id) => ({
        user: people.find((one) => one.user.id === id)!.user,
        outcome: outcomes[id] ?? "told",
      })),
      people: people.map((one) =>
        userIds.includes(one.user.id)
          ? { ...one, invitedAt: 9, canInvite: false }
          : one,
      ),
    };
  });
  const load = vi.fn<TableMembers["load"]>(async () => people);
  return { load, invite } satisfies TableMembers;
}

function picker(members: TableMembers, lang: Lang = "en") {
  return render(
    <I18nProvider currency={euro} lang={lang}>
      <MemberPicker tableId="t1" members={members} />
    </I18nProvider>,
  );
}

const list = () => screen.findByRole("group", { name: "Members of Charbarg" });
const row = (name: string | RegExp) => screen.getByRole("button", { name });
/** The rows of the list: the name, with a tick when it is chosen. */
const rows = async () =>
  within(await list())
    .getAllByRole("button")
    .map(
      (one) =>
        (one.getAttribute("aria-pressed") === "true" ? "✓ " : "") +
        one.querySelector(".member__name")!.textContent,
    );
const marks = (name: string) =>
  [...row(new RegExp(`^${name}`)).querySelectorAll(".member__marks > *")].map(
    (mark) => mark.textContent,
  );
const results = () =>
  [...document.querySelectorAll(".members__results li")].map(
    (line) => line.textContent,
  );

afterEach(() => vi.useRealTimers());

describe("the list of members", () => {
  test("each member has a name and what they do now, and never an address", async () => {
    const server = serverOf(FIVE);
    picker(server);
    expect(await rows()).toEqual([
      "Babak",
      "Mina",
      "Omid",
      "Shirin",
      "Dariush",
    ]);
    expect(server.load).toHaveBeenCalledExactlyOnceWith("t1");
    expect(marks("Babak")).toEqual(["On the site"]);
    expect(marks("Mina")).toEqual(["On the site", "At another table"]);
    expect(marks("Omid")).toEqual(["On the site", "Invited"]);
    expect(marks("Dariush")).toEqual(["Invited"]);
    // A person at the table has only that mark.
    expect(row(/^Shirin/).textContent).toBe("ShirinAt this table");
    expect(document.body.textContent).not.toContain("@");
  });

  test("a person at the table, or invited a moment ago, cannot be chosen", async () => {
    const server = serverOf(FIVE);
    picker(server);
    await list();
    for (const name of [/^Shirin/, /^Omid/]) {
      expect(row(name).getAttribute("aria-disabled")).toBe("true");
      await userEvent.click(row(name));
      expect(row(name).getAttribute("aria-pressed")).toBe("false");
    }
    // A person who was invited longer ago can be asked again.
    await userEvent.click(row(/^Dariush/));
    expect(row(/^Dariush/).getAttribute("aria-pressed")).toBe("true");
  });

  test("several people are chosen, one is taken back, and one button invites the rest", async () => {
    const server = serverOf(FIVE, { dariush: "mailed" });
    picker(server);
    await list();
    // Nobody is chosen before I choose: the button waits.
    const waits = screen.getByRole("button", { name: "Choose who to invite" });
    expect(waits.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(waits);
    expect(server.invite).not.toHaveBeenCalled();

    await userEvent.click(row(/^Babak/));
    expect(screen.getByRole("button", { name: "Invite Babak" })).toBeTruthy();
    await userEvent.click(row(/^Mina/));
    await userEvent.click(row(/^Dariush/));
    expect(await rows()).toEqual([
      "✓ Babak",
      "✓ Mina",
      "Omid",
      "Shirin",
      "✓ Dariush",
    ]);
    await userEvent.click(row(/^Mina/));
    await userEvent.click(
      screen.getByRole("button", { name: "Invite 2 people" }),
    );
    expect(server.invite).toHaveBeenCalledExactlyOnceWith("t1", [
      "babak",
      "dariush",
    ]);
    // What happened with each, in the order asked.
    expect(results()).toEqual(["Babak was told.", "Dariush got an email."]);
    // The list is the one of the answer: both are marked, nobody is
    // chosen, and they cannot be asked again now.
    expect(await rows()).toEqual([
      "Babak",
      "Mina",
      "Omid",
      "Shirin",
      "Dariush",
    ]);
    expect(marks("Babak")).toEqual(["On the site", "Invited"]);
    expect(row(/^Babak/).getAttribute("aria-disabled")).toBe("true");
    expect(server.load).toHaveBeenCalledTimes(1);
  });

  test("every outcome has its own sentence, and a mail that failed is marked", async () => {
    const five = ["Babak", "Mina", "Leila", "Kaveh", "Sara"].map((name) =>
      person(name),
    );
    const server = serverOf(five, {
      babak: "told",
      mina: "mailed",
      leila: "mail_failed",
      kaveh: "recent",
      sara: "seated",
    });
    picker(server);
    await list();
    for (const one of five) await userEvent.click(row(one.user.name));
    await userEvent.click(
      screen.getByRole("button", { name: "Invite 5 people" }),
    );
    expect(results()).toEqual([
      "Babak was told.",
      "Mina got an email.",
      "The email to Leila could not be sent. They will see the invite on the site.",
      "Kaveh was invited a moment ago.",
      "Sara sits at the table.",
    ]);
    expect(
      [...document.querySelectorAll(".members__results .is-bad")].map(
        (line) => line.textContent,
      ),
    ).toEqual([
      "The email to Leila could not be sent. They will see the invite on the site.",
    ]);
  });

  test("a refusal of the whole call is said in words, and the choice stays", async () => {
    const server = serverOf(FIVE);
    server.invite.mockRejectedValueOnce(new ApiRefusal("rate_limited"));
    picker(server);
    await list();
    await userEvent.click(row(/^Babak/));
    await userEvent.click(screen.getByRole("button", { name: "Invite Babak" }));
    expect(
      screen.getByText("Too many tries. Wait a little and try again."),
    ).toBeTruthy();
    expect(row(/^Babak/).getAttribute("aria-pressed")).toBe("true");
    // The next try goes through.
    await userEvent.click(screen.getByRole("button", { name: "Invite Babak" }));
    expect(results()).toEqual(["Babak was told."]);
  });

  test("at most 20 people at a time: the rest cannot be chosen, and a line says why", async () => {
    const many = Array.from({ length: 22 }, (_, i) =>
      person(`Friend ${i + 1}`),
    );
    const server = serverOf(many);
    picker(server);
    await list();
    for (const one of many.slice(0, 20)) {
      await userEvent.click(row(one.user.name));
    }
    expect(
      screen.getByText("You can invite 20 people at a time."),
    ).toBeTruthy();
    await userEvent.click(row("Friend 21"));
    expect(row("Friend 21").getAttribute("aria-pressed")).toBe("false");
    // One of the 20 can still be taken back, and then there is room.
    await userEvent.click(row("Friend 1"));
    await userEvent.click(row("Friend 21"));
    expect(
      screen.getByRole("button", { name: "Invite 20 people" }),
    ).toBeTruthy();
  });

  test("a long list has a box to find a name, a short one has none", async () => {
    const many = ["Arash", "Babak", "Dariush", "Farhad", "Kaveh", "Kian"]
      .concat(["Leila", "Mina", "Sara"])
      .map((name) => person(name));
    const { unmount } = picker(serverOf(many));
    await list();
    await userEvent.type(screen.getByLabelText("Find a name"), "AR");
    expect(await rows()).toEqual(["Arash", "Dariush", "Farhad", "Sara"]);
    // A person stays chosen while the box hides them.
    await userEvent.click(row("Sara"));
    await userEvent.clear(screen.getByLabelText("Find a name"));
    await userEvent.type(screen.getByLabelText("Find a name"), "zz");
    expect(screen.getByText("No member has this name.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Invite Sara" })).toBeTruthy();
    unmount();

    picker(serverOf(FIVE));
    await list();
    expect(screen.queryByLabelText("Find a name")).toBeNull();
  });

  test("no other member yet: the list says so, and points at the email way", async () => {
    picker(serverOf([]));
    expect(
      await screen.findByText("There are no other members yet."),
    ).toBeTruthy();
    expect(screen.getByText("Invite a friend by email.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Invite/ })).toBeNull();
  });

  test("a list that cannot be loaded says so, and can be asked again", async () => {
    const server = serverOf(FIVE);
    server.load.mockRejectedValueOnce(new ApiRefusal("network"));
    picker(server);
    expect(
      await screen.findByText("The members could not be loaded."),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await rows()).toHaveLength(5);
  });

  test("the list is asked again while it shows: a friend who opens the site gets the mark", async () => {
    vi.useFakeTimers();
    const server = serverOf(FIVE);
    const { unmount } = picker(server);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(marks("Dariush")).toEqual(["Invited"]);
    server.load.mockResolvedValue(
      FIVE.map((one) =>
        one.user.name === "Dariush" ? { ...one, online: true } : one,
      ),
    );
    await act(() => vi.advanceTimersByTimeAsync(MEMBERS_FRESH_MS));
    expect(marks("Dariush")).toEqual(["On the site", "Invited"]);
    expect(server.load).toHaveBeenCalledTimes(2);
    // A list that is closed asks no more.
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(MEMBERS_FRESH_MS * 3));
    expect(server.load).toHaveBeenCalledTimes(2);
  });

  test("in Persian", async () => {
    const server = serverOf(FIVE, { dariush: "mailed" });
    picker(server, "fa");
    await screen.findByRole("group", { name: "اعضای چهاربرگ" });
    expect(marks("Mina")).toEqual(["در سایت", "سر میز دیگر"]);
    await userEvent.click(row(/^Babak/));
    await userEvent.click(row(/^Dariush/));
    await userEvent.click(
      screen.getByRole("button", { name: "دعوت از ۲ نفر" }),
    );
    expect(results()).toEqual([
      "به Babak خبر داده شد.",
      "برای Dariush ایمیل فرستاده شد.",
    ]);
  });
});

describe("the invite form of a table", () => {
  function form(members: TableMembers | null, startEmail?: string) {
    const onSend = vi.fn();
    render(
      <I18nProvider currency={euro} lang="en">
        <InviteForm
          table={myTable}
          startTo="table"
          startEmail={startEmail}
          onSend={onSend}
          members={members}
        />
      </I18nProvider>,
    );
    return onSend;
  }
  const ways = () =>
    within(screen.getByRole("group", { name: "Who" }))
      .getAllByRole("button")
      .map(
        (way) =>
          (way.getAttribute("aria-pressed") === "true" ? "✓ " : "") +
          way.textContent,
      );

  test("to my table: the members come first, and the email way is beside them", async () => {
    const server = serverOf(FIVE);
    const onSend = form(server);
    expect(ways()).toEqual(["✓ Members", "By email"]);
    expect(await rows()).toHaveLength(5);
    expect(server.load).toHaveBeenCalledExactlyOnceWith(myTable.id);
    expect(screen.queryByLabelText("Email address")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "By email" }));
    expect(screen.queryByRole("group", { name: "Members of Charbarg" })).toBe(
      null,
    );
    await userEvent.type(
      screen.getByLabelText("Email address"),
      "sara@example.com",
    );
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(onSend).toHaveBeenCalledExactlyOnceWith({
      to: "table",
      tableId: myTable.id,
      email: "sara@example.com",
    });
    expect(server.invite).not.toHaveBeenCalled();
  });

  test("to the site there is no list: a member is on the site already", async () => {
    form(serverOf(FIVE));
    await list();
    await userEvent.click(
      screen.getByRole("button", { name: "Join Charbarg" }),
    );
    expect(screen.queryByRole("group", { name: "Who" })).toBeNull();
    expect(screen.getByLabelText("Email address")).toBeTruthy();
  });

  test("with no list to choose from, as for a guest, the form is the email form", () => {
    form(null);
    expect(screen.queryByRole("group", { name: "Who" })).toBeNull();
    expect(screen.getByLabelText("Email address")).toBeTruthy();
  });

  test("the Enter key in the box that finds a name sends nothing", async () => {
    const many = Array.from({ length: 9 }, (_, i) => person(`Friend ${i + 1}`));
    const server = serverOf(many);
    const onSend = form(server);
    await list();
    await userEvent.type(screen.getByLabelText("Find a name"), "Friend 3");
    // A browser sends a form with one box when Enter is pressed in it.
    fireEvent.submit(document.querySelector("form")!);
    expect(onSend).not.toHaveBeenCalled();
    expect(server.invite).not.toHaveBeenCalled();
    expect(screen.queryByText("Please enter an email address.")).toBeNull();
  });
});

describe("the members of the sample pages", () => {
  test("a person on the site is told, the others get an email, and one email fails", async () => {
    const members = sampleTableMembers("en");
    const people = await members.load("t1");
    // Everyone but me, people on the site first, with no address.
    expect(people).toHaveLength(20);
    expect(people.map((one) => one.online)).toEqual(
      [...people.map((one) => one.online)].sort(
        (a, b) => Number(b) - Number(a),
      ),
    );
    const answer = await members.invite("t1", [
      "babak",
      "hamid",
      "sara",
      "shirin",
      "omid",
    ]);
    expect(answer.results.map((result) => result.outcome)).toEqual([
      "told",
      "mail_failed",
      "mailed",
      "seated",
      "recent",
    ]);
    const after = (id: string) =>
      answer.people.find((one) => one.user.id === id)!;
    expect(after("babak").canInvite).toBe(false);
    expect(after("babak").invitedAt).not.toBeNull();
    expect(
      (await members.load("t1")).find((one) => one.user.id === "sara"),
    ).toEqual(after("sara"));
  });
});
