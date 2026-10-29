import { endOfDay, startOfDay } from 'date-fns';
import { describe, expect, test } from 'vitest';
import {
  allRows,
  chunked,
  periodFilter,
  reportPage,
  reportPaging,
  reportPeriod,
  reportProvider,
  reportSort,
  reportTzOffset,
  timeframePeriod,
} from './report-params.js';

const params = (query: string) => new URLSearchParams(query);

describe('reportPeriod', () => {
  test('takes the instants the screen sends as they are', () => {
    const period = reportPeriod(
      params('from=2026-10-28T21:00:00.000Z&to=2026-10-29T20:59:59.999Z&timeframe=custom'),
    );
    expect(period.gte?.toISOString()).toBe('2026-10-28T21:00:00.000Z');
    expect(period.lte?.toISOString()).toBe('2026-10-29T20:59:59.999Z');
  });

  test('a bare date covers that whole day, and one bound alone is enough', () => {
    expect(reportPeriod(params('from=2026-10-01'))).toEqual({
      gte: startOfDay(new Date(2026, 9, 1)),
    });
    expect(reportPeriod(params('to=2026-10-31'))).toEqual({
      lte: endOfDay(new Date(2026, 9, 31)),
    });
  });

  test('falls back to the named timeframe, and to everything', () => {
    const now = new Date(2026, 9, 29, 15, 0);
    expect(reportPeriod(params('timeframe=monthly'), now)).toEqual({
      gte: new Date(2026, 9, 1),
      lte: endOfDay(new Date(2026, 9, 31)),
    });
    expect(reportPeriod(params('timeframe=overall'), now)).toEqual({});
    expect(reportPeriod(params('from=nonsense'), now)).toEqual({});
  });

  test('named timeframes', () => {
    const now = new Date(2026, 9, 29, 15, 0); // a Thursday in Q4, second half
    expect(timeframePeriod('daily', now)).toEqual({
      gte: startOfDay(now),
      lte: endOfDay(now),
    });
    expect(timeframePeriod('weekly', now).gte).toEqual(new Date(2026, 9, 26));
    expect(timeframePeriod('quarterly', now)).toEqual({
      gte: new Date(2026, 9, 1),
      lte: endOfDay(new Date(2026, 11, 31)),
    });
    expect(timeframePeriod('semiAnnually', now)).toEqual({
      gte: new Date(2026, 6, 1),
      lte: endOfDay(new Date(2026, 11, 31)),
    });
    expect(timeframePeriod('annually', now).gte).toEqual(new Date(2026, 0, 1));
  });

  test('periodFilter keeps only the bounds that are set', () => {
    expect(periodFilter({})).toBeUndefined();
    const gte = new Date();
    expect(periodFilter({ gte })).toEqual({ gte });
  });
});

describe('request parameters', () => {
  test('paging defaults, caps and ignores junk', () => {
    expect(reportPaging(params(''))).toEqual({ page: 1, pageSize: 50 });
    expect(reportPaging(params('page=3&pageSize=500'))).toEqual({ page: 3, pageSize: 200 });
    expect(reportPaging(params('page=abc&pageSize=-4'))).toEqual({ page: 1, pageSize: 50 });
  });

  test('sorts only by the columns a report supports', () => {
    const fallback = { by: 'date' as const, dir: 'desc' as const };
    expect(reportSort(params('sortBy=total&sortDir=asc'), ['date', 'total'], fallback)).toEqual({
      by: 'total',
      dir: 'asc',
    });
    expect(reportSort(params('sortBy=name;drop'), ['date', 'total'], fallback)).toBe(fallback);
  });

  test('provider scope: own provider wins, "all" means every provider', () => {
    expect(reportProvider({ loanProviderId: 'p1' }, 'p2')).toBe('p1');
    expect(reportProvider({ loanProviderId: null }, 'p2')).toBe('p2');
    expect(reportProvider({ loanProviderId: null }, 'all')).toBeNull();
    expect(reportProvider({ loanProviderId: null }, null)).toBeNull();
  });

  test("timezone offset: the browser's when valid, else the server's", () => {
    const now = new Date();
    expect(reportTzOffset(params('tzOffset=180'))).toBe(180);
    expect(reportTzOffset(params(''), now)).toBe(-now.getTimezoneOffset());
    expect(reportTzOffset(params('tzOffset=99999'), now)).toBe(-now.getTimezoneOffset());
    expect(reportTzOffset(params('tzOffset=1.5'), now)).toBe(-now.getTimezoneOffset());
  });

  test('chunks long IN lists', () => {
    expect(chunked([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunked([], 2)).toEqual([]);
  });
});

describe('allRows', () => {
  test('reads every page', async () => {
    const data = Array.from({ length: 7 }, (_, i) => i);
    const pages: number[] = [];
    const rows = await allRows(async (paging) => {
      pages.push(paging.page);
      const start = (paging.page - 1) * paging.pageSize;
      return reportPage(data.slice(start, start + paging.pageSize), data.length, paging);
    }, 3);
    expect(rows).toEqual(data);
    expect(pages).toEqual([1, 2, 3]);
  });
});
