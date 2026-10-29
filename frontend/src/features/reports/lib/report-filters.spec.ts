import { endOfDay } from 'date-fns';
import { describe, expect, it } from 'vitest';
import {
  filtersQuery,
  parseFilters,
  periodBounds,
  periodParams,
  reportQuery,
  type ReportFilters,
} from './report-filters';

const parse = (query: string) => parseFilters(new URLSearchParams(query));

describe('report filters in the URL', () => {
  it('defaults everything a URL leaves out, and writes defaults back as nothing', () => {
    const filters = parse('');
    expect(filters).toEqual({
      tab: 'loans',
      timeframe: 'overall',
      providerId: '',
      search: '',
      status: undefined,
      page: 1,
      pageSize: 50,
    });
    expect(filtersQuery({ ...filters, providerId: 'all' }, 'all')).toBe('');
  });

  it('round-trips a shared view', () => {
    const query =
      'tab=aging&timeframe=custom&from=2026-10-01&to=2026-10-15&provider=p1&q=0911&status=overdue&page=3&pageSize=100&sort=daysOverdue%3Adesc';
    const filters = parse(query);
    expect(filters).toMatchObject({
      tab: 'aging',
      timeframe: 'custom',
      from: '2026-10-01',
      to: '2026-10-15',
      providerId: 'p1',
      search: '0911',
      status: 'overdue',
      page: 3,
      pageSize: 100,
      sort: { by: 'daysOverdue', dir: 'desc' },
    });
    expect(filtersQuery(filters, 'all')).toBe(query);
  });

  it('ignores what it does not know', () => {
    const filters = parse(
      'tab=nope&timeframe=hourly&status=late&page=-2&pageSize=7&sort=total:sideways',
    );
    expect(filters).toMatchObject({
      tab: 'loans',
      timeframe: 'overall',
      status: undefined,
      page: 1,
      pageSize: 50,
    });
    expect(filters.sort).toBeUndefined();
    // A custom range without its first day is no range; a reversed one is one day.
    expect(parse('timeframe=custom').timeframe).toBe('overall');
    expect(parse('timeframe=custom&from=2026-10-09&to=2026-10-01')).toMatchObject({
      from: '2026-10-09',
      to: '2026-10-09',
    });
  });
});

describe('report periods', () => {
  const now = new Date(2026, 9, 29, 15, 30);

  it('are worked out on the local calendar', () => {
    expect(periodBounds({ timeframe: 'daily' }, now)).toEqual({
      from: new Date(2026, 9, 29),
      to: endOfDay(new Date(2026, 9, 29)),
    });
    expect(periodBounds({ timeframe: 'weekly' }, now).from).toEqual(new Date(2026, 9, 26));
    expect(periodBounds({ timeframe: 'semiAnnually' }, now).from).toEqual(new Date(2026, 6, 1));
    expect(periodBounds({ timeframe: 'overall' }, now)).toEqual({});
    expect(
      periodBounds({ timeframe: 'custom', from: '2026-10-01', to: '2026-10-15' }, now),
    ).toEqual({ from: new Date(2026, 9, 1), to: endOfDay(new Date(2026, 9, 15)) });
  });

  it('travel as instants with the UTC offset', () => {
    const params = periodParams({ timeframe: 'monthly' }, now);
    expect(params).toEqual({
      timeframe: 'monthly',
      from: new Date(2026, 9, 1).toISOString(),
      to: endOfDay(new Date(2026, 9, 31)).toISOString(),
      tzOffset: String(-now.getTimezoneOffset()),
    });
    expect(periodParams({ timeframe: 'overall' }, now)).toEqual({
      timeframe: 'overall',
      tzOffset: String(-now.getTimezoneOffset()),
    });
  });
});

describe('reportQuery', () => {
  it('carries provider, period, paging, search, order and extras', () => {
    const filters: ReportFilters = {
      ...parse(''),
      providerId: 'p1',
      search: '0911',
      page: 2,
      sort: { by: 'dueDate', dir: 'asc' },
    };
    expect(reportQuery(filters, { status: 'paid', type: undefined })).toMatchObject({
      providerId: 'p1',
      timeframe: 'overall',
      page: '2',
      pageSize: '50',
      search: '0911',
      sortBy: 'dueDate',
      sortDir: 'asc',
      status: 'paid',
    });
    expect(reportQuery(filters)).not.toHaveProperty('type');
  });
});
