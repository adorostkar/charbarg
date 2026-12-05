import { rankOf, type Card } from "../../core/cards.ts";

/** A number card and the table cards it takes add up to this. */
export const CHARBARG_CAPTURE_SUM = 11;

/**
 * The number of a card for adding up: 1 for an ace, 2 to 10 for the cards
 * from two to ten. `null` for a jack, a queen and a king: they do not add.
 */
export function charbargNumber(card: Card): number | null {
  const rank = rankOf(card);
  if (rank === "A") return 1;
  if (rank === "T") return 10;
  if (rank === "J" || rank === "Q" || rank === "K") return null;
  return Number(rank);
}

/** Every group of the cards whose numbers add up to exactly `sum`. */
function groupsThatSumTo(cards: readonly Card[], sum: number): Card[][] {
  const groups: Card[][] = [];
  const picked: Card[] = [];
  const search = (from: number, left: number) => {
    if (left === 0) {
      groups.push([...picked]);
      return;
    }
    for (let i = from; i < cards.length; i++) {
      const card = cards[i]!;
      const number = charbargNumber(card);
      if (number === null || number > left) continue;
      picked.push(card);
      search(i + 1, left - number);
      picked.pop();
    }
  };
  search(0, sum);
  return groups;
}

/**
 * The groups of table cards that a played card can capture. The player
 * takes one of them. The list is empty if the card captures nothing: then
 * the card stays on the table.
 *
 * - A number card (the ace counts 1) takes a group of number cards that
 *   adds up to 11 together with it.
 * - A king takes one king. A queen takes one queen.
 * - A jack takes all the cards but the kings and the queens, as one group.
 *
 * The cards of a group are in the order they lie on the table.
 */
export function charbargCaptures(card: Card, table: readonly Card[]): Card[][] {
  const rank = rankOf(card);
  if (rank === "K" || rank === "Q") {
    return table.filter((other) => rankOf(other) === rank).map((c) => [c]);
  }
  if (rank === "J") {
    const taken = table.filter(
      (other) => rankOf(other) !== "K" && rankOf(other) !== "Q",
    );
    return taken.length > 0 ? [taken] : [];
  }
  const number = charbargNumber(card) ?? 0;
  return groupsThatSumTo(table, CHARBARG_CAPTURE_SUM - number);
}
