import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { PendingChangeRecord } from '#modules/change-requests/application/change-request.ports.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { LendingConfigChangeHandler } from './lending-config.change-handler.js';

/**
 * A fake Prisma with one stored tax, `tax-1`, and two disabled loan products:
 * `product-1` (1,000 to 20,000) and `product-bad`, saved before the amount check
 * with its minimum above its maximum.
 */
function handler() {
  const storedTax = {
    id: 'tax-1',
    name: 'VAT',
    rate: 15,
    appliedTo: '["serviceFee","interest"]',
    isInclusive: false,
    status: 'ACTIVE',
  };
  const tax = {
    findUnique: vi.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === 'tax-1' ? storedTax : null),
    ),
    create: vi.fn(() => Promise.resolve({})),
    update: vi.fn(() => Promise.resolve({})),
  };
  const products: Record<string, { status: string; minLoan: number; maxLoan: number }> = {
    'product-1': { status: 'Disabled', minLoan: 1000, maxLoan: 20000 },
    'product-bad': { status: 'Disabled', minLoan: 9000, maxLoan: 100 },
  };
  const loanProduct = {
    findUnique: vi.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve(products[where.id] ?? null),
    ),
    create: vi.fn(() => Promise.resolve({})),
    update: vi.fn(() => Promise.resolve({})),
  };
  const providers: Record<string, { status: string; nplThresholdDays: number }> = {
    'provider-1': { status: 'Active', nplThresholdDays: 60 },
    'provider-bad': { status: 'Active', nplThresholdDays: -1 },
  };
  const loanProvider = {
    findUnique: vi.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve(providers[where.id] ?? null),
    ),
    update: vi.fn(() => Promise.resolve({})),
  };
  const prisma = {
    db: { tax, loanProduct, loanProvider },
    client: { tax, loanProduct, loanProvider },
  } as unknown as PrismaService;
  return { handler: new LendingConfigChangeHandler(prisma), tax, loanProduct, loanProvider, storedTax };
}

/** An update of `tax-1` as the tax screen sends it: `original` is the tax the page showed. */
const taxUpdate = (original: Record<string, unknown> | null, updated: Record<string, unknown>) => ({
  entityType: 'Tax',
  changeType: 'UPDATE',
  entityId: 'tax-1',
  payload: JSON.stringify({ original, updated, created: null }),
});

const bankStaff = { isSuperAdmin: true, loanProviderId: null } as unknown as GebeyaActor;
const context = { actorId: 'checker-1', ipAddress: '10.0.0.1', userAgent: 'test' };

/** The tax change the assessment sent through Burp (VA-001), rate aside. */
const submitted = (rate: unknown) => ({
  entityType: 'Tax',
  changeType: 'CREATE',
  payload: JSON.stringify({
    original: null,
    updated: null,
    created: {
      name: 'Test tax rate validation',
      rate,
      appliedTo: '["serviceFee","interest"]',
      isInclusive: false,
      status: 'ACTIVE',
    },
  }),
});

