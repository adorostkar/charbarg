/**
 * A stand-in for the WebSocket of the browser, for tests. A test opens
 * it, sends it messages and drops it by hand.
 */
export class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  /** Every socket that was made, oldest first. */
  static all: FakeSocket[] = [];
  /** Called for each new socket. */
  static onCreate: ((socket: FakeSocket) => void) | null = null;

  readonly url: string;
  readyState = FakeSocket.CONNECTING;
  /** What the page sent, parsed. */
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
    FakeSocket.onCreate?.(this);
  }

  get path(): string {
    return new URL(this.url).pathname;
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  /** The page closes the socket. */
  close(): void {
    this.drop(1000);
  }

  /** The server accepts the connection. */
  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  /** The server sends a message. */
  message(json: unknown): void {
    this.onmessage?.({ data: JSON.stringify(json) });
  }

  /** The connection ends, with the close code of the server. */
  drop(code = 1006): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code });
  }

  /** The newest socket to a path that is not closed. */
  static to(path: string): FakeSocket | undefined {
    return FakeSocket.all.findLast(
      (socket) =>
        socket.path === path && socket.readyState !== FakeSocket.CLOSED,
    );
  }

  static reset(): void {
    FakeSocket.all = [];
    FakeSocket.onCreate = null;
  }
}
