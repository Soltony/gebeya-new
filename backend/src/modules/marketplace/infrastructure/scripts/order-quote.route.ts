import { z } from 'zod';
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import {
  OrderPricingError,
  orderPricingScript,
  withPointsDiscount,
  type PricedOrder,
} from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { loyaltyPointsScript } from '#modules/marketplace/infrastructure/scripts/loyalty-points.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  CheckoutPointsRefused,
  NO_CHECKOUT_POINTS,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';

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
  // Loyalty points (optional): how the order will be paid, the BNPL product
  // (its minimum loan limits the points) and the points the customer wants to use.
  paymentType: z.enum(['DIRECT', 'BNPL']).optional(),
  productId: z.string().min(1).max(64).nullish(),
  redeemPoints: z.number().int().min(0).max(1_000_000_000).nullish(),
});

export interface OrderQuoteExtensions {
  /** Loyalty points at checkout (modules/points). Without it no points are offered. */
  points?: CheckoutPoints;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * POST /api/bnpl/quote — the mini app's price of a basket, exactly as
 * /api/bnpl/orders will charge it (bank and merchant discounts included), so
 * the pay-later amount is the server's and not the browser's arithmetic.
 * With `redeemPoints`, the points discount is the last step and `totalAmount`
 * is what is left to pay or finance.
 */
export function orderQuoteRoute(deps: ScriptDeps, extensions: OrderQuoteExtensions = {}) {
  const points = extensions.points ?? NO_CHECKOUT_POINTS;
  const { console, requireMiniAppAuthContext } = deps;
  const { priceOrderItems } = orderPricingScript(deps);
  const { minLoanCents } = loyaltyPointsScript(deps);

  /**
   * The signed-in customer's points for this basket (null without a session),
   * and the basket with the points they asked for taken off.
   */
  async function quotePoints(base: PricedOrder, input: z.infer<typeof quoteSchema>) {
    const session = await requireMiniAppAuthContext().catch(() => null);
    if (!session) return { priced: base, pointsQuote: null };
    const paymentType = input.paymentType ?? 'DIRECT';
    const order = {
      customerId: session.borrowerId,
      paymentType,
      orderCents: Math.round(base.totalAmount * 100),
      minFinancedCents: paymentType === 'BNPL' ? await minLoanCents(input.productId) : null,
    };
    const limits = await points.limits(order);
    let priced = base;
    let applied: { points: number; discount: number } | null = null;
    let error: string | null = null;
    if (input.redeemPoints) {
      try {
        const plan = await points.plan({ ...order, points: input.redeemPoints });
        priced = withPointsDiscount(base, plan);
        applied = { points: plan.points, discount: plan.discountCents / 100 };
      } catch (e) {
        if (!(e instanceof CheckoutPointsRefused)) throw e;
        error = e.message;
      }
    }
    return {
      priced,
      pointsQuote: {
        enabled: limits.enabled,
        available: limits.availablePoints,
        minPoints: limits.minPoints,
        maxPoints: limits.maxPoints,
        maxDiscount: limits.maxDiscountCents / 100,
        rate: { points: limits.ratePoints, birr: limits.rateBirrCents / 100 },
        rateText: limits.rateText,
        applied,
        error,
      },
    };
  }

  async function POST(req: NextRequest) {
    const parsed = quoteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid basket.' }, { status: 400 });
    }
    try {
      const base = await priceOrderItems(parsed.data.items);
      const subtotal = base.lines.reduce((sum, l) => sum + l.lineTotal + l.discountAmount, 0);
      const totalBeforePoints = base.totalAmount;
      // The basket's price never fails because of points.
      const { priced, pointsQuote } = await quotePoints(base, parsed.data).catch((e: unknown) => {
        console.error('Points could not be quoted:', e);
        return { priced: base, pointsQuote: null };
      });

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
            type: d.type,
            amount: d.amount,
          })),
        })),
        subtotal: round2(subtotal),
        // Merchant and bank discounts; the points discount is pointsDiscount.
        discountAmount: round2(subtotal - totalBeforePoints),
        totalBeforePoints,
        pointsDiscount: round2(totalBeforePoints - priced.totalAmount),
        totalAmount: priced.totalAmount,
        currency: priced.lines[0]?.item.currency || 'ETB',
        points: pointsQuote,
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
