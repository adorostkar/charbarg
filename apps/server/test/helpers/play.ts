import type { TableSocket } from "./socket.ts";

export type GameMessage = Extract<
  TableSocket["messages"][number],
  { type: "game" }
>;

const legalOf = (message: GameMessage): unknown[] =>
  (message.view as { legalActions: unknown[] }).legalActions;

export const isGame = (
  message: TableSocket["messages"][number],
): message is GameMessage => message.type === "game";

/** Every picture of the game that a socket got, in order. */
export const gamesOf = (socket: TableSocket): GameMessage[] =>
  socket.messages.filter(isGame);

/**
 * Play for a person over their socket: whenever their newest picture of
 * the game lists something they may do, send what `choose` picks. Stops
 * when the game is over, or when `until` says so. Returns how many
 * actions were sent.
 *
 * A socket may send 40 messages in ten seconds. A person never plays
 * that fast, but this loop does: it plays a whole match in a moment. So
 * it moves the clock of the server on now and then, with `advance`.
 */
export async function playFor(
  socket: TableSocket,
  advance: (ms: number) => void,
  choose: (view: never) => unknown,
  until: (message: GameMessage) => boolean = () => false,
): Promise<number> {
  let answered = -1;
  let sent = 0;
  for (;;) {
    const next = await socket.waitFor(
      (m) =>
        m.type === "gameOver" ||
        (m.type === "game" &&
          m.seq > answered &&
          (until(m) || legalOf(m).length > 0)),
      20_000,
    );
    if (next.type !== "game" || until(next)) return sent;
    // Only the newest picture counts: an older one may be out of date.
    const newest = socket.last("game")!;
    answered = newest.seq;
    if (legalOf(newest).length === 0) continue;
    socket.send({
      type: "action",
      id: `seq-${newest.seq}`,
      gameId: newest.gameId,
      seq: newest.seq,
      action: choose(newest.view as never),
    });
    sent += 1;
    if (sent % 30 === 0) advance(11_000);
  }
}

/**
 * Play hand after hand for a person over their socket, until `stop` is
 * called: whenever their newest picture of a game that is not over
 * lists something they may do, send what `choose` picks.
 */
export function playHands(
  socket: TableSocket,
  advance: (ms: number) => void,
  choose: (view: never) => unknown,
): { stop(): Promise<void>; sent(): number } {
  let stopped = false;
  let sent = 0;
  let answered = "";
  const loop = (async () => {
    while (!stopped) {
      const newest = socket.last("game");
      const key = newest ? `${newest.gameId}:${newest.seq}` : "";
      if (
        newest &&
        key !== answered &&
        socket.last("gameOver")?.gameId !== newest.gameId &&
        legalOf(newest).length > 0
      ) {
        answered = key;
        socket.send({
          type: "action",
          id: `a${sent}`,
          gameId: newest.gameId,
          seq: newest.seq,
          action: choose(newest.view as never),
        });
        sent += 1;
        if (sent % 30 === 0) advance(11_000);
      }
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  })();
  return {
    stop: async () => {
      stopped = true;
      await loop;
    },
    sent: () => sent,
  };
}
