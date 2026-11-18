import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** The repayment waterfall's answer for the next approval. */
const waterfall = vi.hoisted(() => ({
  result: { outcome: 'APPLIED', installmentNumber: null } as Record<string, unknown>,
}));

vi.mock('#modules/repayments/infrastructure/scripts/bnpl-repayment.script.js', () => ({
  bnplRepaymentScript: () => ({ applyBnplRepayment: vi.fn(() => Promise.resolve(waterfall.result)) }),
}));
vi.mock('#modules/cbs-npl/infrastructure/scripts/cbs-npl.script.js', () => ({
  cbsNplScript: () => ({ syncCbsDeletionForBorrower: vi.fn(() => Promise.resolve()) }),
}));
vi.mock('#modules/nib-push/infrastructure/scripts/push-payments.script.js', () => ({
  FtConflictError: class FtConflictError extends Error {},
  pushPaymentsScript: () => ({ resolvePushPaymentManually: vi.fn() }),
}));
vi.mock('#modules/storefront/infrastructure/scripts/customer-notifications.script.js', () => ({
  customerNotificationsScript: () => ({ notifyPaymentUpdate: vi.fn() }),
}));

const { approvalsApplyScript } = await import('./approvals-apply.script.js');

/** A pending payment `pp-1` of 6,911.75 on `loan-1`, and another payment holding FT `FT-USED`. */
function setup(loan: { repaymentStatus: string }) {
  const tx = { pendingPayment: { updateMany: vi.fn(() => Promise.resolve({ count: 1 })) } };
  const prisma = {
    pendingPayment: {
      findUnique: vi.fn(({ where }: { where: { id?: string; transactionId?: string } }) => {
        if (where.id === 'pp-1') return Promise.resolve({ id: 'pp-1', status: 'PENDING' });
        if (where.transactionId === 'FT-USED') return Promise.resolve({ id: 'pp-other' });
        return Promise.resolve(null);
      }),
    },
    loan: {
      findUnique: vi.fn(() =>
        Promise.resolve({ id: 'loan-1', borrowerId: '251911910069', payments: [], ...loan }),
      ),
    },
    tax: { findMany: vi.fn(() => Promise.resolve([])) },
    $transaction: vi.fn((run: (client: typeof tx) => Promise<unknown>) => run(tx)),
  };
  const deps = {
    prisma,
    createAuditLog: vi.fn(() => Promise.resolve()),
    getAsOfDate: () => new Date(2026, 10, 18),
    console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    auditLog: {},
  } as unknown as ScriptDeps;
  return { apply: approvalsApplyScript(deps).applyChange, prisma };
}

const resolveRequest = (ftReference = 'FT23456789') => ({
  id: 'change-1',
  entityType: 'PendingPaymentResolve',
  entityId: 'pp-1',
  changeType: 'CREATE',
  payload: JSON.stringify({
    created: { pendingPaymentId: 'pp-1', ftReference, loanId: 'loan-1', amount: 6911.75 },
  }),
});

describe('approving a payment resolve request', () => {
  beforeEach(() => {
    waterfall.result = { outcome: 'APPLIED', installmentNumber: null };
  });

  it('tells the checker the loan is already paid, instead of an unexpected error', async () => {
    const { apply, prisma } = setup({ repaymentStatus: 'Paid' });
    await expect(apply(resolveRequest(), { actorId: 'checker-1' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('already fully paid'),
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('explains an amount above what is still due', async () => {
    const { apply } = setup({ repaymentStatus: 'Unpaid' });
    waterfall.result = { outcome: 'OVERPAYMENT', scope: 'installment', due: 4858.75 };
    await expect(apply(resolveRequest(), { actorId: 'checker-1' })).rejects.toMatchObject({
      code: 'BUSINESS_RULE_VIOLATION',
      message:
        'The payment of 6,911.75 ETB is more than the 4,858.75 ETB still due on this installment. Nothing was recorded.',
    });
  });

  it('refuses an FT reference recorded against another payment', async () => {
    const { apply } = setup({ repaymentStatus: 'Unpaid' });
    await expect(apply(resolveRequest('FT-USED'), { actorId: 'checker-1' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('FT-USED'),
    });
  });

  it('records a payment the loan still owes', async () => {
    const { apply, prisma } = setup({ repaymentStatus: 'Unpaid' });
    await expect(apply(resolveRequest(), { actorId: 'checker-1' })).resolves.toBeUndefined();
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});
