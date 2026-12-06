import { expect, type Locator, type Page } from "@playwright/test";

/*
 * What the stories know about the poker table, and how a person plays at
 * it: with the controls of the page, one step at a time.
 */

/** The cloth of the poker table. */
export const cloth = (page: Page) => page.locator(".poker-cloth");
/** The line above my buttons: what happens now. */
export const now = (page: Page) => cloth(page).locator(".pk-now").first();
/** The slim line above the cloth: the variant, the blinds, the hand. */
export const scoreLine = (page: Page) => page.locator(".score-line");
/** The seat of another player, by name. */
export const seat = (page: Page, name: string) =>
  cloth(page).getByRole("group", { name, exact: true });
/** The note with the pots at the end of a hand with a showdown. */
export const showdown = (page: Page) => cloth(page).locator(".pk-showdown");
/** A button on the cloth. */
export const button = (page: Page, name: string | RegExp) =>
  cloth(page).getByRole("button", { name, exact: true });

/** The names of the cards I hold, as the page says them: "K Spades". */
export const myCards = (page: Page) =>
  cloth(page)
    .getByRole("group", { name: "Your cards" })
    .locator(".playing-card")
    .evaluateAll((cards) =>
      cards.map((card) => card.getAttribute("aria-label") ?? ""),
    );

/** The cards that lie face up at the seat of another player. */
export const shownCards = (page: Page, name: string) =>
  cloth(page)
    .getByRole("group", { name: `The cards of ${name}` })
    .locator(".playing-card")
    .evaluateAll((cards) =>
      cards.map((card) => card.getAttribute("aria-label") ?? ""),
    );

/** A card as the server names it, from its name on the page: "KS". */
export function cardCode(name: string): string {
  const [rank = "", suit = ""] = name.split(" ");
  return (rank === "10" ? "T" : rank) + suit.charAt(0);
}

/** The number of the hand on the score line. */
export async function handNumber(page: Page): Promise<number> {
  const text = await scoreLine(page).innerText();
  return Number(/Hand (\d+)/.exec(text)?.[1] ?? 0);
}

/** What a new poker table asks for. */
export interface PokerTableForm {
  name: string;
  variant: "No-Limit Hold’em" | "Pot-Limit Omaha" | "Five-Card Draw";
  seats: number;
  /** The buy-in in whole units of the currency. One chip is one unit. */
  buyIn: number;
  bots: boolean;
  /** A turn timer of 20 seconds. Without it the table has no timer. */
  timer?: boolean;
}

/** Open a poker table with the new-table form of the lobby. Blinds 1 and 2. */
export async function openPokerTable(
  page: Page,
  table: PokerTableForm,
): Promise<void> {
  await page.getByRole("button", { name: "New table" }).click();
  const form = page.getByRole("dialog", { name: "New table" });
  await form.getByRole("button", { name: "Poker", exact: true }).click();
  await form.getByRole("button", { name: table.variant, exact: true }).click();
  await form
    .getByRole("group", { name: "Players" })
    .getByRole("button", { name: String(table.seats), exact: true })
    .click();
  await form.getByLabel("Small blind").fill("1");
  await form.getByLabel("Big blind").fill("2");
  await form.getByLabel("Table name").fill(table.name);
  await form
    .getByRole("button", {
      name: table.bots ? "Bots may fill them" : "People only",
    })
    .click();
  if (table.timer) {
    await form.getByRole("button", { name: "20 seconds a turn" }).click();
  }
  await form.getByLabel(/^Buy-in/).fill(String(table.buyIn));
  await form.getByRole("button", { name: "Open the table" }).click();
  await expect(cloth(page).getByText("Before the game")).toBeVisible();
}

/** Sit down at a table of the lobby, by its name. */
export async function sitDownAt(page: Page, name: string): Promise<void> {
  await page
    .locator("article", { hasText: name })
    .getByRole("button", { name: "Sit down" })
    .click();
  await expect(cloth(page)).toBeVisible();
}

/**
 * How a person plays when the table asks them to bet:
 * - `call`: check, or call any bet.
 * - `fold`: check when it costs nothing, else fold.
 * - `drop`: fold at once.
 * - `shove`: put all chips in, or call when that is all that is left.
 */
export type Style = "call" | "fold" | "drop" | "shove";

/**
 * How a person plays, hand by hand: one style for every hand, or a
 * style by the number of the hand. `null`: in that hand the person
 * waits, and the story itself says what they do.
 *
 * The cards of the test server are the same every time, and so is a
 * hand as long as everyone does the same in it. A plan by the number of
 * the hand keeps it so, however fast or slow the pages are.
 */
