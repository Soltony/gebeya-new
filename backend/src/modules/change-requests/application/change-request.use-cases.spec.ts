import { describe, expect, it, vi } from 'vitest';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import type {
  ChangeHandler,
  ChangeRequestStore,
  PendingChangeRecord,
} from './change-request.ports.js';
import {
  DecideChangeRequestUseCase,
  InMemoryChangeHandlerRegistry,
} from './change-request.use-cases.js';

/** A checker holding the given module flags (`module:action`). */
function checkerWith(...flags: string[]): GebeyaActor {
  return {
    id: 'checker-1',
    can: (module: string, action: string) => flags.includes(`${module}:${action}`),
  } as GebeyaActor;
}
// Affiliate changes are on the general approvals screen.
const checker = checkerWith('approvals:update');
const client = { ipAddress: '10.0.0.1', userAgent: 'test' };

function change(overrides: Partial<PendingChangeRecord> = {}): PendingChangeRecord {
  return {
    id: 'change-1',
    entityType: 'AffiliatePayoutBatch',
    entityId: 'batch-1',
    changeType: 'CREATE',
    payload: '{}',
    status: 'PENDING',
    createdById: 'maker-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    approvedById: null,
    approvedAt: null,
    rejectionReason: null,
    ...overrides,
  };
}

function setup(pending: PendingChangeRecord) {
  const store = {
    find: vi.fn(() => Promise.resolve(pending)),
    claim: vi.fn(() => Promise.resolve(true)),
    markApproved: vi.fn(() => Promise.resolve()),
    markRejected: vi.fn(() => Promise.resolve()),
  };
  const handler: ChangeHandler = {
    entityTypes: [pending.entityType],
    apply: vi.fn(() => Promise.resolve()),
    onReject: vi.fn(() => Promise.resolve()),
  };
  const registry = new InMemoryChangeHandlerRegistry();
  registry.register(handler);
  const audit = { log: vi.fn(() => Promise.resolve()) };
  const useCase = new DecideChangeRequestUseCase(
    store as unknown as ChangeRequestStore,
    registry,
    audit as unknown as BusinessAudit,
  );
  return { useCase, store, handler };
}

describe('DecideChangeRequestUseCase', () => {
  it('tells the handler about every rejection, submitted creations included', async () => {
    // A payout batch is submitted as a CREATE of an existing batch; rejecting it
    // must free the batch's commissions.
    const { useCase, store, handler } = setup(change());
    await useCase.execute(
      checker,
      { changeId: 'change-1', approved: false, rejectionReason: 'Wrong amounts' },
      client,
    );
    expect(store.markRejected).toHaveBeenCalledWith('change-1', 'checker-1', 'Wrong amounts');
    expect(handler.onReject).toHaveBeenCalledTimes(1);
    expect(handler.apply).not.toHaveBeenCalled();
  });

  it('applies an approved change and never calls onReject', async () => {
    const { useCase, handler, store } = setup(change({ changeType: 'UPDATE' }));
    await useCase.execute(checker, { changeId: 'change-1', approved: true }, client);
    expect(handler.apply).toHaveBeenCalledTimes(1);
    expect(handler.onReject).not.toHaveBeenCalled();
    expect(store.markApproved).toHaveBeenCalledWith('change-1', 'checker-1');
  });

  it('refuses the maker deciding their own change', async () => {
    const { useCase, handler } = setup(change({ createdById: 'checker-1' }));
    await expect(
      useCase.execute(
        checker,
        { changeId: 'change-1', approved: false, rejectionReason: 'x' },
        client,
      ),
    ).rejects.toThrow('You cannot approve or reject your own changes.');
    expect(handler.onReject).not.toHaveBeenCalled();
  });

  it("decides only the changes of the checker's own approvals screen", async () => {
    const cases: Array<[string, string]> = [
      ['AffiliatePayoutBatch', 'approvals:update'],
      ['LoanReversal', 'reversal-approval:update'],
      ['PendingPaymentResolve', 'payment-approvals:update'],
      ['Merchant', 'merchants-approvals:update'],
    ];
    for (const [entityType, flag] of cases) {
      const others = cases.map(([, f]) => f).filter((f) => f !== flag);
      const refused = setup(change({ entityType }));
      await expect(
        refused.useCase.execute(
          checkerWith(...others),
          { changeId: 'change-1', approved: true },
          client,
        ),
      ).rejects.toThrow('You are not authorized to decide this kind of change.');
      expect(refused.store.claim).not.toHaveBeenCalled();

      const allowed = setup(change({ entityType }));
      await allowed.useCase.execute(
        checkerWith(flag),
        { changeId: 'change-1', approved: true },
        client,
      );
      expect(allowed.handler.apply).toHaveBeenCalledTimes(1);
    }
  });
});
