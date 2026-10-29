import { describe, expect, test, vi } from 'vitest';
import type { Prisma } from '#generated/prisma/client.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { reportCollectionsRoute } from './collections.route.js';

describe('collections report', () => {
  test('groups per provider and day in SQL, pages and totals there', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        {
          providerId: 'p1',
          provider: 'NIb Bank',
          day: '2026-10-29',
          principal: 100,
          interest: 5,
          serviceFee: 10,
          penalty: 0,
          tax: 1.5,
          total: 116.5,
        },
      ])
      .mockResolvedValueOnce([
        {
          groups: 61,
          principal: 9000,
          interest: 1,
          serviceFee: 2,
          penalty: 3,
          tax: 4,
          total: 9010,
        },
      ]);
    const deps = fakeScriptDeps({
      prisma: { $queryRaw: queryRaw } as unknown as ScriptDeps['prisma'],
    });

    const gte = new Date('2026-09-30T21:00:00Z');
    const page = await reportCollectionsRoute(deps).query(
      { providerId: 'p1', period: { gte }, tzOffset: 180 },
      { page: 2, pageSize: 50 },
      { by: 'provider', dir: 'asc' },
    );

    expect(page).toEqual({
      data: [
        {
          providerId: 'p1',
          provider: 'NIb Bank',
          date: '2026-10-29',
          principal: 100,
          interest: 5,
          serviceFee: 10,
          penalty: 0,
          tax: 1.5,
          total: 116.5,
        },
      ],
      total: 61,
      page: 2,
      pageSize: 50,
      totalPages: 2,
      totals: { principal: 9000, interest: 1, serviceFee: 2, penalty: 3, tax: 4, total: 9010 },
    });

    const [rowsSql] = queryRaw.mock.calls[0] as [Prisma.Sql];
    const text = rowsSql.sql.replace(/\s+/g, ' ');
    expect(text).toContain('DATEADD(minute, 180, [je].[date])');
    // The sort column is not repeated by the tiebreakers (SQL Server refuses that).
    expect(text).toContain('ORDER BY [provider] ASC, [day] DESC, [providerId] ASC');
    expect(text).toContain('OFFSET 50 ROWS FETCH NEXT 50 ROWS ONLY');
    expect(rowsSql.values).toEqual([gte, 'p1']);
  });
});
