import type {
  LobbyTablesMessage,
  TableServerMessage,
} from "@charbarg/protocol";
import type { UserRow } from "../db/schema.ts";

/**
 * One open WebSocket to a table, as the table sees it. The table does
 * not know about sockets: it only sends messages and closes.
 */
export interface Connection {
  /** The person at the other end. */
  readonly user: UserRow;
  send(message: TableServerMessage): void;
  /** Close the socket with one of the `CLOSE_CODES`. */
  close(code: number): void;
}

/**
 * One open WebSocket to the lobby, as the lobby sees it. The server
 * only sends on it. The lobby sends the list of tables.
 */
export interface LobbyConnection {
  readonly user: UserRow;
  send(message: LobbyTablesMessage): void;
}
