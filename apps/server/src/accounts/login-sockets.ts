import type { InvitedMessage } from "@charbarg/protocol";
import type { UserRow } from "../db/schema.ts";
import { hashToken } from "../util/secrets.ts";

/**
 * A note for one person. It goes to every socket the person has open,
 * whatever the socket is open for.
 */
export type PersonMessage = InvitedMessage;

interface OpenSocket {
  tokenHash: string;
  user: UserRow;
  close: () => void;
  tell: (message: PersonMessage) => void;
}

/**
 * The open sockets of the server, each with the login it came in with.
 *
 * A socket reads its login once, when it opens. So when a login ends
 * (a log out, a new password, a guest whose table closed), the code that
 * ends it must also close its sockets. It does that here, right after
 * the change is saved. Without this, a socket would go on getting the
 * cards of a seat, and playing and chatting for its person.
 *
 * The list also says who is on the site right now: a person with an
 * open socket. And it reaches such a person with a note, at the lobby
 * or at a table.
 */
export class LoginSockets {
  #open = new Set<OpenSocket>();

  /** Keep a socket from now on. The answer takes it away again. */
  add(
    token: string,
    user: UserRow,
    close: () => void,
    tell: (message: PersonMessage) => void = () => {},
  ): () => void {
    const socket = { tokenHash: hashToken(token), user, close, tell };
    this.#open.add(socket);
    return () => this.#open.delete(socket);
  }

  /** Is this person on the site now? They have a socket open. */
  online(userId: string): boolean {
    for (const socket of this.#open) {
      if (socket.user.id === userId) return true;
    }
    return false;
  }

  /** Send a note to every open socket of a person. */
  tell(userId: string, message: PersonMessage): void {
    for (const socket of this.#open) {
      if (socket.user.id === userId) socket.tell(message);
    }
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