export type Plan = Style | ((hand: number) => Style | null);

/**
 * Do what the table asks of this person now, if it asks anything, by
 * their plan. In the draw the person keeps all cards, and out of chips
 * they buy in again, unless the story turns that off. Returns `true`
 * when the person acted.
 */
export async function takeTurn(
  page: Page,
  plan: Plan,
  /** What the person does not do by themselves in this story. */
  { rebuy = true, draw = true } = {},
): Promise<boolean> {
  /**
   * Press a button that sends a step to the server, and wait until the
   * server took it: the buttons of this turn are gone then. A next turn
   * has new buttons.
   */
  const send = async (target: Locator) => {
    if (!(await target.isVisible())) return false;
    // The button may go away at this moment: the step before it has just
    // been taken. Then there is nothing to press.
    const pressed = await target
      .elementHandle({ timeout: 2000 })
      .catch(() => null);
    if (!pressed) return false;
    try {
      await pressed.click({ timeout: 5000 });
    } catch {
      return false;
    }
    await pressed.waitForElementState("hidden");
    return true;
  };
  const press = (name: string | RegExp) => send(button(page, name));
  if (rebuy && (await press(/^Buy in again/))) return true;
  const keep = button(page, "Keep all 5");
  const asked =
    (await button(page, "Fold").isVisible()) || (await keep.isVisible());
  if (!asked) return false;
  // The hand cannot change while it waits for this person.
  const style =
    typeof plan === "function" ? plan(await handNumber(page)) : plan;
  if (style === null) return false;
  if (await keep.isVisible()) return draw && send(keep);
  if (style === "drop") return press("Fold");
  if (style === "shove") {
    // "All-in" or "Max" is the last quick button. Then the main button.
    const most = cloth(page).locator(".pk-quick button").last();
    if (await most.isVisible()) {
      await most.click();
      // No button of the row is marked as the one to press: it is
      // found by its words.
      return press(/^(All-in|Bet|Raise to) /);
    }
    return (await press(/^(All-in|Bet|Raise to) /)) || press(/^Call /);
  }
  if (await press("Check")) return true;
  return style === "fold" ? press("Fold") : press(/^Call /);
}

/** One person at the table: their page and how they play. */
export interface Player {
  page: Page;
  plan: Plan;
}

/**
 * The people at these pages play, each when it is their turn, until
 * `done` says so. Nobody plays faster than a person would.
 */
export async function playUntil(
  players: readonly Player[],
  done: () => Promise<boolean>,
): Promise<void> {
  while (!(await done())) {
    let acted = false;
    for (const { page, plan } of players) {
      acted = (await takeTurn(page, plan)) || acted;
    }
    // Nothing to do: a bot plays, or the end of a hand is shown.
    if (!acted) await players[0]!.page.waitForTimeout(150);
  }
}

/** The lines of the score sheet in the side box: name, and up or down. */
export async function sheetLines(
  page: Page,
): Promise<{ name: string; boughtIn: number; chips: number; net: number }[]> {
  const rows = page
    .locator(".score-box .pk-sheet table")
    .first()
    .locator("tbody tr");
  const amount = (text: string) =>
    Number(text.replace("−", "-").replace(/[^\d.-]/g, ""));
  return rows
    .evaluateAll((list) =>
      list.map((row) =>
        [...row.querySelectorAll("td")].map((cell) => cell.textContent ?? ""),
      ),
    )
    .then((cells) =>
      cells.map(([name = "", boughtIn = "", chips = "", net = ""]) => ({
        name,
        boughtIn: amount(boughtIn),
        chips: amount(chips),
        net: amount(net),
      })),
    );
}

/** The last hands of the score sheet in the side box, newest first. */
export const lastHands = (page: Page) =>
  page.locator(".score-box .pk-sheet table").nth(1).locator("tbody tr");

/** One `game` message of the server, as a page got it. */
interface GameFrame {
  gameId: string;
  /** The number of the step in its hand. */
  seq: number;
  text: string;
  /** The cards of the person of this page, as the server names them. */
  own: string[];
  /** The game seats that turned their cards face up in this step. */
  showed: number[];
  /** The game seat of the person of this page, or `null` when they watch. */
  viewer: number | null;
}

