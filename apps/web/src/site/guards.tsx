import type { Me } from "@charbarg/protocol";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { CurrencyScope } from "../i18n/I18n.tsx";
import { SIGN_IN_PATH } from "../screens/auth/AuthLayout.tsx";
import { BadLinkScreen } from "../screens/auth/BadLinkScreen.tsx";
import { ServerDownScreen } from "../screens/auth/ServerDownScreen.tsx";
import { tablePath } from "../screens/lobby/LobbyScreen.tsx";
import { useSession } from "../session/Session.tsx";
import { InvitedNotes } from "./InvitedNotes.tsx";

/** Where a person lands after getting in. A guest has only one table. */
export function homeOf(me: Me): string {
  return me.role === "guest" && me.guestTableId
    ? tablePath({ id: me.guestTableId })
    : "/";
}

/** The page a person wanted before they were sent to sign in. */
interface FromState {
  from?: string;
}

/**
 * Everything behind the sign-in. A person who is not signed in lands on
 * the sign-in page, and comes back here after it. A guest sees only
 * their table.
 */
export function SignedIn() {
  const { state, reload } = useSession();
  const location = useLocation();
  if (state.status === "loading") return null;
  if (state.status === "down") {
    return <ServerDownScreen onRetry={() => void reload()} />;
  }
  if (state.status === "out") {
    const from = location.pathname + location.search;
    return (
      <Navigate
        to={SIGN_IN_PATH}
        replace
        state={{ from } satisfies FromState}
      />
    );
  }
  const { me, site } = state;
  if (me.role === "guest") {
    // The table of a guest was closed: there is nothing left to see.
    if (!me.guestTableId)
      return <BadLinkScreen kind="guest" reason="tb_gone" />;
    const home = homeOf(me);
    if (location.pathname !== home) return <Navigate to={home} replace />;
  }
  return (
    <CurrencyScope currency={site.currency}>
      <Outlet />
      {/* An invite to a table shows over whatever page is open. Only a
        member can be invited. */}
      {me.role !== "guest" && <InvitedNotes />}
    </CurrencyScope>
  );
}

/** A page only for people who are not signed in, such as the sign-in page. */
export function SignedOut(props: { children: ReactNode }) {
  const { state, reload } = useSession();
  const location = useLocation();
  if (state.status === "loading") return null;
  if (state.status === "down") {
    return <ServerDownScreen onRetry={() => void reload()} />;
  }
  if (state.status === "in") {
    const from = (location.state as FromState | null)?.from;
    const guest = state.me.role === "guest";
    return <Navigate to={!guest && from ? from : homeOf(state.me)} replace />;
  }
  return props.children;
}

/** A page only for the admin. Everyone else goes to the lobby. */
export function AdminOnly(props: { children: ReactNode }) {
  const { state } = useSession();
  if (state.status !== "in" || state.me.role !== "admin") {
    return <Navigate to="/" replace />;
  }
  return props.children;
}
