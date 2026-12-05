import {
  fillPath,
  SOCKETS,
  type TableClientMessage,
  TableServerMessage,
} from "@charbarg/protocol";
import { WebSocket } from "ws";
import type { Client } from "./server.ts";

/**
 * One real WebSocket to a table, as a browser would open it. It keeps
 * every message it gets: as the raw text, to search for things that must
 * not be there, and checked against the protocol.
 */
export class TableSocket {
  /** The text of every message that arrived, in order. */
  readonly raw: string[] = [];
  /** The same messages, checked against the protocol. */
  readonly messages: TableServerMessage[] = [];
  /** The close code, once the socket is closed. -1 if it never opened. */
  readonly closed: Promise<number>;
  /** Why the connection was refused, if it was. */
  refusal: string | null = null;
  readonly #socket: WebSocket;
  #waiting: (() => void)[] = [];

  constructor(
    address: string,
    tableId: string,
    browser: Client | null,
    headers: Record<string, string> = {},
  ) {
    this.#socket = new WebSocket(
      address.replace(/^http/, "ws") + fillPath(SOCKETS.table, { tableId }),
      {
        headers: {
          ...(browser?.cookie ? { cookie: browser.cookie } : {}),
          ...headers,
        },
      },
    );
    this.#socket.on("message", (data) => {
      const text = String(data);
      this.raw.push(text);
      // A message that the protocol does not know fails the test here.
      this.messages.push(TableServerMessage.parse(JSON.parse(text)));
      for (const wake of this.#waiting.splice(0)) wake();
    });
    this.closed = new Promise((resolve) => {
      this.#socket.on("close", (code) => {
        resolve(code);
        for (const wake of this.#waiting.splice(0)) wake();
      });
      // A refused connection ends with an error and no close code.
      this.#socket.on("error", (error) => {
        this.refusal = error.message;
        resolve(-1);
      });
    });
  }

  /** Wait for the first message that fits, among those that came and will come. */
  async waitFor<T extends TableServerMessage>(
    fits: (message: TableServerMessage) => message is T,
    timeoutMs?: number,
  ): Promise<T>;
  async waitFor(
    fits: (message: TableServerMessage) => boolean,
    timeoutMs?: number,
  ): Promise<TableServerMessage>;
  async waitFor(
    fits: (message: TableServerMessage) => boolean,
    timeoutMs = 5000,
  ): Promise<TableServerMessage> {
    const deadline = Date.now() + timeoutMs;
    let checked = 0;
    for (;;) {
      for (; checked < this.messages.length; checked++) {
        const message = this.messages[checked]!;
        if (fits(message)) return message;
      }
      const left = deadline - Date.now();
      if (left <= 0) {
        throw new Error(
          `No such message came. Got: ${this.messages.map((m) => m.type).join(", ") || "nothing"}`,
        );
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.#waiting.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** The newest message of one type, or `undefined`. */
  last<K extends TableServerMessage["type"]>(
    type: K,
  ): Extract<TableServerMessage, { type: K }> | undefined {
    return this.messages.findLast((message) => message.type === type) as
      Extract<TableServerMessage, { type: K }> | undefined;
  }

  send(message: TableClientMessage | Record<string, unknown> | string): void {
    this.#socket.send(
      typeof message === "string" ? message : JSON.stringify(message),
    );
  }

  /** Close from this side, and wait until it is closed. */
  async close(): Promise<void> {
    this.#socket.close();
    await this.closed;
  }
}
