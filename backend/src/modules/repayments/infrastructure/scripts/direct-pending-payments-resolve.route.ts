/* Moved from gebeya/src/app/api/pending-payments/direct/resolve/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import { isResolvableDirectPaymentStatus } from '#modules/repayments/domain/direct-payment-status.js';
import { YAGOUT_CHECKOUT_METHOD } from '#modules/yagout-checkout/domain/checkout.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const FT_PATTERN = /^[A-Z0-9]{6,32}$/;

/**
 * YagoutPay's references: its checkout session (2a12ffc8-1d67-46f8-87ba-3b62000e8ac7), or
 * AG_20250509_70404212C3018F132BAF on payments from before 2026-12. Upper and lower case
 * differ in them.
 */
const YAGOUT_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{5,99}$/;

export function directPendingPaymentsResolveRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, getUserFromSession } = deps;
  /**
   * POST /api/pending-payments/direct/resolve
   *
   * Creates a maker-checker request to mark an order payment as paid, for when
   * the customer was debited but the bank never reported it to us (no callback,
   * no usable status). The payment is only recorded once a second user approves
   * the request (see the DirectPaymentResolve case in /api/approvals). For a
   * YagoutPay payment the reference is YagoutPay's (from its portal).
   *
   * Body: { directPendingPaymentId: string, ftReference: string }
   */
  async function POST(req: NextRequest) {
    const user = await getUserFromSession();
    if (
      !user ||
      (!user.permissions?.['pending-payments']?.update &&
        !user.permissions?.['approvals']?.update &&
        !user.permissions?.['reversals']?.update)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const ipAddress = (req as any).ip || req.headers.get('x-forwarded-for') || 'N/A';
    const userAgent = req.headers.get('user-agent') || 'N/A';

    const body = await req.json().catch(() => null);
    const paymentId = body?.directPendingPaymentId
      ? String(body.directPendingPaymentId).trim()
      : null;
    const reference = body?.ftReference ? String(body.ftReference).trim() : null;
    if (!paymentId || !reference) {
      return NextResponse.json(
        { error: 'Missing directPendingPaymentId or ftReference' },
        { status: 400 },
      );
    }

    const payment = await prisma.directPendingPayment.findUnique({
      where: { id: paymentId },
      select: {
        id: true,
        transactionId: true,
        method: true,
        walletType: true,
        status: true,
        amount: true,
        orderId: true,
        borrowerId: true,
        createdAt: true,
        merchant: { select: { name: true } },
      },
    });
    if (!payment) return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
    const isYagout = payment.method === YAGOUT_CHECKOUT_METHOD;
    const ftReference = isYagout ? reference : reference.toUpperCase();
    if (isYagout) {
      if (!YAGOUT_REFERENCE_PATTERN.test(ftReference)) {
        return NextResponse.json(
          {
            error:
              'The YagoutPay reference should be 6-100 letters, digits, "_" or "-", as its portal shows it.',
          },
          { status: 400 },
        );
      }
    } else if (!FT_PATTERN.test(ftReference)) {
      return NextResponse.json(
        { error: 'The FT reference should be 6-32 letters and digits, e.g. FT252748HG7N.' },
        { status: 400 },
      );
    }
    if (!isResolvableDirectPaymentStatus(payment.status)) {
      return NextResponse.json({ error: 'This payment is already confirmed.' }, { status: 409 });
    }

    // An FT can settle only one payment.
    const ftOwner = await prisma.directPaymentFt.findUnique({
      where: { cbsReference: ftReference },
    });
    if (ftOwner && ftOwner.directPendingPaymentId !== payment.id) {
      return NextResponse.json(
        { error: `FT ${ftReference} is already recorded against another payment.` },
        { status: 409 },
      );
    }

    const existing = await prisma.pendingChange.findFirst({
      where: { status: 'PENDING', entityType: 'DirectPaymentResolve', entityId: payment.id },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json({
        ok: true,
        message: 'A resolution request is already pending approval',
        changeId: existing.id,
      });
    }

    const pendingChange = await prisma.pendingChange.create({
      data: {
        entityType: 'DirectPaymentResolve',
        entityId: payment.id,
        changeType: 'CREATE',
        payload: JSON.stringify({
          created: {
            directPendingPaymentId: payment.id,
            transactionId: payment.transactionId,
            method: payment.method,
            walletType: payment.walletType,
            ftReference,
            orderId: payment.orderId,
            orderRef: orderRef(payment.orderId),
            borrowerId: payment.borrowerId,
            merchantName: payment.merchant.name,
            amount: payment.amount,
            paymentDate: payment.createdAt.toISOString(),
            statusBefore: payment.status,
          },
        }),
        createdById: user.id,
      },
    });

    await createAuditLog({
      actorId: user.id,
      action: 'DIRECT_PAYMENT_RESOLVE_REQUESTED',
      entity: 'ORDER',
      entityId: payment.orderId,
      details: {
        directPendingPaymentId: payment.id,
        transactionId: payment.transactionId,
        ftReference,
        amount: payment.amount,
        changeId: pendingChange.id,
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      ok: true,
      message: 'Resolve request submitted for approval',
      changeId: pendingChange.id,
    });
  }

  return { POST };
}

export type DirectPendingPaymentsResolveRoute = ReturnType<
  typeof directPendingPaymentsResolveRoute
>;
