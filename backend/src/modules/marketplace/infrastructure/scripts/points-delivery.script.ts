import crypto from 'node:crypto';
import type { CheckoutPoints } from '#modules/marketplace/application/checkout-points.port.js';
import { stockScript } from '#modules/marketplace/infrastructure/scripts/stock.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** How long a delivery code can be used. */
const CODE_MINUTES = 5;

export type PointsDeliveryOutcome = 'DELIVERED' | 'BAD_CODE' | 'NOT_ON_DELIVERY';

/**
 * Orders paid entirely with loyalty points have no payment, so the customer's
 * delivery code completes them (decision D1), on every channel: the mini app
 * (PUT /bnpl/orders), the web shop and the Telegram Mini App. The code is sent
 * by SMS to the order's phone number and is good for 5 minutes; using it marks
 * the order DELIVERED and commits its stock in one transaction, then the
 * points are spent and the bank owes the merchant for them.
 */
export function pointsDeliveryScript(deps: ScriptDeps, points: CheckoutPoints) {
  const { prisma, sendSms, console, isSmsBypassEnabled } = deps;
  const { commitOrderStock } = stockScript(deps);

  /** Sends a new code (earlier unused ones stop working). DEV only: returns it when SMS is bypassed. */
  async function sendCode(order: {
    id: string;
    borrowerId: string;
  }): Promise<{ devCode?: string }> {
    const code = crypto.randomInt(100000, 999999).toString();
    await prisma.deliveryOtp.updateMany({
      where: { orderId: order.id, verified: false },
      data: { verified: true },
    });
    await prisma.deliveryOtp.create({
      data: {
        orderId: order.id,
        code,
        expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000),
      },
    });
    const sms = await sendSms(
      order.borrowerId,
      `Your delivery confirmation code is: ${code}. It expires in ${CODE_MINUTES} minutes.`,
      { otp: code, orderId: order.id },
    );
    if (!sms.ok)
      console.error('[points-delivery] Failed to send the code by SMS', { orderId: order.id });
    return isSmsBypassEnabled() ? { devCode: code } : {};
  }

  /** Uses the code and marks the order delivered; then spends its points (never fails on that). */
  async function confirm(orderId: string, code: string): Promise<PointsDeliveryOutcome> {
    class NotOnDelivery extends Error {}
    let outcome: PointsDeliveryOutcome;
    try {
      outcome = await prisma.$transaction(async (tx) => {
        const otp = await tx.deliveryOtp.findFirst({
          where: { orderId, code, verified: false, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: 'desc' },
        });
        if (!otp) return 'BAD_CODE' as const;
        const used = await tx.deliveryOtp.updateMany({
          where: { id: otp.id, verified: false },
          data: { verified: true },
        });
        if (used.count !== 1) return 'BAD_CODE' as const;
        const delivered = await tx.order.updateMany({
          where: { id: orderId, status: 'ON_DELIVERY' },
          data: { status: 'DELIVERED' },
        });
        // Changed meanwhile: the code stays unused (the transaction is rolled back).
        if (delivered.count !== 1) throw new NotOnDelivery();
        await commitOrderStock(tx, orderId);
        return 'DELIVERED' as const;
      });
    } catch (error) {
      if (error instanceof NotOnDelivery) return 'NOT_ON_DELIVERY';
      throw error;
    }
    if (outcome === 'DELIVERED') await points.orderDelivered(orderId);
    return outcome;
  }

  return { sendCode, confirm };
}
