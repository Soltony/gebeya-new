import {
  endOfDay,
  endOfMonth,
  endOfQuarter,
  endOfWeek,
  endOfYear,
  format,
  isValid,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  startOfYear,
} from 'date-fns';
import type { LoanStatus, SortDir, TableSort } from '../types';

/**
 * The reports screen's filters and how they travel: in the page URL (so a
 * view can be shared and survives a reload) and as report route parameters.
 * Periods are worked out here, in the user's timezone, and sent as instants.
 */

export const REPORT_TABS = [
  { id: 'loans', label: 'Provider Loans' },
  { id: 'disbursements', label: 'Disbursements' },
  { id: 'repayments', label: 'Repayments' },
  { id: 'collections', label: 'Collections' },
  { id: 'direct-payments', label: 'Direct Payment' },
  { id: 'subscriptions', label: 'Subscription Report' },
  { id: 'utilization', label: 'Fund Utilization' },
  { id: 'aging', label: 'Aging' },
  { id: 'borrowers', label: 'Borrower Performance' },
  { id: 'national-bank', label: 'National Bank Reporting' },
] as const;

export type ReportTab = (typeof REPORT_TABS)[number]['id'];

/** What the search box looks for on each tab; tabs without an entry ignore it. */
export const SEARCH_PLACEHOLDERS: Partial<Record<ReportTab, string>> = {
  loans: 'Search by phone, account number or loan ID…',
  disbursements: 'Search by phone, account number or loan ID…',
  repayments: 'Search by phone, account number or loan ID…',
  'direct-payments': 'Search by transaction, order, phone, merchant or FT…',
  aging: 'Search overdue borrowers by phone or account number…',
  borrowers: 'Search by phone, account number or loan ID…',
  'national-bank': 'Search by phone, account number or loan ID…',
};

/** Workbook sheets of each tab's "Export this tab" (the subscription report has none). */
export const TAB_EXPORT_SHEETS: Partial<Record<ReportTab, string[]>> = {
  loans: ['loans'],
  disbursements: ['disbursements'],
  repayments: ['repayments'],
  collections: ['collections'],
  'direct-payments': ['directPayments'],
  utilization: ['utilization'],
  aging: ['aging', 'borrowerAging'],
  borrowers: ['borrowerPerformance'],
  'national-bank': ['nationalBank'],
};

export const TIMEFRAMES = [
  { value: 'daily', label: 'Today' },
  { value: 'weekly', label: 'This Week' },
  { value: 'monthly', label: 'This Month' },
  { value: 'quarterly', label: 'This Quarter' },
  { value: 'semiAnnually', label: 'This Half-Year' },
  { value: 'annually', label: 'This Year' },
  { value: 'custom', label: 'Custom Range' },
  { value: 'overall', label: 'Overall' },
] as const;

export type Timeframe = (typeof TIMEFRAMES)[number]['value'];

export const LOAN_STATUSES: Array<{ value: LoanStatus; label: string }> = [
  { value: 'current', label: 'Current' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'defaulted', label: 'Defaulted' },
  { value: 'paid', label: 'Paid' },
];

export const PAGE_SIZES = [25, 50, 100, 200];
const DEFAULT_PAGE_SIZE = 50;

