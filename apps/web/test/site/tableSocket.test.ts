import type {
  ChatMessage,
  GameMessage,
  TableServerMessage,
} from "@charbarg/protocol";
import { describe, expect, test } from "vitest";
import { NO_TABLE, takeTableMessage } from "../../src/site/tableSocket.ts";
import { table } from "../support/fakeServer.ts";

const game = (gameId: string, seq: number): GameMessage => ({
  type: "game",
  gameId,
  seq,
  seatMap: [0, 1, 2, 3],
  players: [],
  timedOut: [],
  view: {},
  events: [],
  turn: [],
  now: 0,
});
const line = (id: string): ChatMessage => ({
  id,
  from: { id: "u1", name: "Omid" },
  text: id,
  at: 0,
});
/** The state after a list of messages. */
const after = (...messages: TableServerMessage[]) =>
  messages.reduce(takeTableMessage, NO_TABLE);

describe("what a message of the table socket changes", () => {
  test("the table and the newest step of the game", () => {
    const live = after(
      { type: "table", table: table() },
      game("g1", 0),
      game("g1", 1),
    );
    expect(live.table?.id).toBe("t9");
    expect(live.game?.seq).toBe(1);
  });

  test("a finished game stays with its end, until another game starts", () => {
    const over = {
      type: "gameOver",
      gameId: "g1",
      reason: "finished",
      result: null,
    } as const;
    const ended = after(game("g1", 9), over);
    expect(ended.game?.gameId).toBe("g1");
    expect(ended.over).toEqual(over);

    // After a new connection the server sends the last step again.
    expect(takeTableMessage(ended, game("g1", 9)).over).toEqual(over);
    const next = takeTableMessage(ended, game("g2", 0));
    expect(next.game?.gameId).toBe("g2");
    expect(next.over).toBeNull();
  });

  test("the chat: the history, then each new line once", () => {
    const live = after(
      { type: "chatHistory", messages: [line("a"), line("b")] },
      { type: "chat", message: line("c") },
      { type: "chat", message: line("c") },
    );
    expect(live.chat.map((one) => one.id)).toEqual(["a", "b", "c"]);
    // A new connection sends the history again: it takes the place of the old.
    const again = takeTableMessage(live, {
      type: "chatHistory",
      messages: [line("b"), line("c")],
    });
    expect(again.chat.map((one) => one.id)).toEqual(["b", "c"]);
  });

  test("a late action is no news, another refusal is told each time", () => {
    const error = (code: "stale_action" | "illegal_action") =>
      ({ type: "error", code, message: "", replyTo: "a1" }) as const;
    expect(after(error("stale_action")).refusal).toBeNull();
    const twice = after(error("illegal_action"), error("illegal_action"));
    expect(twice.refusal).toEqual({ code: "illegal_action", count: 2 });
  });

  test("the last reaction", () => {
    const reaction = {
      type: "reaction",
      from: { id: "u1", name: "Omid" },
      seat: 0,
      reaction: "wow",
      at: 5,
    } as const;
    expect(after(reaction).reaction).toEqual(reaction);
  });
});
