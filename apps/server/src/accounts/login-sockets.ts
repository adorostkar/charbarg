import type { UserRow } from "../db/schema.ts";
import { hashToken } from "../util/secrets.ts";

interface OpenSocket {
  tokenHash: string;
  user: UserRow;
  close: () => void;
}

/**
 * The open sockets of the server, each with the login it came in with.
 *
 * A socket reads its login once, when it opens. So when a login ends
 * (a log out, a new password, a guest whose table closed), the code that
 * ends it must also close its sockets. It does that here, right after
 * the change is saved. Without this, a socket would go on getting the
 * cards of a seat, and playing and chatting for its person.
 */
export class LoginSockets {
  #open = new Set<OpenSocket>();

  /** Keep a socket from now on. The answer takes it away again. */
  add(token: string, user: UserRow, close: () => void): () => void {
    const socket = { tokenHash: hashToken(token), user, close };
    this.#open.add(socket);
    return () => this.#open.delete(socket);
  }

  /** One device was logged out. */
  endSession(token: string): void {
    const tokenHash = hashToken(token);
    this.#end((socket) => socket.tokenHash === tokenHash);
  }

  /** A person was logged out everywhere. */
  endUser(userId: string): void {
    this.#end((socket) => socket.user.id === userId);
  }

  /** A person was logged out everywhere but at one device. */
  endOthers(userId: string, keepToken: string): void {
    const keep = hashToken(keepToken);
    this.#end(
      (socket) => socket.user.id === userId && socket.tokenHash !== keep,
    );
  }

  /** The guests of a table were logged out: the table closed. */
  endGuestsOf(tableId: string): void {
    this.#end(
      ({ user }) => user.role === "guest" && user.guest_table_id === tableId,
    );
  }

  #end(which: (socket: OpenSocket) => boolean): void {
    for (const socket of [...this.#open]) {
      if (!which(socket)) continue;
      this.#open.delete(socket);
      socket.close();
    }
  }
}
