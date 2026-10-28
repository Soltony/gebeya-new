/* Moved from Loan/src/lib/statement-figures.ts (Credit_scoring branch): fetching and storing the figures, unchanged apart from `prisma`, `process.env` and the clients coming from ScriptDeps (the stored-figures helpers are in borrowers/domain/statement-figures.ts). */
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { parseStoredPayload, storedAccountNumber } from '#modules/borrowers/domain/customer-info-payload.js';
import type { DataFetchSettings } from '#modules/borrowers/domain/data-fetch-settings.js';
import {
  figureWindow,
  figuresForAccount,
  statementFiguresEnabled,
  statementFiguresForScoring,
  type StatementFigures,
  type StatementRefreshResult,
} from '#modules/borrowers/domain/statement-figures.js';
import {
  computeMetrics,
  normalizeStatementLines,
  parseAmount,
  type StatementParameterDefinition,
} from '#modules/borrowers/domain/statement-utils.js';
import { customerDataApiScript } from './customer-data-api.script.js';
import { customerInfoScript } from './customer-info.script.js';
import { dataFetchSettingsScript } from './data-fetch-settings.script.js';
import { runWithFetchSlot } from './fetch-queue.js';
import { definitionsVersion, statementParametersScript } from './statement-parameters.script.js';

