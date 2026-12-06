import {
  fillPath,
  type InvitedMessage,
  LobbyServerMessage,
  type LobbyTablesMessage,
  SOCKETS,
  type TableClientMessage,
  TableServerMessage,
} from "@charbarg/protocol";
import { WebSocket } from "ws";
import type { z } from "zod";
import type { Client } from "./server.ts";

/**
 * One real WebSocket, as a browser would open it. It keeps every message
 * it gets: as the raw text, to search for things that must not be there,
 * and checked against the protocol.
 */
class RecordingSocket<Message extends { type: string }> {
  /** The text of every message that arrived, in order. */
  readonly raw: string[] = [];
  /** The same messages, checked against the protocol. */
  readonly messages: Message[] = [];
  /** The close code, once the socket is closed. -1 if it never opened. */
  readonly closed: Promise<number>;
  /** Why the connection was refused, if it was. */
  refusal: string | null = null;
  readonly #socket: WebSocket;
  #waiting: (() => void)[] = [];

  /**
   * `aside` may take a message for itself. Such a message is not kept
   * in `messages`. Its text is in `raw`.
   */
  constructor(
    url: string,
    schema: z.ZodType<Message>,
    browser: Client | null,
    headers: Record<string, string> = {},
    aside: (message: Message) => boolean = () => false,
  ) {
    // The header "x-test-no-pong" is not sent. It makes this client act
    // like a browser that is gone: it does not answer the server's pings.
    const { "x-test-no-pong": silent, ...sent } = headers;
    headers = sent;
    this.#socket = new WebSocket(url.replace(/^http/, "ws"), {
      autoPong: silent === undefined,
      headers: {
        ...(browser?.cookie ? { cookie: browser.cookie } : {}),
        ...headers,
      },
    });
    this.#socket.on("message", (data) => {
      const text = String(data);
      this.raw.push(text);
      // A message that the protocol does not know fails the test here.
      const message = schema.parse(JSON.parse(text));
      if (!aside(message)) this.messages.push(message);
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
  async waitFor<T extends Message>(
    fits: (message: Message) => message is T,
    timeoutMs?: number,
  ): Promise<T>;
  async waitFor(
    fits: (message: Message) => boolean,
    timeoutMs?: number,
  ): Promise<Message>;
  async waitFor(
    fits: (message: Message) => boolean,
    timeoutMs = 5000,
  ): Promise<Message> {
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

  /**
   * Like `waitFor`, but only for messages that arrive from now on. Use it
   * after doing something, when an older message would fit as well.
   */
  waitForNew<T extends Message>(
    fits: (message: Message) => message is T,
    timeoutMs?: number,
  ): Promise<T>;
  waitForNew(
    fits: (message: Message) => boolean,
    timeoutMs?: number,
  ): Promise<Message>;
  waitForNew(
    fits: (message: Message) => boolean,
    timeoutMs?: number,
  ): Promise<Message> {
    const from = this.messages.length;
    return this.waitFor(
      (message) => this.messages.indexOf(message) >= from && fits(message),
      timeoutMs,
    );
  }

  /** The newest message of one type, or `undefined`. */
  last<K extends Message["type"]>(
    type: K,
  ): Extract<Message, { type: K }> | undefined {
    return this.messages.findLast((message) => message.type === type) as
      Extract<Message, { type: K }> | undefined;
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

/** A real WebSocket to one table. */
export class TableSocket extends RecordingSocket<TableServerMessage> {
  constructor(
    address: string,
    tableId: string,
    browser: Client | null,
    headers: Record<string, string> = {},
  ) {
    super(
      address + fillPath(SOCKETS.table, { tableId }),
      TableServerMessage,
      browser,
      headers,
    );
  }
}

/**
 * A real WebSocket to the lobby. `messages` holds the lists of tables.
 * The notes for the person are kept apart, in `notes`.
 */
export class LobbySocket extends RecordingSocket<LobbyTablesMessage> {
  /** The notes that someone invited this person to a table, in order. */
  readonly notes: InvitedMessage[];

  constructor(
    address: string,
    browser: Client | null,
    headers: Record<string, string> = {},
  ) {
    const notes: InvitedMessage[] = [];
    super(
      address + SOCKETS.lobby,
      // Checked against all that the lobby socket may send.
      LobbyServerMessage as z.ZodType<LobbyTablesMessage>,
      browser,
      headers,
      (message: LobbyServerMessage) => {
        if (message.type !== "invited") return false;
        notes.push(message);
        return true;
      },
    );
    this.notes = notes;
  }

  /** The names of the tables in the newest list, sorted. */
  names(): string[] {
    return (this.messages.at(-1)?.tables ?? [])
      .map((table) => table.name)
      .sort();
  }
}
