import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { PendingChangeRecord } from '#modules/change-requests/application/change-request.ports.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { LendingConfigChangeHandler } from './lending-config.change-handler.js';

/** A fake Prisma with one stored tax, `tax-1`. */
function handler() {
  const tax = {
    findUnique: vi.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === 'tax-1' ? { id: 'tax-1' } : null),
    ),
    create: vi.fn(() => Promise.resolve({})),
    update: vi.fn(() => Promise.resolve({})),
  };
  const prisma = { db: { tax }, client: { tax } } as unknown as PrismaService;
  return { handler: new LendingConfigChangeHandler(prisma), tax };
}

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
    await expect(h.onSubmit(submitted(15), bankStaff)).resolves.toBeUndefined();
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
