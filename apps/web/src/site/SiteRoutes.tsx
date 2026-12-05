import { WEB_PATHS } from "@charbarg/protocol";
import { Navigate, Route, Routes } from "react-router";
import { GalleryPage } from "../gallery/GalleryPage.tsx";
import {
  FORGOT_PASSWORD_PATH,
  SIGN_IN_PATH,
} from "../screens/auth/AuthLayout.tsx";
import { ACCOUNT_PATH } from "../screens/account/AccountScreen.tsx";
import { DEBTS_PATH } from "../screens/debts/DebtsScreen.tsx";
import { ADMIN_PATH } from "../screens/shell/SiteShell.tsx";
import { SessionProvider } from "../session/Session.tsx";
import {
  ForgotPasswordPage,
  GuestPage,
  JoinPage,
  ResetPasswordPage,
  SignInPage,
} from "./gettingIn.tsx";
import { AdminOnly, SignedIn, SignedOut } from "./guards.tsx";
import {
  AccountPage,
  AdminPage,
  DebtsPage,
  LobbyPage,
  StatsPage,
  TablePage,
} from "./pages.tsx";

/**
 * The pages of the real site, wired to the server.
 *
 * The pages that links in emails point to have their paths from the
 * protocol (`WEB_PATHS`), so the server and the web app agree on them.
 */
function ServerRoutes() {
  return (
    <SessionProvider>
      <Routes>
        {/* Getting in. */}
        <Route
          path={SIGN_IN_PATH}
          element={
            <SignedOut>
              <SignInPage />
            </SignedOut>
          }
        />
        <Route
          path={FORGOT_PASSWORD_PATH}
          element={
            <SignedOut>
              <ForgotPasswordPage />
            </SignedOut>
          }
        />
        <Route path={WEB_PATHS.resetPassword} element={<ResetPasswordPage />} />
        <Route path={WEB_PATHS.signUp} element={<JoinPage />} />
        <Route path={WEB_PATHS.guest} element={<GuestPage />} />

        {/* Behind the sign-in. */}
        <Route element={<SignedIn />}>
          <Route path="/" element={<LobbyPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path={DEBTS_PATH} element={<DebtsPage />} />
          <Route path={ACCOUNT_PATH} element={<AccountPage />} />
          <Route path={WEB_PATHS.table} element={<TablePage />} />
          <Route
            path={ADMIN_PATH}
            element={
              <AdminOnly>
                <AdminPage />
              </AdminOnly>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </SessionProvider>
  );
}

/** All pages but the sample pages. */
export function SiteRoutes() {
  return (
    <Routes>
      {/* A tool for review. It asks the server nothing. */}
      <Route path="/gallery" element={<GalleryPage />} />
      <Route path="*" element={<ServerRoutes />} />
    </Routes>
  );
}
