import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, test, vi } from "vitest";
import { ApiRefusal } from "../../src/api/client.ts";
import { I18nProvider } from "../../src/i18n/I18n.tsx";
import type { Lang } from "../../src/i18n/format.ts";
import {
  ForgotPasswordScreen,
  LinkSentScreen,
} from "../../src/screens/auth/ForgotPasswordScreen.tsx";
import { BadLinkScreen } from "../../src/screens/auth/BadLinkScreen.tsx";
import { GuestJoinScreen } from "../../src/screens/auth/GuestJoinScreen.tsx";
import { NewPasswordScreen } from "../../src/screens/auth/NewPasswordScreen.tsx";
import { ServerDownScreen } from "../../src/screens/auth/ServerDownScreen.tsx";
import { SignInScreen } from "../../src/screens/auth/SignInScreen.tsx";
import { SignUpScreen } from "../../src/screens/auth/SignUpScreen.tsx";
import { sampleTables } from "../../src/sample/lobby.ts";

const euro = { code: "EUR", decimals: 2 };
const show = (page: React.ReactNode, lang: Lang = "en") =>
  render(
    <I18nProvider currency={euro} lang={lang}>
      <MemoryRouter>{page}</MemoryRouter>
    </I18nProvider>,
  );
const type = (label: string, text: string) =>
  userEvent.type(screen.getByLabelText(label), text);
const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const result = () => screen.getByRole("status").textContent;

