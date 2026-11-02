import { z } from 'zod';
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import {
  OrderPricingError,
  orderPricingScript,
} from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const quoteSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().min(1).max(64),
        variantId: z.string().min(1).max(64).nullish(),
        quantity: z.number().int().min(1).max(99),
        optionSelections: z
          .array(z.object({ optionValueId: z.string().min(1).max(64) }))
          .max(50)
          .default([]),
      }),
    )
    .min(1)
    .max(20),
});

/**
 * POST /api/bnpl/quote — the mini app's price of a basket, exactly as
 * /api/bnpl/orders will charge it (bank and merchant discounts included), so
 * the pay-later amount is the server's and not the browser's arithmetic.
 */
export function orderQuoteRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { priceOrderItems } = orderPricingScript(deps);

  async function POST(req: NextRequest) {
    const parsed = quoteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid basket.' }, { status: 400 });
    }
    try {
      const priced = await priceOrderItems(parsed.data.items);
      const subtotal = priced.lines.reduce((sum, l) => sum + l.lineTotal + l.discountAmount, 0);
      return NextResponse.json({
        lines: priced.lines.map((line) => ({
          itemId: line.itemId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discountAmount: line.discountAmount,
          lineTotal: line.lineTotal,
          discounts: line.discounts.map((d) => ({
            ruleId: d.ruleId,
            name: d.name,
            scope: d.scope,
            amount: d.amount,
          })),
        })),
        subtotal: Math.round(subtotal * 100) / 100,
        discountAmount: Math.round((subtotal - priced.totalAmount) * 100) / 100,
        totalAmount: priced.totalAmount,
        currency: priced.lines[0]?.item.currency || 'ETB',
      });
    } catch (error) {
      if (error instanceof OrderPricingError) {
        return NextResponse.json({ error: 'This item is no longer available.' }, { status: 400 });
      }
      console.error('Error pricing basket:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { POST };
}

export type OrderQuoteRoute = ReturnType<typeof orderQuoteRoute>;
