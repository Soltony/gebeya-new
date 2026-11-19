/** An order line's discount, as the order screens receive it (merchant, bank or loyalty points). */
export interface LineDiscount {
  type: string;
  amount: number;
}

/**
 * What an order line costs before the customer's loyalty points. The server's
 * lineTotal has every discount taken off, points included; the order screens
 * show the points on a row of their own, so their lines, less the points, add
 * up to the order's total.
 */
export function lineBeforePoints(line: {
  lineTotal: number;
  discounts?: LineDiscount[] | null;
}): number {
  const points = (line.discounts ?? []).reduce(
    (sum, d) => (d.type === 'LOYALTY_POINTS' ? sum + d.amount : sum),
    0,
  );
  return Math.round((line.lineTotal + points) * 100) / 100;
}
