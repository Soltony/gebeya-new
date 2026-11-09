import { LOYALTY_POINTS_DISCOUNT } from '#modules/marketplace/domain/points-discount.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * What the order routes ask about loyalty points, from the marketplace's own
 * tables, so orders without points never touch the points module.
 */
export function loyaltyPointsScript(deps: ScriptDeps) {
  const { prisma } = deps;

  /** Points were used on the order (it has LOYALTY_POINTS discount rows). */
  async function orderUsesPoints(orderId: string): Promise<boolean> {
    const rows = await prisma.orderItemDiscount.count({
      where: { type: LOYALTY_POINTS_DISCOUNT.type, orderItem: { orderId } },
    });
    return rows > 0;
  }

  /** The loan product's minimum loan in cents, or null. */
  async function minLoanCents(productId: string | null | undefined): Promise<number | null> {
    if (!productId) return null;
    const product = await prisma.loanProduct.findUnique({
      where: { id: String(productId) },
      select: { minLoan: true },
    });
    return product?.minLoan ? Math.round(product.minLoan * 100) : null;
  }

  /** A direct payment for the order was completed. */
  async function directPaymentCompleted(orderId: string): Promise<boolean> {
    const paid = await prisma.directPendingPayment.count({
      where: { orderId, status: 'COMPLETED' },
    });
    return paid > 0;
  }

  return { orderUsesPoints, minLoanCents, directPaymentCompleted };
}
