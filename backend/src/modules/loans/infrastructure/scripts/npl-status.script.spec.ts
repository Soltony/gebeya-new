import { describe, expect, it, vi } from 'vitest';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { nplDueBefore, nplStatusScript } from './npl-status.script.js';

/** The business day of these runs (start of day). */
const AS_OF = new Date(2026, 10, 18);

/**
 * One provider with the given threshold and these unpaid loans; the fake
 * database answers `loan.findMany` with the loans its `dueDate.lt` lets through.
 */
function run(nplThresholdDays: number, loans: Array<{ borrowerId: string; dueDate: Date }>) {
  const loanFindMany = vi.fn(({ where }: { where: { dueDate: { lt: Date } } }) =>
    Promise.resolve(loans.filter((l) => l.dueDate < where.dueDate.lt)),
  );
  const updateMany = vi.fn(({ where }: { where: { id: { in: string[] } } }) =>
    Promise.resolve({ count: where.id.in.length }),
  );
  const deps = {
    prisma: {
      loanProvider: {
        findMany: vi.fn(() =>
          Promise.resolve([{ id: 'provider-1', nplThresholdDays, products: [{ id: 'product-1' }] }]),
        ),
      },
      loan: { findMany: loanFindMany },
      borrower: {
        findMany: vi.fn(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(where.id.in.map((id) => ({ id }))),
        ),
        updateMany,
      },
    },
    console: { warn: vi.fn(), error: vi.fn(), log: vi.fn() },
    sendSms: vi.fn(() => Promise.resolve({ ok: true })),
    getAsOfDate: () => AS_OF,
  } as unknown as ScriptDeps;
  return { result: nplStatusScript(deps).updateNplStatusJob(), loanFindMany, updateMany, deps };
}

const day = (offset: number) => new Date(2026, 10, 18 + offset, 10, 30);

describe('NPL status job', () => {
  it('counts the threshold from the due date, on the business day', async () => {
    const { result, loanFindMany } = run(60, []);
    await result;
    expect(loanFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          repaymentStatus: 'Unpaid',
          dueDate: { lt: nplDueBefore(AS_OF, 60) },
        }),
      }),
    );
    expect(nplDueBefore(AS_OF, 60)).toEqual(new Date(2026, 8, 19));
  });

  it('with a threshold of 0 flags overdue loans only, not ones still to be repaid', async () => {
    const { result, updateMany } = run(0, [
      { borrowerId: 'overdue', dueDate: day(-1) },
      { borrowerId: 'due-today', dueDate: day(0) },
      { borrowerId: 'not-yet-due', dueDate: day(20) },
    ]);
    expect(await result).toMatchObject({ updatedCount: 1 });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['overdue'] } },
      data: { status: 'NPL' },
    });
  });

  it('with a threshold of 60 flags loans more than 60 days past due', async () => {
    const { result, updateMany } = run(60, [
      { borrowerId: 'sixty-one-days', dueDate: day(-61) },
      { borrowerId: 'sixty-days', dueDate: day(-60) },
      { borrowerId: 'ten-days', dueDate: day(-10) },
    ]);
    expect(await result).toMatchObject({ updatedCount: 1 });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['sixty-one-days'] } },
      data: { status: 'NPL' },
    });
  });

  it('skips a provider whose stored threshold is not a valid number of days', async () => {
    const { result, loanFindMany, deps } = run(-5, [{ borrowerId: 'b', dueDate: day(-1) }]);
    expect(await result).toMatchObject({ updatedCount: 0 });
    expect(loanFindMany).not.toHaveBeenCalled();
    expect(deps.console.warn).toHaveBeenCalled();
  });
});
