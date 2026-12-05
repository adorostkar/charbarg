import { CLOSE_CODES } from "@charbarg/protocol";

/**
 * What a live connection does now:
 * - `connecting`: the first try.
 * - `open`: messages come in.
 * - `lost`: the connection broke, or could not be made. It tries again.
 * - `closed`: the server ended it for good. `EndReason` says why.
 *   Nothing is tried again by itself. After `replaced` the person can
 *   ask for it: see `reopen`.
 */
export type SocketStatus = "connecting" | "open" | "lost" | "closed";

/**
 * Why the server ended a connection for good. All but `replaced` are
 * error codes. `replaced`: this person has the same thing open in too
 * many tabs or on too many devices, and the server closed this page,
 * the oldest. Another try by itself would close one of the others, and
 * that one would try again: the pages would close each other in turns.
 */
export type EndReason =
  "unauthorized" | "forbidden" | "not_found" | "table_closed" | "replaced";

const END_REASONS: Record<number, EndReason> = {
  [CLOSE_CODES.unauthorized]: "unauthorized",
  [CLOSE_CODES.forbidden]: "forbidden",
  [CLOSE_CODES.notFound]: "not_found",
  [CLOSE_CODES.tableClosed]: "table_closed",
  [CLOSE_CODES.replaced]: "replaced",
};

/** The waits before a new try, in milliseconds. The last one repeats. */
export const RETRY_WAITS_MS = [500, 1000, 2000, 4000, 8000];
/**
 * The wait after the server closed the connection for too many messages.
 * The server counts messages over ten seconds.
 */
export const RATE_LIMIT_WAIT_MS = 10_000;

/** The address of a socket of this site, from its path. */
export function socketUrl(path: string): string {
  const url = new URL(path, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

/**
 * A WebSocket to the server that makes itself again when it breaks.
 *
 * It waits a little longer before each new try, until the server sends
 * a message again. A server that is full accepts a socket and closes it
 * at once ("try again later"), so an open socket alone does not count.
 * It tries at once when the browser is online again or the person comes
 * back to the page.
 * When the server ends the connection for good (not signed in, no such
 * table, the table closed, open in too many other tabs), it stops and
 * says why.
 *
 * The first connection is made a moment after `new`, not in it. A
 * socket that is made and closed in one go (React does that with every
 * effect while the app is developed) never reaches the server, so it
 * takes no place of this person there.
 */
export class LiveSocket<In, Out = never> {
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private status: SocketStatus = "connecting";
  private readonly options: {
    path: string;
    /** Check a message. `null` for one with an unknown shape: it is dropped. */
    parse: (json: unknown) => In | null;
    onMessage: (message: In) => void;
    onStatus: (status: SocketStatus, reason: EndReason | null) => void;
  };

  constructor(options: LiveSocket<In, Out>["options"]) {
    this.options = options;
    this.startListening();
    this.connectSoon();
  }

  private connectSoon(): void {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.connect();
    }, 0);
  }

  private setStatus(status: SocketStatus, reason: EndReason | null = null) {
    this.status = status;
    this.options.onStatus(status, reason);
  }

  private connect(): void {
    const socket = new WebSocket(socketUrl(this.options.path));
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.setStatus("open");
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      // The server talks: the next break starts with the short wait.
      this.tries = 0;
      let json: unknown;
      try {
        json = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const message = this.options.parse(json);
      if (message !== null) this.options.onMessage(message);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      const reason = END_REASONS[event.code];
      if (reason) {
        this.stopListening();
        this.setStatus("closed", reason);
        return;
      }
      const wait =
        event.code === CLOSE_CODES.rateLimited
          ? RATE_LIMIT_WAIT_MS
          : RETRY_WAITS_MS[Math.min(this.tries, RETRY_WAITS_MS.length - 1)]!;
      this.tries += 1;
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.connect();
      }, wait);
      this.setStatus("lost");
    };
  }

  /** Do not wait for the next try: make the connection again now. */
  retryNow = (): void => {
    if (this.status !== "lost" || this.timer === undefined) return;
    if (document.visibilityState === "hidden") return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.connect();
  };

  /**
   * Connect again after the server closed this page as `replaced`. Only
   * for a person who asks for it: the server then closes the oldest of
   * the other pages.
   */
  reopen(): void {
    if (this.status !== "closed" || this.socket !== null) return;
    this.tries = 0;
    this.startListening();
    this.setStatus("connecting");
    this.connect();
  }

  /** Send a message. `false` when the connection is not open now. */
  send(message: Out): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private startListening(): void {
    window.addEventListener("online", this.retryNow);
    document.addEventListener("visibilitychange", this.retryNow);
  }

  private stopListening(): void {
    window.removeEventListener("online", this.retryNow);
    document.removeEventListener("visibilitychange", this.retryNow);
  }

  /** End the connection. Nothing is told after this. */
  close(): void {
    this.stopListening();
    clearTimeout(this.timer);
    this.timer = undefined;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }
}
