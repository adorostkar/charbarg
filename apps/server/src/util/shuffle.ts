/**
 * The numbers 0 to `count - 1` in a random order. Every order has the
 * same chance (Fisher-Yates), if `below(n)` gives every whole number
 * from 0 to `n - 1` with the same chance.
 */
export function randomOrder(
  count: number,
  below: (limit: number) => number,
): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  for (let last = order.length - 1; last > 0; last -= 1) {
    const other = below(last + 1);
    [order[last], order[other]] = [order[other]!, order[last]!];
  }
  return order;
}