function queued(overrides: Partial<PendingChangeRecord>): PendingChangeRecord {
  return {
    id: 'change-1',
    entityType: 'Tax',
    entityId: null,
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

describe('tax changes (maker–checker)', () => {
  it('refuses a negative or out-of-range rate before it is queued', async () => {
    const { handler: h } = handler();
    for (const rate of [-1000000, 101, '15']) {
      await expect(h.onSubmit(submitted(rate), bankStaff), String(rate)).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: expect.stringContaining('rate'),
      });
    }
    const queuedPayload: unknown = JSON.parse((await h.onSubmit(submitted(15), bankStaff))!);
    expect(queuedPayload).toEqual({
      original: null,
      updated: null,
      created: {
        name: 'Test tax rate validation',
        rate: 15,
        appliedTo: '["serviceFee","interest"]',
        isInclusive: false,
        status: 'ACTIVE',
      },
    });
  });

  it('queues an update with the tax as stored and the checked new fields', async () => {
    const { handler: h, tax, storedTax } = handler();
    const payload = await h.onSubmit(
      taxUpdate(
        // The page's copy: components in another order, a key that is not a tax field.
        { ...storedTax, appliedTo: '["interest","serviceFee"]', note: 'not a tax field' },
        {
          id: 'another-id',
          name: ' VAT ',
          rate: 12,
          appliedTo: '["interest","interest"]',
          isInclusive: false,
          status: 'PENDING_APPROVAL',
          providerId: 'p-1',
        },
      ),
      bankStaff,
    );
    const queuedPayload: unknown = JSON.parse(payload!);
    expect(queuedPayload).toEqual({
      original: storedTax,
      updated: {
        id: 'tax-1',
        name: 'VAT',
        rate: 12,
        appliedTo: '["interest"]',
        isInclusive: false,
        status: 'ACTIVE',
      },
      created: null,
      statusBeforeChange: 'ACTIVE',
    });
    expect(tax.update).toHaveBeenCalledWith({
      where: { id: 'tax-1' },
      data: { status: 'PENDING_APPROVAL' },
    });
  });

  /**
   * The retest of 2026-11-10 sent a valid update whose `original` held a rate
   * of -10,000,000. The before-state is the database's: one that disagrees with
   * it is refused, never queued for the checker to see.
   */
  it('refuses an update whose original disagrees with the stored tax', async () => {
    const { handler: h, tax, storedTax } = handler();
    for (const original of [
      { ...storedTax, rate: -10000000 },
      { ...storedTax, status: 'INACTIVE' },
      { ...storedTax, id: 'another-tax' },
    ]) {
      await expect(
        h.onSubmit(taxUpdate(original, { ...storedTax, rate: 12 }), bankStaff),
        JSON.stringify(original),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    }
    expect(tax.update).not.toHaveBeenCalled();
  });

  it('queues a deletion with the tax as stored', async () => {
    const { handler: h, storedTax } = handler();
    const payload = await h.onSubmit(
      {
        entityType: 'Tax',
        changeType: 'DELETE',
        entityId: 'tax-1',
        payload: JSON.stringify({ original: { ...storedTax, rate: -5 } }),
      },
      bankStaff,
    );
    const queuedPayload: unknown = JSON.parse(payload!);
    expect(queuedPayload).toEqual({ original: storedTax, statusBeforeChange: 'ACTIVE' });
  });

  it('refuses an update or deletion of a tax that does not exist', async () => {
    const { handler: h, tax } = handler();
    const update = {
      entityType: 'Tax',
      changeType: 'UPDATE',
      entityId: 'missing',
      payload: JSON.stringify({ updated: { rate: 5, appliedTo: '[]', isInclusive: false } }),
    };
    await expect(h.onSubmit(update, bankStaff)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      h.onSubmit({ entityType: 'Tax', changeType: 'DELETE', entityId: 'missing' }, bankStaff),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(tax.update).not.toHaveBeenCalled();
  });

  it('writes only the checked fields when an update is approved', async () => {
    const { handler: h, tax } = handler();
    await h.apply(
      queued({
        changeType: 'UPDATE',
        entityId: 'tax-1',
        payload: JSON.stringify({
          updated: {
            id: 'another-id',
            name: 'VAT',
            rate: 15,
            appliedTo: '["interest"]',
            isInclusive: false,
            status: 'PENDING_APPROVAL',
            providerId: 'p-1',
          },
        }),
      }),
      context,
    );
    expect(tax.update).toHaveBeenCalledWith({
      where: { id: 'tax-1' },
      data: {
        name: 'VAT',
        rate: 15,
        appliedTo: '["interest"]',
        isInclusive: false,
        status: 'ACTIVE',
      },
    });
  });

  it('will not activate an invalid change queued before the rules existed', async () => {
    const { handler: h, tax } = handler();
    const legacy = queued({ payload: submitted(-1000000).payload });
    await expect(h.apply(legacy, context)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(tax.create).not.toHaveBeenCalled();
  });
});

/** A new product with this amount range, as the Add product dialog sends it. */
const newProduct = (minLoan: unknown, maxLoan: unknown) => ({
  entityType: 'LoanProduct',
  changeType: 'CREATE',
  payload: JSON.stringify({
    created: { name: 'Salary advance', description: '', minLoan, maxLoan, duration: 30, providerId: 'p-1' },
  }),
});

const productUpdate = (entityId: string, updated: Record<string, unknown>) => ({
  entityType: 'LoanProduct',
  changeType: 'UPDATE',
  entityId,
  payload: JSON.stringify({ original: {}, updated }),
});

describe('loan product amounts (maker–checker)', () => {
  it('refuses a new product whose minimum is above its maximum, or a negative amount', async () => {
    const { handler: h } = handler();
    await expect(h.onSubmit(newProduct(10000, 5000), bankStaff)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The minimum loan amount (10,000) cannot be more than the maximum (5,000).',
    });
    await expect(h.onSubmit(newProduct(-5, 5000), bankStaff)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The minimum loan amount cannot be negative.',
    });
    await expect(h.onSubmit(newProduct('10', 5000), bankStaff)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(h.onSubmit(newProduct(5000, 5000), bankStaff)).resolves.toBeUndefined();
    await expect(h.onSubmit(newProduct(1000, 20000), bankStaff)).resolves.toBeUndefined();
  });

  it('checks an update against the stored amount it leaves out, before disabling the product', async () => {
    const { handler: h, loanProduct } = handler();
    for (const updated of [{ minLoan: 25000 }, { maxLoan: 500 }, { minLoan: 30000, maxLoan: 25000 }]) {
      await expect(
        h.onSubmit(productUpdate('product-1', updated), bankStaff),
        JSON.stringify(updated),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(loanProduct.update).not.toHaveBeenCalled();
    await h.onSubmit(productUpdate('product-1', { minLoan: 5000, maxLoan: 30000 }), bankStaff);
    expect(loanProduct.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: { status: 'Disabled' },
    });
  });

  it('lets a product saved with a bad range be changed in other ways, but not its amounts', async () => {
    const { handler: h } = handler();
    await expect(
      h.onSubmit(productUpdate('product-bad', { name: 'Renamed', minLoan: 9000, maxLoan: 100 }), bankStaff),
    ).resolves.toBeDefined();
    await expect(
      h.onSubmit(productUpdate('product-bad', { minLoan: 9000, maxLoan: 200 }), bankStaff),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('will not create a product queued with its minimum above its maximum', async () => {
    const { handler: h, loanProduct } = handler();
    const legacy = queued({ entityType: 'LoanProduct', payload: newProduct(10000, 5000).payload });
    await expect(h.apply(legacy, context)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringContaining('Reject this change'),
    });
    expect(loanProduct.create).not.toHaveBeenCalled();
    await h.apply(queued({ entityType: 'LoanProduct', payload: newProduct(1000, 5000).payload }), context);
    expect(loanProduct.create).toHaveBeenCalled();
  });
});

/** A provider edit as the provider dialog sends it: the provider shown, with the dialog's fields over it. */
const providerUpdate = (entityId: string, nplThresholdDays: unknown) => ({
  entityType: 'LoanProvider',
  changeType: 'UPDATE',
  entityId,
  payload: JSON.stringify({
    original: { id: entityId, name: 'NIB', nplThresholdDays: 60 },
    updated: { id: entityId, name: 'NIB', nplThresholdDays },
  }),
});

describe('provider NPL threshold (maker–checker)', () => {
  it('accepts 0 (flag as soon as overdue) and refuses a negative, fractional or missing number', async () => {
    const { handler: h } = handler();
    await expect(h.onSubmit(providerUpdate('provider-1', 0), bankStaff)).resolves.toBeDefined();
    await expect(h.onSubmit(providerUpdate('provider-1', 90), bankStaff)).resolves.toBeDefined();
    for (const days of [-1, 1.5, null, '30', 3651]) {
      await expect(
        h.onSubmit(providerUpdate('provider-1', days), bankStaff),
        String(days),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('NPL threshold') });
    }
  });

  it('writes a threshold of 0 when the change is approved', async () => {
    const { handler: h, loanProvider } = handler();
    const { payload } = providerUpdate('provider-1', 0);
    await h.apply(
      queued({ entityType: 'LoanProvider', entityId: 'provider-1', changeType: 'UPDATE', payload }),
      context,
    );
    expect(loanProvider.update).toHaveBeenCalledWith({
      where: { id: 'provider-1' },
      data: expect.objectContaining({ nplThresholdDays: 0, status: 'Active' }),
    });
  });

  it('lets other edits through for a provider stored with a bad threshold', async () => {
    const { handler: h } = handler();
    await expect(h.onSubmit(providerUpdate('provider-bad', -1), bankStaff)).resolves.toBeDefined();
    await expect(h.onSubmit(providerUpdate('provider-bad', -2), bankStaff)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('will not apply a threshold queued before the check', async () => {
    const { handler: h, loanProvider } = handler();
    const { payload } = providerUpdate('provider-1', -30);
    await expect(
      h.apply(
        queued({ entityType: 'LoanProvider', entityId: 'provider-1', changeType: 'UPDATE', payload }),
        context,
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('Reject this change') });
    expect(loanProvider.update).not.toHaveBeenCalled();
  });
});

describe('rejected changes', () => {
  it('restore the status recorded at submission, not one the payload names', async () => {
    const { handler: h, loanProduct } = handler();
    // A disabled product, sent with `original.status` "Active" to be activated by a rejection.
    const payload = await h.onSubmit(
      {
        entityType: 'LoanProduct',
        changeType: 'UPDATE',
        entityId: 'product-1',
        payload: JSON.stringify({
          original: { status: 'Active' },
          updated: { name: 'Salary advance', status: 'Active' },
        }),
      },
      bankStaff,
    );
    expect(JSON.parse(payload!)).toMatchObject({
      original: { status: 'Active' },
      statusBeforeChange: 'Disabled',
    });
    await h.onReject(
      queued({ entityType: 'LoanProduct', entityId: 'product-1', changeType: 'UPDATE', payload: payload! }),
    );
    expect(loanProduct.update).toHaveBeenLastCalledWith({
      where: { id: 'product-1' },
      data: { status: 'Disabled' },
    });
  });

  it("use the payload's original status for a change queued before the server recorded one", async () => {
    const { handler: h, tax } = handler();
    await h.onReject(
      queued({
        changeType: 'UPDATE',
        entityId: 'tax-1',
        payload: JSON.stringify({ original: { status: 'ACTIVE' } }),
      }),
    );
    expect(tax.update).toHaveBeenCalledWith({ where: { id: 'tax-1' }, data: { status: 'ACTIVE' } });
  });
});