/** Every `game` message the server sends to a page, kept for the checks. */
export function recordGames(page: Page): GameFrame[] {
  const frames: GameFrame[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string" || !payload.includes('"type":"game"')) {
        return;
      }
      const message = JSON.parse(payload) as {
        type: string;
        gameId: string;
        seq: number;
        view: { viewer: number | "spectator"; cards: string[] };
        events: { type: string; seat?: number }[];
      };
      if (message.type !== "game") return;
      frames.push({
        gameId: message.gameId,
        seq: message.seq,
        text: payload,
        own: message.view.cards,
        showed: message.events.flatMap((event) =>
          event.type === "showed" && event.seat !== undefined
            ? [event.seat]
            : [],
        ),
        viewer:
          message.view.viewer === "spectator" ? null : message.view.viewer,
      });
    });
  });
  return frames;
}

/**
 * No message of the server gave a person the hole cards of another seat
 * before that seat turned them face up, or at all if it never did.
 * `records` has the messages of every page at the table. It returns how
 * many cards it looked for.
 */
export function expectNoCardLeaked(records: readonly GameFrame[][]): number {
  let checked = 0;
  const games = new Set(records.flat().map((frame) => frame.gameId));
  for (const gameId of games) {
    const hand = records.map((frames) =>
      frames.filter((frame) => frame.gameId === gameId),
    );
    // The step in which each seat showed its cards, as any page saw it.
    const shownAt = new Map<number, number>();
    for (const frame of hand.flat()) {
      for (const seat of frame.showed) {
        shownAt.set(seat, Math.min(frame.seq, shownAt.get(seat) ?? Infinity));
      }
    }
    hand.forEach((mine, owner) => {
      const seat = mine.find((frame) => frame.viewer !== null)?.viewer;
      if (seat === undefined || seat === null) return;
      const hiddenUntil = shownAt.get(seat) ?? Infinity;
      const cards = new Set(mine.flatMap((frame) => frame.own));
      for (const card of cards) {
        checked += 1;
        hand.forEach((theirs, other) => {
          if (other === owner) return;
          const leaks = theirs
            .filter(
              (frame) =>
                frame.seq < hiddenUntil && frame.text.includes(`"${card}"`),
            )
            .map((frame) => frame.seq);
          expect(leaks, `${card} of seat ${seat} in hand ${gameId}`).toEqual(
            [],
          );
        });
      }
    });
  }
  return checked;
}

/** Leave the table for good, with the question of the page. */
export async function leaveTable(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Leave the table" }).first().click();
  const question = page.getByRole("dialog", { name: "Leave the table?" });
  await expect(
    question.getByText("You take your chips with you"),
  ).toBeVisible();
  await question.getByRole("button", { name: "Leave the table" }).click();
}

const SUITS: Record<string, string> = {
  S: "Spades",
  H: "Hearts",
  D: "Diamonds",
  C: "Clubs",
};

/** Cards as the page names them, from the names of the server: "TS" is "10 Spades". */
export function cardNames(codes: string): string[] {
  return codes.split(" ").map((code) => {
    const rank = code.charAt(0);
    return `${rank === "T" ? "10" : rank} ${SUITS[code.charAt(1)]}`;
  });
}

/** The cards of the board that lie face up, as the page names them. */
export const boardCards = (page: Page) =>
  cloth(page)
    .locator(".pk-board .playing-card[role=img]")
    .evaluateAll((cards) =>
      cards.map((card) => card.getAttribute("aria-label") ?? ""),
    );

/** The lines of the note at the end of a hand with a showdown: one for each pot. */
export const potLines = (page: Page) =>
  showdown(page)
    .locator("li")
    .evaluateAll((lines) =>
      lines.map((line) =>
        [...line.children].map((part) => part.textContent ?? "").join(" | "),
      ),
    );

/** One line of the score sheet, for a check: who, bought in, chips, up or down. */
export const sheetLine = (
  name: string,
  boughtIn: number,
  chips: number,
  net: number,
) => ({ name, boughtIn, chips, net });

/** The last hands of the sheet as rows of words: hand, won by, pot, with. */
export const handRows = (page: Page) =>
  lastHands(page).evaluateAll((rows) =>
    rows.map((row) =>
      [...row.querySelectorAll("td")].map((cell) => cell.textContent ?? ""),
    ),
  );

/**
 * Press a button of the cloth that sends a step to the server, and wait
 * until the server took it: the button is gone then. It waits for the
 * button first: another player or a bot may still be thinking.
 */
export async function press(page: Page, name: string | RegExp): Promise<void> {
  const target = button(page, name);
  await expect(target).toBeVisible({ timeout: 20_000 });
  const pressed = await target.elementHandle();
  await target.click();
  await pressed?.waitForElementState("hidden");
}
