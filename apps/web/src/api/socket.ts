import { CLOSE_CODES } from "@charbarg/protocol";

/**
 * What a live connection does now:
 * - `connecting`: the first try.
 * - `open`: messages come in.
 * - `lost`: the connection broke, or could not be made. It tries again.
 * - `closed`: the server ended it for good. `EndReason` says why.
 */
export type SocketStatus = "connecting" | "open" | "lost" | "closed";

/** Why the server ended a connection for good. These are error codes. */
export type EndReason =
  "unauthorized" | "forbidden" | "not_found" | "table_closed";

const END_REASONS: Record<number, EndReason> = {
  [CLOSE_CODES.unauthorized]: "unauthorized",
  [CLOSE_CODES.forbidden]: "forbidden",
  [CLOSE_CODES.notFound]: "not_found",
  [CLOSE_CODES.tableClosed]: "table_closed",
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
 * It waits a little longer before each new try. It tries at once when
 * the browser is online again or the person comes back to the page.
 * When the server ends the connection for good (not signed in, no such
 * table, the table closed), it stops and says why.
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
    window.addEventListener("online", this.retryNow);
    document.addEventListener("visibilitychange", this.retryNow);
    this.connect();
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
      this.tries = 0;
      this.setStatus("open");
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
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

  /** Send a message. `false` when the connection is not open now. */
  send(message: Out): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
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
