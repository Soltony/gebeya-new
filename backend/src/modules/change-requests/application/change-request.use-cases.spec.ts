import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '#core/domain/errors/error-codes.js';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import type {
  ChangeHandler,
  ChangeRequestFiles,
  ChangeRequestStore,
  PendingChangeRecord,
} from './change-request.ports.js';
import {
  ChangeRequestQueries,
  DecideChangeRequestUseCase,
  InMemoryChangeHandlerRegistry,
  SubmitChangeRequestUseCase,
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

describe('SubmitChangeRequestUseCase', () => {
  it('queues the payload the handler rebuilt, not the one the maker sent', async () => {
    const store = {
      create: vi.fn((data: object) => Promise.resolve({ id: 'change-9', ...data })),
    };
    const handler: ChangeHandler = {
      entityTypes: ['Tax'],
      onSubmit: vi.fn(() => Promise.resolve('{"original":{"rate":15}}')),
      apply: vi.fn(() => Promise.resolve()),
    };
    const registry = new InMemoryChangeHandlerRegistry();
    registry.register(handler);
    const audit = { log: vi.fn(() => Promise.resolve()) };
    const useCase = new SubmitChangeRequestUseCase(
      store as unknown as ChangeRequestStore,
      registry,
      {} as ChangeRequestFiles,
      audit as unknown as BusinessAudit,
    );
    const maker = { id: 'maker-1', canEntity: () => true } as unknown as GebeyaActor;
    await useCase.execute(maker, {
      entityType: 'Tax',
      entityId: 'tax-1',
      changeType: 'UPDATE',
      payload: '{"original":{"rate":-10000000}}',
    });
    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({ payload: '{"original":{"rate":15}}' }),
    );
  });
});

describe('ChangeRequestQueries: each approvals screen reads its own kind of change', () => {
  const createdBy = { id: 'maker-1', fullName: 'Maker', email: 'maker@example.com' };

  function queriesFor(pending: PendingChangeRecord) {
    const store = {
      find: vi.fn(() => Promise.resolve(pending)),
      findWithCreator: vi.fn(() => Promise.resolve({ ...pending, createdBy })),
      findWithUsers: vi.fn(() => Promise.resolve({ ...pending, createdBy, approvedBy: null })),
      providerNames: vi.fn(() => Promise.resolve(new Map<string, string>())),
      providerIdOfConfig: vi.fn(() => Promise.resolve(null)),
    };
    const files = { content: vi.fn(() => Promise.resolve(null)) };
    const queries = new ChangeRequestQueries(
      store as unknown as ChangeRequestStore,
      files as unknown as ChangeRequestFiles,
    );
    return { queries, store };
  }

  const reversal = change({ entityType: 'LoanReversal', payload: '{"original":{}}' });
  const payment = change({ entityType: 'PendingPaymentResolve', payload: '{}' });
  const merchantItem = change({ entityType: 'MerchantItem', payload: '{"created":{}}' });
  const tax = change({ entityType: 'Tax', payload: '{"original":{"name":"VAT"}}' });
  const refused = (code: ErrorCode): unknown => expect.objectContaining({ code }) as unknown;

  it('keeps reversal, payment and merchant changes off the general approvals detail', async () => {
    for (const other of [reversal, payment, merchantItem]) {
      await expect(
        queriesFor(other).queries.generalDetail('change-1'),
        other.entityType,
      ).rejects.toEqual(refused(ErrorCode.BAD_REQUEST));
    }
    await expect(queriesFor(tax).queries.generalDetail('change-1')).resolves.toMatchObject({
      entityType: 'Tax',
    });
  });

  it('keeps every other change off the merchants approvals detail', async () => {
    for (const other of [reversal, payment, tax]) {
      await expect(
        queriesFor(other).queries.merchantDetail('change-1'),
        other.entityType,
      ).rejects.toEqual(refused(ErrorCode.BAD_REQUEST));
    }
    await expect(
      queriesFor(merchantItem).queries.merchantDetail('change-1'),
    ).resolves.toMatchObject({
      entityType: 'MerchantItem',
    });
  });

  it('opens a change by id only to readers of the approvals queue that lists it', async () => {
    const generalReader = (module: string) => module === 'approvals';
    for (const other of [reversal, payment, merchantItem]) {
      const { queries, store } = queriesFor(other);
      await expect(queries.raw('change-1', generalReader), other.entityType).rejects.toEqual(
        refused(ErrorCode.FORBIDDEN),
      );
      expect(store.findWithUsers).not.toHaveBeenCalled();
    }
    await expect(queriesFor(tax).queries.raw('change-1', generalReader)).resolves.toMatchObject({
      entityType: 'Tax',
    });
    const reversalReader = (module: string) => module === 'reversal-approval';
    await expect(
      queriesFor(reversal).queries.raw('change-1', reversalReader),
    ).resolves.toMatchObject({
      entityType: 'LoanReversal',
    });
  });
});
