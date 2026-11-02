import { describe, expect, it } from 'vitest';
import { programConfigSchema } from '#modules/affiliates/application/config.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { affiliatesProgramsRoute } from './affiliates-programs.route.js';

const CONFIG = programConfigSchema.parse({
  allowedAffiliateTypes: ['AGENT'],
  commissionRules: [
    {
      id: 'direct',
      name: 'Friend paid an order',
      event: 'DIRECT_ORDER_PAID',
      beneficiary: 'AFFILIATE',
      fundedBy: 'PLATFORM',
      calc: { type: 'FIXED', amount: 100 },
      occurrence: { mode: 'EVERY' },
    },
  ],
  holdDays: 3,
});

const PROGRAM = { id: 'p1', name: 'Agents', description: null, currentVersion: 2 };

/** Submits a change to the program and answers what was sent to the Approvals page. */
async function submitChange(body: Record<string, unknown>) {
  let created: { payload: string } | undefined;
  const none = { findMany: () => Promise.resolve([]) };
  const prisma = {
    affiliateProgram: { findUnique: () => Promise.resolve(PROGRAM) },
    affiliateProgramVersion: {
      findUnique: () => Promise.resolve({ version: 2, config: JSON.stringify(CONFIG) }),
    },
    pendingChange: {
      findFirst: () => Promise.resolve(null),
      findMany: () => Promise.resolve([]),
      create: ({ data }: { data: { payload: string } }) => {
        created = data;
        return Promise.resolve({ id: 'c1' });
      },
    },
    loanProvider: none,
    loanProduct: none,
    merchant: none,
    productCategory: none,
  };
  const route = affiliatesProgramsRoute(
    fakeScriptDeps({
      prisma: prisma as never,
      getUserFromSession: () =>
        Promise.resolve({ id: 'u1', permissions: { affiliates: { update: true } } } as never),
    }),
  );
  const res = await route.PUT({
    json: () => Promise.resolve({ programId: 'p1', name: 'Agents', description: null, ...body }),
  } as never);
  return {
    status: res.status,
    payload: created
      ? (JSON.parse(created.payload) as {
          original: { version?: number; summary?: string[]; config?: unknown };
          updated: { version?: number; summary?: string[]; config?: typeof CONFIG };
        })
      : null,
  };
}

describe('a change to a program, as the checker sees it', () => {
  it('summarises only the lines that differ, with the full settings alongside', async () => {
    const { status, payload } = await submitChange({ config: { ...CONFIG, holdDays: 7 } });

    expect(status).toBe(201);
    expect(payload?.original.summary).toHaveLength(1);
    expect(payload?.original.summary?.[0]).toMatch(/^Hold: 3 day/);
    expect(payload?.updated.summary).toHaveLength(1);
    expect(payload?.updated.summary?.[0]).toMatch(/^Hold: 7 day/);
    expect(payload?.original.version).toBe(2);
    expect(payload?.updated.version).toBe(3);
    expect(payload?.updated.config?.holdDays).toBe(7);
    expect(payload?.updated.config?.commissionRules).toHaveLength(1);
  });

  it('keeps the whole summary when a change shows in no line', async () => {
    const hiddenChange = {
      ...CONFIG,
      commissionRules: [{ ...CONFIG.commissionRules[0]!, id: 'renamed-id' }],
    };
    const { status, payload } = await submitChange({ config: hiddenChange });

    expect(status).toBe(201);
    expect(payload?.updated.summary?.length).toBeGreaterThan(1);
    expect(payload?.updated.summary).toEqual(payload?.original.summary);
  });

  it('carries no settings when only the name changes', async () => {
    const { status, payload } = await submitChange({ name: 'Agent network', config: CONFIG });

    expect(status).toBe(201);
    expect(payload?.updated).not.toHaveProperty('summary');
    expect(payload?.updated).not.toHaveProperty('config');
  });
});
