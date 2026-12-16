import {
  API,
  type Me,
  type PreferenceChanges,
  type SiteInfo,
} from "@charbarg/protocol";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { call, failureCode, onLoggedOut } from "../api/client.ts";
import { hasChosenLang, useI18n } from "../i18n/I18n.tsx";

/**
 * Who uses this browser.
 * - `loading`: the server was asked and has not answered yet.
 * - `out`: nobody is signed in.
 * - `in`: a person is signed in. `site` is what every signed-in person may
 *   know about the site: the currency and the games.
 * - `down`: the server could not be reached.
 */
export type SessionState =
  | { status: "loading" }
  | { status: "out" }
  | { status: "in"; me: Me; site: SiteInfo }
  | { status: "down" };

export interface Session {
  state: SessionState;
  /** Sign in. Throws the refusal of the server. */
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Take a person the server just signed in: after sign-up, or as a guest. */
  enter: (me: Me) => Promise<void>;
  /** Ask the server again who I am and what the site is. */
  reload: () => Promise<void>;
  /**
   * Change one or both of my switches (sounds, auto-play). The change
   * shows at once in `state`. If the server refuses it or cannot be
   * reached, the old value is back and the failure is thrown, so the
   * page never keeps a value the account does not have.
   */
  setPreferences: (changes: PreferenceChanges) => Promise<void>;
}

/** A change of my switches that the server has not answered yet. */
interface WaitingChange {
  id: number;
  changes: PreferenceChanges;
}

const SessionContext = createContext<Session | null>(null);

/**
 * Keeps who is signed in, for everything inside it.
 *
 * The language follows the account: at sign-in the page takes the
 * language of the account, unless the person chose one in this browser.
 * A language chosen while signed in is saved to the account.
 */
/** Ask the server who uses this browser. */
async function askServer(): Promise<SessionState> {
  try {
    const { user } = await call(API.getSession, null);
    if (!user) return { status: "out" };
    return { status: "in", me: user, site: await call(API.getSite, null) };
  } catch (error) {
    return failureCode(error) === "unauthorized"
      ? { status: "out" }
      : { status: "down" };
  }
}

export function SessionProvider(props: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const { lang, setLang } = useI18n();

  const take = useCallback(
    (next: SessionState) => {
      if (next.status === "in" && !hasChosenLang()) setLang(next.me.locale);
      setState(next);
    },
    [setLang],
  );

  const enter = useCallback(
    async (me: Me) => {
      take({ status: "in", me, site: await call(API.getSite, null) });
    },
    [take],
  );

  const reload = useCallback(async () => take(await askServer()), [take]);

  useEffect(() => {
    let stale = false;
    void askServer().then((next) => {
      if (!stale) take(next);
    });
    return () => {
      stale = true;
    };
  }, [take]);

  // The login can end at any time: it ran out, or the password changed.
  useEffect(() => onLoggedOut(() => setState({ status: "out" })), []);

  // A language chosen while signed in goes to the account.
  const me = state.status === "in" ? state.me : null;
  useEffect(() => {
    if (!me || me.locale === lang) return;
    let stale = false;
    call(API.updateMe, { locale: lang }).then(
      ({ user }) => {
        if (stale) return;
        setState((old) => (old.status === "in" ? { ...old, me: user } : old));
      },
      () => {
        // The page keeps the language. The account gets it at the next change.
      },
    );
    return () => {
      stale = true;
    };
  }, [me, lang]);

  // My switches. A change waits in `waiting` until the server answers:
  // while it waits it shows, on top of what the account has. The saves
  // go out one after the other, so their answers come in order.
  const [waiting, setWaiting] = useState<readonly WaitingChange[]>([]);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const changeCount = useRef(0);
  const setPreferences = useCallback(async (changes: PreferenceChanges) => {
    const id = changeCount.current++;
    setWaiting((old) => [...old, { id, changes }]);
    const save = saves.current.then(() =>
      call(API.updateMe, { preferences: changes }),
    );
    saves.current = save.catch(() => {});
    try {
      const { user } = await save;
      setState((old) => (old.status === "in" ? { ...old, me: user } : old));
    } finally {
      // Saved: the account has it now. Failed: the old value shows again.
      setWaiting((old) => old.filter((one) => one.id !== id));
    }
  }, []);
  const shown = useMemo<SessionState>(() => {
    if (state.status !== "in" || waiting.length === 0) return state;
    const preferences = Object.assign(
      {},
      state.me.preferences,
      ...waiting.map((one) => one.changes),
    );
    return { ...state, me: { ...state.me, preferences } };
  }, [state, waiting]);

  const session = useMemo<Session>(
    () => ({
      state: shown,
      signIn: async (email, password) => {
        const { user } = await call(API.login, { email, password });
        await enter(user);
      },
      signOut: async () => {
        try {
          await call(API.logout, null);
        } finally {
          setState({ status: "out" });
        }
      },
      enter,
      reload,
      setPreferences,
    }),
    [shown, enter, reload, setPreferences],
  );

  return (
    <SessionContext.Provider value={session}>
      {props.children}
    </SessionContext.Provider>
  );
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession needs a SessionProvider above it");
  return session;
}

/** The person who is signed in. Only for pages behind the sign-in. */
export function useMe(): { me: Me; site: SiteInfo } {
  const { state } = useSession();
  if (state.status !== "in") throw new Error("nobody is signed in");
  return state;
}
