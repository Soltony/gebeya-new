/*
 * Moved from gebeya/src/app/api/pending-payments/resolve/route.ts (see gebeya-core/infrastructure/script-deps.ts).
 * Since 2026-11-18 it also refuses a paid-off loan and an FT reference already
 * used or already in a waiting request, which approval would refuse anyway.
 */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { isResolvablePendingPaymentStatus } from '#modules/repayments/domain/pending-payment-status.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

export function pendingPaymentsResolveRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, getUserFromSession } = deps;
  /**
   * POST /api/pending-payments/resolve
   *
   * Creates a maker-checker pending change request to mark a pending payment as
   * successful. The repayment itself is only recorded once a second user approves
   * the request (see the PendingPaymentResolve case in /api/approvals).
   *
   * Body: { pendingPaymentId: string, ftReference: string, paymentDate?: string }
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
    const pendingPaymentId = body?.pendingPaymentId ? String(body.pendingPaymentId).trim() : null;
    const ftReference = body?.ftReference ? String(body.ftReference).trim() : null;
    const paymentDate = body?.paymentDate ? String(body.paymentDate).trim() : null;

    if (!pendingPaymentId || !ftReference) {
      return NextResponse.json(
        { error: 'Missing pendingPaymentId or ftReference' },
        { status: 400 },
      );
    }

    const pendingPayment = await prisma.pendingPayment.findUnique({
      where: { id: pendingPaymentId },
      include: {
        loan: {
          select: {
            id: true,
            loanAmount: true,
            repaidAmount: true,
            repaymentStatus: true,
            borrowerId: true,
            product: {
              select: {
                name: true,
                provider: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });

    if (!pendingPayment) {
      return NextResponse.json({ error: 'Pending payment not found' }, { status: 404 });
    }

    // Expired and failed intents are still resolvable — the borrower may have
    // been debited even though we never booked it. Only a completed one is off
    // limits, since its money is already on the loan.
    if (!isResolvablePendingPaymentStatus(pendingPayment.status)) {
      return NextResponse.json(
        {
          error: `This payment has already been ${pendingPayment.status.toLowerCase()}`,
        },
        { status: 409 },
      );
    }

    const existingPending = await prisma.pendingChange.findFirst({
      where: {
        status: 'PENDING',
        entityType: 'PendingPaymentResolve',
        entityId: pendingPaymentId,
      },
      select: { id: true },
    });

    if (existingPending) {
      return NextResponse.json(
        {
          ok: true,
          message: 'A resolution request is already pending approval',
          changeId: existingPending.id,
        },
        { status: 200 },
      );
    }

    // Refused now rather than at approval, where the checker could only reject
    // it: a paid-off loan has nothing left for this money to settle (it was most
    // likely booked another way), and one FT reference settles one payment.
    if (pendingPayment.loan?.repaymentStatus === 'Paid') {
      return NextResponse.json(
        {
          error:
            'This loan is already fully paid, so this payment has nothing left to settle (it was most likely recorded another way). Check the loan’s payments before resolving.',
        },
        { status: 409 },
      );
    }
    const usedReference = await prisma.pendingPayment.findUnique({
      where: { transactionId: ftReference },
      select: { id: true },
    });
    if (usedReference && usedReference.id !== pendingPaymentId) {
      return NextResponse.json(
        { error: `FT reference ${ftReference} is already recorded against another payment.` },
        { status: 409 },
      );
    }
    const requestedReference = await prisma.pendingChange.findFirst({
      where: {
        status: 'PENDING',
        entityType: 'PendingPaymentResolve',
        payload: { contains: `"ftReference":${JSON.stringify(ftReference)}` },
      },
      select: { id: true },
    });
    if (requestedReference) {
      return NextResponse.json(
        {
          error: `FT reference ${ftReference} is already in another resolve request waiting for approval.`,
        },
        { status: 409 },
      );
    }

    const pendingChange = await prisma.pendingChange.create({
      data: {
        entityType: 'PendingPaymentResolve',
        entityId: pendingPaymentId,
        changeType: 'CREATE',
        payload: JSON.stringify({
          created: {
            pendingPaymentId: pendingPayment.id,
            transactionId: pendingPayment.transactionId,
            ftReference,
            loanId: pendingPayment.loanId,
            borrowerId: pendingPayment.borrowerId,
            amount: pendingPayment.amount,
            paymentDate,
            providerName: pendingPayment.loan?.product?.provider?.name ?? null,
            providerId: pendingPayment.loan?.product?.provider?.id ?? null,
            productName: pendingPayment.loan?.product?.name ?? null,
          },
        }),
        createdById: user.id,
      },
    });

    await createAuditLog({
      actorId: user.id,
      action: 'PENDING_PAYMENT_RESOLVE_REQUESTED',
      entity: 'PendingPayment',
      entityId: pendingPaymentId,
      details: {
        pendingPaymentId,
        ftReference,
        loanId: pendingPayment.loanId,
        borrowerId: pendingPayment.borrowerId,
        amount: pendingPayment.amount,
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

export type PendingPaymentsResolveRoute = ReturnType<typeof pendingPaymentsResolveRoute>;