describe("sign in", () => {
  test("sends the email in lower case, and the password as typed", async () => {
    const onSignIn = vi.fn(async () => {});
    show(<SignInScreen onSignIn={onSignIn} />);
    await type("Email address", " Ali@Example.com ");
    await type("Password", "Secret 1");
    await press("Sign in");
    expect(onSignIn).toHaveBeenCalledExactlyOnceWith(
      "ali@example.com",
      "Secret 1",
    );
  });

  test("what cannot be right is not sent", async () => {
    const onSignIn = vi.fn(async () => {});
    show(<SignInScreen onSignIn={onSignIn} />);
    await type("Email address", "not an email");
    await press("Sign in");
    expect(result()).toBe("Please enter an email address.");

    await userEvent.clear(screen.getByLabelText("Email address"));
    await type("Email address", "ali@example.com");
    await press("Sign in");
    expect(result()).toBe("The email or the password is not right.");
    expect(onSignIn).not.toHaveBeenCalled();
  });

  test("shows the refusal of the server, and the button waits meanwhile", async () => {
    let refuse: (error: Error) => void = () => {};
    const onSignIn = vi.fn(
      () => new Promise<void>((_, reject) => (refuse = reject)),
    );
    show(<SignInScreen onSignIn={onSignIn} />);
    await type("Email address", "ali@example.com");
    await type("Password", "wrong");
    await press("Sign in");
    const button = screen.getByRole("button", { name: "Sign in" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    // A second press while it waits sends nothing.
    await press("Sign in");
    expect(onSignIn).toHaveBeenCalledTimes(1);

    refuse(new ApiRefusal("rate_limited"));
    expect(
      await screen.findByText("Too many tries. Wait a little and try again."),
    ).toBeTruthy();
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  test("says in a box that a new password was just saved", () => {
    show(<SignInScreen saved onSignIn={async () => {}} />);
    const box = screen
      .getByText("Your new password is saved")
      .closest('[role="status"]');
    expect(box?.textContent).toBe("Your new password is savedSign in with it.");
    // The box stands where the line about invites is.
    expect(screen.queryByText(/invite-only/)).toBeNull();
  });

  test("links to the page for a forgotten password", () => {
    show(<SignInScreen onSignIn={async () => {}} />);
    expect(
      screen
        .getByRole("link", { name: "Forgot your password?" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
  });
});

describe("forgot password", () => {
  test("asks for the link only with an email address", async () => {
    const onSend = vi.fn(async () => {});
    show(<ForgotPasswordScreen onSend={onSend} />);
    await press("Send the link");
    expect(onSend).not.toHaveBeenCalled();
    await type("Email address", "ali@example.com");
    await press("Send the link");
    expect(onSend).toHaveBeenCalledExactlyOnceWith("ali@example.com");
  });

  test("the address stays left to right in the Persian sentence", () => {
    show(<LinkSentScreen email="ali@example.com" />, "fa");
    const address = screen.getByText("ali@example.com");
    expect(address.tagName).toBe("BDI");
    expect(address.getAttribute("dir")).toBe("ltr");
    expect(address.parentElement!.textContent).toBe(
      "اگر حسابی با ali@example.com وجود داشته باشد، لینک برایش فرستاده شد. این لینک تا ۱ ساعت کار می‌کند.",
    );
  });
});

describe("a new password", () => {
  test("must be long enough and typed the same twice", async () => {
    const onSave = vi.fn(async () => {});
    show(<NewPasswordScreen email="ali@example.com" onSave={onSave} />);
    expect(screen.getByText(/^For/).textContent).toBe("For ali@example.com");
    await type("New password", "short");
    await press("Save the new password");
    expect(result()).toBe("The password needs at least 8 characters.");

    await type("New password", " but longer");
    await type("New password, once more", "something else");
    await press("Save the new password");
    expect(result()).toBe("The two passwords are not the same.");
    expect(onSave).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText("New password, once more"));
    await type("New password, once more", "short but longer");
    await press("Save the new password");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("short but longer");
  });
});

describe("sign up from an invite", () => {
  const invite = { email: "sina@example.com", invitedBy: "Shirin" };

  test("says who invited me, and the email cannot be changed", () => {
    show(<SignUpScreen invite={invite} onCreate={async () => {}} />);
    expect(screen.getByText("Shirin invited you to Charbarg")).toBeTruthy();
    const email = screen.getByLabelText("Email address") as HTMLInputElement;
    expect(email.value).toBe("sina@example.com");
    expect(email.readOnly).toBe(true);
  });

  test("needs a name and a password of 8 characters", async () => {
    const onCreate = vi.fn(async () => {});
    show(<SignUpScreen invite={invite} onCreate={onCreate} />);
    await press("Create account");
    expect(result()).toBe("Please enter a name.");
    await type("Your name", "  Sina  ");
    await type("Password", "1234567");
    await press("Create account");
    expect(result()).toBe("The password needs at least 8 characters.");
    await type("Password", "8");
    await press("Create account");
    expect(onCreate).toHaveBeenCalledExactlyOnceWith({
      name: "Sina",
      password: "12345678",
    });
  });
});

describe("a name that another person has", () => {
  const taken = async (): Promise<void> => {
    throw new ApiRefusal("name_taken");
  };
  const nameBox = () => screen.getByLabelText("Your name") as HTMLInputElement;

  test("sign up: the refusal stands at the name box, which takes the focus", async () => {
    const onCreate = vi.fn(taken);
    show(
      <SignUpScreen
        invite={{ email: "sina@example.com", invitedBy: "Shirin" }}
        onCreate={onCreate}
      />,
    );
    await type("Your name", "Shirin");
    await type("Password", "12345678");
    expect(nameBox().getAttribute("aria-invalid")).toBeNull();
    await press("Create account");

    expect(screen.getByRole("alert").textContent).toBe("This name is taken.");
    expect(nameBox().getAttribute("aria-invalid")).toBe("true");
    expect(nameBox().getAttribute("aria-describedby")).toBe(
      screen.getByRole("alert").id,
    );
    expect(document.activeElement).toBe(nameBox());
    // It is said once: not under the button too.
    expect(result()).toBe("");
    // What was typed stays, and the hint is back with the next try.
    expect(nameBox().value).toBe("Shirin");
    onCreate.mockImplementation(async () => {});
    await userEvent.clear(nameBox());
    await type("Your name", "Sina");
    await press("Create account");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByText("Other players see this name at the table."),
    ).toBeTruthy();
    expect(onCreate).toHaveBeenLastCalledWith({
      name: "Sina",
      password: "12345678",
    });
  });

  test("a guest: the same, in Persian too", async () => {
    show(
      <GuestJoinScreen
        invite={{
          email: "sina@example.com",
          table: sampleTables("fa")[0]!,
          invitedBy: "شیرین",
        }}
        onJoin={taken}
      />,
      "fa",
    );
    const box = screen.getByLabelText("نام شما");
    await userEvent.type(box, "شیرین");
    await userEvent.click(screen.getByRole("button", { name: "نشستن سر میز" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "این نام را کس دیگری برداشته است.",
    );
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(box);
    expect(result()).toBe("");
  });

  test("another refusal stays under the button", async () => {
    show(
      <SignUpScreen
        invite={{ email: "sina@example.com", invitedBy: "Shirin" }}
        onCreate={async () => {
          throw new ApiRefusal("rate_limited");
        }}
      />,
    );
    await type("Your name", "Sina");
    await type("Password", "12345678");
    await press("Create account");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(result()).not.toBe("");
  });
});

describe("a link that does not work", () => {
  test("a reset link offers a new one", () => {
    show(<BadLinkScreen kind="reset" />);
    expect(
      screen.getByText("It may be incomplete, too old, or used before."),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Send a new link" })
        .getAttribute("href"),
    ).toBe("/forgot-password");
  });

  test("an invite and a guest link say whom to ask", () => {
    const { unmount } = show(<BadLinkScreen kind="signup" />);
    expect(
      screen.getByText(/Ask the person who invited you to send a new invite/),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Send a new link" })).toBeNull();
    unmount();

    show(<BadLinkScreen kind="guest" />);
    expect(
      screen.getByText("Ask the host of the table to invite you again."),
    ).toBeTruthy();
  });
});

describe("the site cannot be reached", () => {
  test("says so, and says after a try that there is still no answer", async () => {
    const onRetry = vi.fn();
    show(<ServerDownScreen onRetry={onRetry} />);
    expect(result()).toBe("");
    await press("Try again");
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(result()).toBe("Still no answer. Wait a little and try again.");
  });
});

describe("join a table as a guest", () => {
  const invite = {
    email: "sina@example.com",
    table: sampleTables("en")[0]!,
    invitedBy: "Shirin",
  };

  test("a table with less shuffle says so in its terms", () => {
    const light = {
      ...invite,
      table: { ...invite.table, options: { shuffle: "light" } },
    };
    show(<GuestJoinScreen invite={light} onJoin={async () => {}} />);
    expect(
      screen.getByText(
        "Match to 7 points · Stake €20 a player · Light shuffle · Voice",
      ),
    ).toBeTruthy();
  });

  test("a Shelem table with rules of its own says so in its terms", () => {
    const shelemTable = sampleTables("en").find(
      (table) => table.game === "shelem",
    )!;
    const own = {
      ...invite,
      table: {
        ...shelemTable,
        options: { strictMode: true, triplePenalty: false },
      },
    };
    show(<GuestJoinScreen invite={own} onJoin={async () => {}} />);
    expect(
      screen.getByText(
        /· Made bid: only the bid · Failed bid: double at most( · Voice)?$/,
      ),
    ).toBeTruthy();
  });

  test("says which table, and asks only for a name", async () => {
    const onJoin = vi.fn(async () => {});
    show(<GuestJoinScreen invite={invite} onJoin={onJoin} />);
    expect(
      screen.getByText("Shirin invited you to a game of Hokm"),
    ).toBeTruthy();
    expect(screen.getByText("Friday night Hokm · Host: Shirin")).toBeTruthy();
    expect(
      screen.getByText("Match to 7 points · Stake €20 a player · Voice"),
    ).toBeTruthy();
    expect(screen.queryByText(/shuffle/i)).toBeNull();
    expect(
      (screen.getByLabelText("Email address") as HTMLInputElement).readOnly,
    ).toBe(true);
    expect(screen.queryByLabelText("Password")).toBeNull();

    await press("Sit down at the table");
    expect(result()).toBe("Please enter a name.");
    await type("Your name", "Sina");
    await press("Sit down at the table");
    expect(onJoin).toHaveBeenCalledExactlyOnceWith("Sina");
  });
});
