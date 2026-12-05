import {
  API,
  type GuestCheckResponse,
  type InviteCheckResponse,
  type ResetCheckResponse,
} from "@charbarg/protocol";
import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { call, failureCode } from "../api/client.ts";
import { errorKey } from "../api/errorText.ts";
import { useLoad, type Loaded } from "../api/useLoad.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { SIGN_IN_PATH } from "../screens/auth/AuthLayout.tsx";
import { BadLinkScreen } from "../screens/auth/BadLinkScreen.tsx";
import {
  ForgotPasswordScreen,
  LinkSentScreen,
} from "../screens/auth/ForgotPasswordScreen.tsx";
import { GuestJoinScreen } from "../screens/auth/GuestJoinScreen.tsx";
import { NewPasswordScreen } from "../screens/auth/NewPasswordScreen.tsx";
import { ServerDownScreen } from "../screens/auth/ServerDownScreen.tsx";
import { SignInScreen } from "../screens/auth/SignInScreen.tsx";
import { SignUpScreen } from "../screens/auth/SignUpScreen.tsx";
import { saveGuestEmail } from "../session/guestEmail.ts";
import { useSession } from "../session/Session.tsx";
import { useToast } from "../ui/Toast.tsx";
import { homeOf } from "./guards.tsx";

/*
 * The pages for getting in, wired to the server.
 * Each one gives a screen of src/screens/auth its data and its callbacks.
 */

/** News the sign-in page shows once, passed along with the move to it. */
interface SignInState {
  /** A new password was just saved. */
  saved?: boolean;
}

export function SignInPage() {
  const { signIn } = useSession();
  const location = useLocation();
  const saved = (location.state as SignInState | null)?.saved === true;
  // After the sign-in, the guard of this page sends the person on.
  return <SignInScreen saved={saved} onSignIn={signIn} />;
}

export function ForgotPasswordPage() {
  const location = useLocation();
  const typed = (location.state as { email?: unknown } | null)?.email;
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (sentTo !== null) return <LinkSentScreen email={sentTo} />;
  return (
    <ForgotPasswordScreen
      email={typeof typed === "string" ? typed : undefined}
      onSend={async (email) => {
        await call(API.forgotPassword, { email });
        setSentTo(email);
      }}
    />
  );
}

/**
 * What to show while a link from an email is checked, or when it does
 * not work. `null` means: the link is good, show the form.
 */
function linkProblem(
  kind: "signup" | "reset" | "guest",
  check: Loaded<unknown>,
  retry: () => void,
): React.ReactNode | null {
  if (check.status === "loading") return <></>;
  if (check.status === "ok") return null;
  if (check.code === "network") return <ServerDownScreen onRetry={retry} />;
  // Too many tries has its own text. Every other refusal is a bad link.
  return (
    <BadLinkScreen
      kind={kind}
      reason={check.code === "rate_limited" ? errorKey(check.code) : undefined}
    />
  );
}

/** Set a new password from the link of a reset email. */
export function ResetPasswordPage() {
  const { token = "" } = useParams();
  const { reload } = useSession();
  const navigate = useNavigate();
  const check = useLoad<ResetCheckResponse>(
    () => call(API.checkPasswordReset, { token }),
    token,
  );
  // The link can also stop working between the check and the save.
  const [badLink, setBadLink] = useState(false);
  if (badLink) return <BadLinkScreen kind="reset" />;
  const problem = linkProblem("reset", check.state, check.reload);
  if (problem) return problem;
  if (check.state.status !== "ok") return null;

  return (
    <NewPasswordScreen
      email={check.state.data.email}
      onSave={async (password) => {
        try {
          await call(API.resetPassword, { token, password });
        } catch (error) {
          const code = failureCode(error);
          if (code === "invalid_token" || code === "bad_request") {
            return setBadLink(true);
          }
          throw error;
        }
        // A new password ends every login of the account, this one too.
        await reload();
        const state: SignInState = { saved: true };
        navigate(SIGN_IN_PATH, { replace: true, state });
      }}
    />
  );
}

/** Sign up from the link of an invite email. */
export function JoinPage() {
  const { token = "" } = useParams();
  const { lang, t } = useI18n();
  const { enter } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const check = useLoad<InviteCheckResponse>(
    () => call(API.checkInvite, { token }),
    token,
  );
  // Once the account is made the link is used up. Do not check it again.
  const [done, setDone] = useState(false);
  const problem = done
    ? null
    : linkProblem("signup", check.state, check.reload);
  if (problem) return problem;
  if (check.state.status !== "ok") return null;

  return (
    <SignUpScreen
      invite={check.state.data}
      onCreate={async ({ name, password }) => {
        const { user } = await call(API.signUp, {
          token,
          name,
          password,
          locale: lang,
        });
        setDone(true);
        await enter(user);
        toast(t("a_welcome"));
        navigate(homeOf(user), { replace: true });
      }}
    />
  );
}

/** Come in as a guest from the link of a table invite. */
export function GuestPage() {
  const { token = "" } = useParams();
  const { lang } = useI18n();
  const { enter } = useSession();
  const navigate = useNavigate();
  const check = useLoad<GuestCheckResponse>(
    () => call(API.checkGuestInvite, { token }),
    token,
  );
  const [done, setDone] = useState(false);
  const problem = done ? null : linkProblem("guest", check.state, check.reload);
  if (problem) return problem;
  if (check.state.status !== "ok") return null;

  const invite = check.state.data;
  return (
    <GuestJoinScreen
      invite={invite}
      onJoin={async (name) => {
        const { user } = await call(API.joinAsGuest, {
          token,
          name,
          locale: lang,
        });
        // The table says later where the result of the guest is kept.
        saveGuestEmail(user.id, invite.email);
        setDone(true);
        await enter(user);
        navigate(homeOf(user), { replace: true });
      }}
    />
  );
}
