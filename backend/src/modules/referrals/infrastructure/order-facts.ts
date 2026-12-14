import type { Prisma } from '#generated/prisma/client.js';
import type { DbClient } from '#core/infrastructure/prisma/prisma.service.js';
import type { OrderFacts } from '../domain/earning.js';

/**
 * What the earnings decide on for a referred order (domain/earning.ts): its
 * status, payment type and amount, a completed direct payment and, on credit,
 * the disbursement of its loan. One reading for the earnings run and the
 * reports, so a report never says "waiting" for an order the run would pay.
 */
export const ORDER_FACTS_SELECT = {
  status: true,
  paymentType: true,
  totalAmount: true,
  loanId: true,
  directPendingPayments: {
    where: { status: 'COMPLETED' },
    select: { id: true },
    take: 1,
  },
} satisfies Prisma.OrderSelect;

export type OrderFactsRow = Prisma.OrderGetPayload<{ select: typeof ORDER_FACTS_SELECT }>;

/** How a loan's disbursements to the merchant stand: any success, else the latest attempt. */
export type DisbursementOutcome = 'SUCCESS' | 'FAILED' | 'OPEN';

/** The disbursement outcome of each loan (loans without an attempt are left out). */
export async function disbursementsOf(
  db: DbClient,
  loanIds: readonly string[],
): Promise<Map<string, DisbursementOutcome>> {
  const outcomes = new Map<string, DisbursementOutcome>();
  if (!loanIds.length) return outcomes;
  const attempts = await db.disbursementTransaction.findMany({
    where: { loanId: { in: [...new Set(loanIds)] } },
    select: { loanId: true, disbursementStatus: true },
    // Newest first: the first attempt seen for a loan is its latest.
    orderBy: { createdAt: 'desc' },
  });
  for (const { loanId, disbursementStatus } of attempts) {
    if (!loanId || outcomes.get(loanId) === 'SUCCESS') continue;
    if (disbursementStatus === 'SUCCESS') outcomes.set(loanId, 'SUCCESS');
    else if (!outcomes.has(loanId))
      outcomes.set(loanId, disbursementStatus === 'FAILED' ? 'FAILED' : 'OPEN');
  }
  return outcomes;
}

const toCents = (value: Prisma.Decimal | number | null | undefined) =>
  Math.round(Number(value ?? 0) * 100);

/** The facts of one order, with its loan's disbursement outcome. */
export function orderFacts(
  order: OrderFactsRow,
  disbursements: ReadonlyMap<string, DisbursementOutcome>,
): OrderFacts & { disbursementFailed: boolean } {
  const outcome = order.loanId ? disbursements.get(order.loanId) : undefined;
  return {
    status: order.status,
    paymentType: order.paymentType,
    totalCents: toCents(order.totalAmount),
    directPaid: order.directPendingPayments.length > 0,
    bnplDisbursed: outcome === 'SUCCESS',
    disbursementFailed: outcome === 'FAILED',
  };
}