export interface ReportFilters {
  tab: ReportTab;
  timeframe: Timeframe;
  /** Custom range: calendar days (yyyy-MM-dd) in the user's timezone. */
  from?: string;
  to?: string;
  /** A provider id or 'all'; '' (no choice made) = the user's default. */
  providerId: string;
  search: string;
  /** Loan status (Provider Loans and Borrower Performance). */
  status?: LoanStatus;
  page: number;
  pageSize: number;
  /** Unset: the report's own order. */
  sort?: TableSort;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function day(value: string | null | undefined): string | undefined {
  return value && DAY.test(value) && isValid(parseISO(value)) ? value : undefined;
}

function positive(value: string | null, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** The filters a page URL describes; anything missing or invalid takes its default. */
export function parseFilters(params: URLSearchParams): ReportFilters {
  const tab = REPORT_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'loans';
  const from = day(params.get('from'));
  const to = day(params.get('to'));
  let timeframe = TIMEFRAMES.find((t) => t.value === params.get('timeframe'))?.value ?? 'overall';
  // A custom range needs its first day.
  if (timeframe === 'custom' && !from) timeframe = 'overall';
  const pageSize = positive(params.get('pageSize'), DEFAULT_PAGE_SIZE);
  const [sortBy, sortDir] = (params.get('sort') ?? '').split(':');
  return {
    tab,
    timeframe,
    ...(timeframe === 'custom' && { from, to: to && to >= from! ? to : from }),
    providerId: params.get('provider') ?? '',
    search: params.get('q')?.trim() ?? '',
    status: LOAN_STATUSES.find((s) => s.value === params.get('status'))?.value,
    page: positive(params.get('page'), 1),
    pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULT_PAGE_SIZE,
    ...(sortBy &&
      (sortDir === 'asc' || sortDir === 'desc') && {
        sort: { by: sortBy, dir: sortDir as SortDir },
      }),
  };
}

/** The page URL's query string for the filters; defaults are left out. */
export function filtersQuery(filters: ReportFilters, defaultProvider: string): string {
  const params = new URLSearchParams();
  if (filters.tab !== 'loans') params.set('tab', filters.tab);
  if (filters.timeframe !== 'overall') params.set('timeframe', filters.timeframe);
  if (filters.timeframe === 'custom' && filters.from) {
    params.set('from', filters.from);
    if (filters.to && filters.to !== filters.from) params.set('to', filters.to);
  }
  if (filters.providerId && filters.providerId !== defaultProvider) {
    params.set('provider', filters.providerId);
  }
  if (filters.search) params.set('q', filters.search);
  if (filters.status) params.set('status', filters.status);
  if (filters.page > 1) params.set('page', String(filters.page));
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) params.set('pageSize', String(filters.pageSize));
  if (filters.sort) params.set('sort', `${filters.sort.by}:${filters.sort.dir}`);
  return params.toString();
}

export interface Period {
  from?: Date;
  to?: Date;
}

/** The period of the filters, in the user's timezone (`overall` is unbounded). */
export function periodBounds(
  filters: Pick<ReportFilters, 'timeframe' | 'from' | 'to'>,
  now: Date = new Date(),
): Period {
  switch (filters.timeframe) {
    case 'daily':
      return { from: startOfDay(now), to: endOfDay(now) };
    case 'weekly':
      return {
        from: startOfWeek(now, { weekStartsOn: 1 }),
        to: endOfWeek(now, { weekStartsOn: 1 }),
      };
    case 'monthly':
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case 'quarterly':
      return { from: startOfQuarter(now), to: endOfQuarter(now) };
    case 'semiAnnually': {
      const firstHalf = now.getMonth() < 6;
      return {
        from: startOfMonth(new Date(now.getFullYear(), firstHalf ? 0 : 6, 1)),
        to: endOfMonth(new Date(now.getFullYear(), firstHalf ? 5 : 11, 1)),
      };
    }
    case 'annually':
      return { from: startOfYear(now), to: endOfYear(now) };
    case 'custom': {
      if (!filters.from) return {};
      const from = parseISO(filters.from);
      return { from: startOfDay(from), to: endOfDay(parseISO(filters.to ?? filters.from)) };
    }
    default:
      return {};
  }
}

/** The period as report route parameters: the instants, and the user's UTC offset for day grouping. */
export function periodParams(
  filters: Pick<ReportFilters, 'timeframe' | 'from' | 'to'>,
  now: Date = new Date(),
): Record<string, string> {
  const { from, to } = periodBounds(filters, now);
  return {
    timeframe: filters.timeframe,
    ...(from && { from: from.toISOString() }),
    ...(to && { to: to.toISOString() }),
    tzOffset: String(-now.getTimezoneOffset()),
  };
}

/** Parameters of a paged report request: provider, period, search, page and sort. */
export function reportQuery(
  filters: ReportFilters,
  extra: Record<string, string | undefined> = {},
): Record<string, string> {
  const query: Record<string, string> = {
    providerId: filters.providerId,
    ...periodParams(filters),
    page: String(filters.page),
    pageSize: String(filters.pageSize),
  };
  if (filters.search) query.search = filters.search;
  if (filters.sort) {
    query.sortBy = filters.sort.by;
    query.sortDir = filters.sort.dir;
  }
  for (const [key, value] of Object.entries(extra)) if (value !== undefined) query[key] = value;
  return query;
}

/** How a custom range reads on the date button. */
export function rangeLabel(from: string, to?: string): string {
  const start = format(parseISO(from), 'LLL dd, y');
  return to && to !== from ? `${start} – ${format(parseISO(to), 'LLL dd, y')}` : start;
}
