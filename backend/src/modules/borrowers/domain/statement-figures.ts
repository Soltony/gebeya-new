/* Moved from Loan/src/lib/statement-figures.ts (Credit_scoring branch): the stored-figures helpers, unchanged (fetching in infrastructure/scripts/statement-figures.script.ts). */
import type { computeMetrics } from './statement-utils.js';

/**
 * @fileOverview Statement figures used by scoring (average deposit, airtime use, ...).
 *
 * The figures are computed from the complete months before today (see computeMetrics) and stored
 * as `statementFigures` inside the borrower's customer-info copy - no statement tables. The
 * transactions themselves stay in the data API's shared store.
 */

export type StatementFigures = ReturnType<typeof computeMetrics> & {
  accountNumber: string;
  periodStart: string; // YYYYMMDD
  periodEnd: string; // YYYYMMDD
  transactionCount: number;
  computedAt: string; // ISO time the figures were computed
  odsFetchedAt: string | null; // when the data API read the statement from ODS, if it said
  definitionsVersion?: string; // the statement parameters `custom` was computed with
};

export type StatementRefreshResult =
  | { ok: true; outcome: 'fresh' | 'saved'; figures: StatementFigures }
  | {
      ok: false;
      reason: 'disabled' | 'no-customer-info' | 'account-changed' | 'recent-failure' | 'busy' | 'upstream';
      status?: number;
      body?: string | null;
    };

/**
 * Whether statements are fetched at all. STATEMENT_FIGURES_ENABLED=true/false decides; when it is
 * not set, only with the shared data API (CUSTOMER_DATA_API_URL), because statement fetching
 * through the bank middleware had been switched off before (January 2026, reason not recorded).
 */
export function statementFiguresEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
  const flag = env.STATEMENT_FIGURES_ENABLED?.trim().toLowerCase();
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return Boolean(env.CUSTOMER_DATA_API_URL?.trim());
}

/** The newest stored figures for `accountNumber` among parsed customer-info payloads. */
export function figuresForAccount(
  payloads: Array<Record<string, any> | null>,
  accountNumber: string
): StatementFigures | null {
  let best: StatementFigures | null = null;
  for (const payload of payloads) {
    const figures = payload?.statementFigures;
    if (!figures || typeof figures !== 'object' || String(figures.accountNumber) !== accountNumber) continue;
    if (!best || String(figures.computedAt) > String(best.computedAt)) best = figures;
  }
  return best;
}

/**
 * The figures under the field names scoring rules use. `includeCustom` adds the defined statement
 * parameters; leave it off when their definitions changed after the figures were computed.
 */
export function statementFiguresForScoring(figures: StatementFigures, includeCustom = true): Record<string, any> {
  return {
    ...(includeCustom ? figures.custom ?? {} : {}),
    monthsAtEbirr: figures.monthsAtEbirr,
    txCountRelevant: figures.txCountRelevant,
    billPaymentsCount: figures.billPaymentsCount,
    avgMonthlyDeposit: figures.avgMonthlyDeposit,
    avgUniqueDepositSources: figures.avgUniqueDepositSources,
    avgMonthlyAirtimeCount: figures.avgMonthlyAirtimeCount,
    avgMonthlyAirtimeValue: figures.avgMonthlyAirtimeValue,
    withdrawalToDepositRatio: figures.withdrawalToDepositRatio,
    avgBalance: figures.avgBalance,
    accountMetricsRaw: figures.derived ?? {},
  };
}

function ymd(d: Date) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/** The months the figures cover: `months` complete months, ending with last month. */
export function figureWindow(months: number, today = new Date()) {
  const firstDay = new Date(today.getFullYear(), today.getMonth() - months, 1);
  const lastDay = new Date(today.getFullYear(), today.getMonth(), 0); // last day of last month
  return { periodStart: ymd(firstDay), periodEnd: ymd(lastDay), asOf: ymd(today) };
}