/**
 * @fileOverview Statement figures used by scoring (average deposit, airtime use, ...).
 *
 * The first statement fetch of the day can take minutes, so /api/phone-accounts/fetch-customer
 * starts it in the background (see borrower-data-sync.script.ts) and scoring goes ahead without the
 * figures until they are stored; the dashboard then recalculates the limit.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 30 * 60 * 1000;

// Kept on globalThis as in Loan: one statement fetch per account at a time, and no retry storm
// while the API is down or refuses an account.
const state: { running: Map<string, Promise<StatementRefreshResult>>; lastFailure: Map<string, number> } =
  ((globalThis as any).__statementFigures ??= { running: new Map(), lastFailure: new Map() });

export function statementFiguresScript(deps: ScriptDeps) {
  const { prisma, console, env } = deps;
  const { fetchAccountStatement } = customerDataApiScript(deps);
  const { loadCustomerInfoCopies } = customerInfoScript(deps);
  const { loadDataFetchSettings } = dataFetchSettingsScript(deps);
  const { loadStatementParameters } = statementParametersScript(deps);

  /**
   * What scoring may use from the stored figures of `accountNumber`: nothing when there are none or
   * they are older than the Scoring Engine allows, and no statement-parameter values computed under
   * definitions that have changed since. Scoring goes ahead without them until the next refresh.
   */
  async function statementScoringData(
    payloads: Array<Record<string, any> | null>,
    accountNumber: string,
    now = Date.now()
  ): Promise<Record<string, any>> {
    const figures = figuresForAccount(payloads, accountNumber);
    if (!figures) return {};
    const settings = await loadDataFetchSettings();
    if (!(now - Date.parse(figures.computedAt) < settings.statementMaxAgeDays * DAY_MS)) return {};
    const customIsCurrent = figures.definitionsVersion === definitionsVersion(await loadStatementParameters());
    return statementFiguresForScoring(figures, customIsCurrent);
  }

  /**
   * Makes sure the borrower's stored figures for `accountNumber` are within the refresh interval set
   * in the Scoring Engine, fetching the statement if needed. Calls for the same account at the same
   * time share one fetch, and only a few fetches run at once (see fetch-queue.ts).
   * Needs the borrower's customer-info copy for this account, which holds the figures.
   */
  function refreshStatementFigures(borrowerId: string, accountNumber: string): Promise<StatementRefreshResult> {
    if (!statementFiguresEnabled(env)) return Promise.resolve({ ok: false, reason: 'disabled' });
    const key = `${borrowerId}|${accountNumber}`;
    let job = state.running.get(key);
    if (!job) {
      job = refresh(borrowerId, accountNumber, key).finally(() => state.running.delete(key));
      state.running.set(key, job);
    }
    return job;
  }

  /** The refresh running for this borrower's account right now, if any. */
  function statementRefreshInProgress(borrowerId: string, accountNumber: string): Promise<StatementRefreshResult> | null {
    return state.running.get(`${borrowerId}|${accountNumber}`) ?? null;
  }

  async function refresh(borrowerId: string, accountNumber: string, key: string): Promise<StatementRefreshResult> {
    const payloads = (await loadCustomerInfoCopies(borrowerId)).map((c) => parseStoredPayload(c.data));
    if (!payloads.some((p) => storedAccountNumber(p) === accountNumber)) {
      return { ok: false, reason: 'no-customer-info' };
    }

    // Figures are redone when they are past the refresh interval, when the statement parameters
    // changed, or when the Scoring Engine now asks for a different number of months.
    const [settings, definitions] = await Promise.all([loadDataFetchSettings(), loadStatementParameters()]);
    const version = definitionsVersion(definitions);
    const current = figuresForAccount(payloads, accountNumber);
    const currentIsFresh =
      current &&
      Date.now() - Date.parse(current.computedAt) < settings.statementRefreshDays * DAY_MS &&
      current.definitionsVersion === version &&
      current.derived?.monthsConsidered?.length === settings.statementMonths;
    if (currentIsFresh) {
      return { ok: true, outcome: 'fresh', figures: current! };
    }

    const failedAt = state.lastFailure.get(key);
    if (failedAt && Date.now() - failedAt < RETRY_AFTER_FAILURE_MS) {
      return { ok: false, reason: 'recent-failure' };
    }

    // The slow part runs a few at a time; the rest wait their turn (see fetch-queue.ts).
    return runWithFetchSlot<StatementRefreshResult>(
      () => fetchAndStore(borrowerId, accountNumber, key, settings, definitions, version),
      () => ({ ok: false, reason: 'busy' }),
      env
    );
  }

  async function fetchAndStore(
    borrowerId: string,
    accountNumber: string,
    key: string,
    settings: DataFetchSettings,
    definitions: StatementParameterDefinition[],
    version: string
  ): Promise<StatementRefreshResult> {
    // Whole months only, ending with last month: the current month is not finished, and this keeps
    // even 12 months inside the data API's 366-day limit.
    const { periodStart, periodEnd, asOf } = figureWindow(settings.statementMonths);

    const upstream = await fetchAccountStatement(accountNumber, periodStart, periodEnd);
    const info = upstream.ok ? (upstream.body?.details ?? upstream.body) : null;
    const isStatement = info && typeof info === 'object' && (info.statementDetails != null || info.CustomerAccount != null);
    if (!upstream.ok || !isStatement) {
      for (const [k, at] of state.lastFailure) if (Date.now() - at >= RETRY_AFTER_FAILURE_MS) state.lastFailure.delete(k);
      state.lastFailure.set(key, Date.now());
      const status = upstream.ok ? 502 : upstream.status;
      const body = upstream.ok ? JSON.stringify(upstream.body) : upstream.body;
      console.warn('[statement-figures] statement fetch failed', accountNumber, status, body);
      return { ok: false, reason: 'upstream', status, body };
    }
    state.lastFailure.delete(key);

    const lines = normalizeStatementLines(info.statementDetails);
    const figures: StatementFigures = {
      accountNumber,
      periodStart,
      periodEnd,
      transactionCount: lines.length,
      computedAt: new Date().toISOString(),
      odsFetchedAt: upstream.odsFetchedAt,
      definitionsVersion: version,
      ...computeMetrics(lines, asOf, parseAmount(info.OpeningBalance), definitions, settings.statementMonths),
    };

    // Re-read just before writing: the customer-info refresh may have rewritten the copy meanwhile.
    const latest = (await loadCustomerInfoCopies(borrowerId))
      .map((c) => ({ id: c.id, payload: parseStoredPayload(c.data) }))
      .filter((c) => storedAccountNumber(c.payload) === accountNumber);
    if (latest.length === 0) {
      return { ok: false, reason: 'account-changed' };
    }
    await prisma.$transaction(
      latest.map((c) =>
        prisma.provisionedData.update({
          where: { id: c.id },
          data: { data: JSON.stringify({ ...c.payload, statementFigures: figures }) },
        })
      )
    );
    return { ok: true, outcome: 'saved', figures };
  }

  return {
    statementFiguresEnabled: () => statementFiguresEnabled(env),
    statementScoringData,
    refreshStatementFigures,
    statementRefreshInProgress,
  };
}

export type StatementFiguresScript = ReturnType<typeof statementFiguresScript>;
