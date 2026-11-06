import type { Prisma } from '#generated/prisma/client.js';
import type { SettlementStatus } from '#modules/discount-settlements/domain/settlement.js';
import type { FundingSettlement } from '#modules/marketplace/domain/bank-funding.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Reads which live Discount Settlement holds each bank-funded discount, for
 * `bankPaysOf` / `bankPaysTotals` (marketplace/domain/bank-funding). Read only.
 */
export function bankFundingScript(deps: Pick<ScriptDeps, 'prisma'>) {
  const { prisma } = deps;

  async function settlementsWhere(
    where: Prisma.DiscountSettlementLineWhereInput,
  ): Promise<Map<string, FundingSettlement>> {
    const lines = await prisma.discountSettlementLine.findMany({
      where: { ...where, live: true },
      select: {
        orderItemDiscountId: true,
        settlement: {
          select: { reference: true, status: true, paidOn: true, paymentReference: true },
        },
      },
    });
    return new Map(
      lines.map((line) => [
        line.orderItemDiscountId,
        { ...line.settlement, status: line.settlement.status as SettlementStatus },
      ]),
    );
  }

  return {
    /** The settlements of these orders' discounts (a page of orders). */
    settlementsOfOrders: (orderIds: readonly string[]) =>
      orderIds.length
        ? settlementsWhere({ orderId: { in: [...orderIds] } })
        : Promise.resolve(new Map<string, FundingSettlement>()),
    /** Every settlement line of one merchant (the dashboard). */
    settlementsOfMerchant: (merchantId: string) => settlementsWhere({ settlement: { merchantId } }),
  };
}
