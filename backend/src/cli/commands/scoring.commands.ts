import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ScriptDepsFactory,
  type ScriptDeps,
} from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  parseStoredPayload,
  storedAccountNumber,
} from '#modules/borrowers/domain/customer-info-payload.js';
import { figureWindow, figuresForAccount } from '#modules/borrowers/domain/statement-figures.js';
import {
  computeMetrics,
  normalizeStatementLines,
  parseAmount,
} from '#modules/borrowers/domain/statement-utils.js';
import { customerDataApiScript } from '#modules/borrowers/infrastructure/scripts/customer-data-api.script.js';
import { customerInfoScript } from '#modules/borrowers/infrastructure/scripts/customer-info.script.js';
import { dataFetchSettingsScript } from '#modules/borrowers/infrastructure/scripts/data-fetch-settings.script.js';
import { statementFiguresScript } from '#modules/borrowers/infrastructure/scripts/statement-figures.script.js';
import { statementParametersScript } from '#modules/borrowers/infrastructure/scripts/statement-parameters.script.js';
import {
  eligibilityScript,
  type EligibilityOutcome,
} from '#modules/loans/infrastructure/scripts/eligibility.script.js';
import type { CliCommand } from '../kernel/command.js';
import { ExitCode, UsageError } from '../kernel/errors.js';
import type { Output } from '../kernel/output.js';

/*
 * Credit scoring diagnostics, moved from Loan's Credit_scoring branch
 * (scripts/show-score.ts, check-data-fetch.ts, compare-statement-figures.ts).
 * They run the same scripts the backend runs, so what they show is what
 * borrowers get.
 */

const DAY_MS = 864e5;
const money = (v: number | null | undefined) =>
  v == null ? '-' : Math.round(v).toLocaleString('en-US');
const show = (v: unknown) =>
  v === undefined || v === null
    ? 'NO VALUE'
    : typeof v === 'number'
      ? String(Math.round(v * 100) / 100)
      : JSON.stringify(v);

const deps = (get: <T>(token: unknown) => T): ScriptDeps =>
  get<ScriptDepsFactory>(ScriptDepsFactory).create('ScoringCli');

/** A phone typed the local way (0911223344) as borrowers are stored (251911223344). */
const phoneOf = (value: string | undefined) => {
  const typed = (value ?? '').replace(/\s+/g, '');
  return /^0?9\d{8}$/.test(typed) ? `251${typed.slice(-9)}` : typed;
};

// ── scoring:show-score ─────────────────────────────────────────────────────────

const showScore: CliCommand = {
  name: 'scoring:show-score',
  summary: 'Why a borrower gets the score and limit they get, product by product',
  description: [
    "The borrower's statement figures and whether scoring may use them, then for each",
    'product: the scoring version it uses, every parameter with the borrower value, the',
    'rule that counted and its points, the tiers and the answer the mini app gets. Ends',
    'with the scoring changes still awaiting approval. Read-only: nothing is fetched or',
    'changed. Shows customer data, so it is recorded in the audit trail.',
  ].join('\n'),
  options: [
    {
      name: 'phone',
      type: 'string',
      valueName: 'number',
      description: 'Borrower phone (2519… or 09…)',
      required: true,
    },
    { name: 'product', type: 'string', valueName: 'name|id', description: 'Only this product' },
  ],
  examples: [
    'scoring:show-score --phone 251911223344',
    'scoring:show-score --phone 0911223344 --product "Salary Loan"',
  ],
  audit: { action: 'CLI_SCORING_SHOW_SCORE', category: 'DATA_ACCESS', resourceType: 'Borrower' },
  async run({ get, options, out, auditTarget }) {
    const phone = phoneOf(options.string('phone'));
    if (!/^\d{9,15}$/.test(phone))
      throw new UsageError('Pass a phone number: --phone 251911223344');
    auditTarget(phone);
    const d = deps(get);
    const { prisma } = d;

    const borrower = await prisma.borrower.findUnique({
      where: { id: phone },
      select: { status: true },
    });
    if (!borrower) {
      out.emit({ phone, borrower: null }, () =>
        out.warn(`${phone} is not a borrower yet (created when they first open the mini app).`),
      );
      return ExitCode.OK;
    }
    const active = await prisma.phoneAccount.findFirst({
      where: { phoneNumber: phone, isActive: true },
      select: { accountNumber: true },
    });

    const settings = await dataFetchSettingsScript(d).loadDataFetchSettings();
    const figuresScript = statementFiguresScript(d);
    const payloads = (await customerInfoScript(d).loadCustomerInfoCopies(phone)).map((c) =>
      parseStoredPayload(c.data),
    );
    const figures = active?.accountNumber
      ? figuresForAccount(payloads, active.accountNumber)
      : null;
    const used = active?.accountNumber
      ? await figuresScript.statementScoringData(payloads, active.accountNumber)
      : {};

    const productFilter = options.string('product');
    const products = await prisma.loanProduct.findMany({
      where: productFilter ? { OR: [{ id: productFilter }, { name: productFilter }] } : {},
      select: { id: true, name: true, providerId: true, provider: { select: { name: true } } },
    });
    if (productFilter && products.length === 0) {
      throw new UsageError(`No product with the name or id "${productFilter}"`);
    }

    const { checkLoanEligibilityWithScoring } = eligibilityScript(d);
    const versions = new Map<string, number>();
    for (const providerId of new Set(products.map((p) => p.providerId))) {
      const history = await prisma.scoringConfigurationHistory.findMany({
        where: { providerId },
        orderBy: { savedAt: 'asc' },
        select: { id: true },
      });
      history.forEach((h, i) => versions.set(h.id, i + 1));
    }
    const results: Array<
      EligibilityOutcome & {
        product: string;
        provider: string;
        version: number | null;
        tiers: Array<{ fromScore: number; toScore: number; loanAmount: number }>;
      }
    > = [];
    for (const product of products) {
      const outcome = await checkLoanEligibilityWithScoring(phone, product.providerId, product.id);
      const tiers = await prisma.loanAmountTier.findMany({
        where: { productId: product.id },
        orderBy: { fromScore: 'asc' },
        select: { fromScore: true, toScore: true, loanAmount: true },
      });
      results.push({
        product: product.name,
        provider: product.provider.name,
        version: outcome.scoring?.scoringConfigId
          ? (versions.get(outcome.scoring.scoringConfigId) ?? null)
          : null,
        ...outcome,
        tiers,
      });
    }

    const pending = await prisma.pendingChange.findMany({
      where: {
        status: 'PENDING',
        entityType: {
          in: ['ScoringRules', 'LoanProduct', 'StatementParameter', 'LoanCycleConfig'],
        },
      },
      select: { entityType: true, changeType: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });

    const report = {
      phone,
      status: borrower.status,
      activeAccount: active?.accountNumber ?? null,
      statementFetching: figuresScript.statementFiguresEnabled(),
      figures: figures
        ? {
            computedAt: figures.computedAt,
            ageDays: (Date.now() - Date.parse(figures.computedAt)) / DAY_MS,
            period: `${figures.periodStart}-${figures.periodEnd}`,
            transactionCount: figures.transactionCount,
            usedForScoring: Object.keys(used).length > 0,
          }
        : null,
      statementValues: used,
      products: results,
      pending,
    };

    out.emit(report, () => {
      out.heading(`Borrower ${phone}`);
      out.keyValues([
        ['Status', borrower.status],
        ['Active account', report.activeAccount ?? 'NONE - statement figures cannot be used'],
        [
          'Statement fetching',
          report.statementFetching
            ? 'ON'
            : 'OFF (CUSTOMER_DATA_API_URL / STATEMENT_FIGURES_ENABLED)',
        ],
      ]);
      out.heading('Statement figures');
      if (!report.figures) {
        out.warn(
          'None stored for the active account: the background statement fetch has not succeeded yet.',
        );
      } else {
        out.line(
          `  computed ${report.figures.ageDays.toFixed(1)} days ago from ${report.figures.period}, ${report.figures.transactionCount} transactions`,
        );
        if (!report.figures.usedForScoring) {
          out.warn(`Not used for scoring: older than ${settings.statementMaxAgeDays} days.`);
        }
        for (const [field, value] of Object.entries(used)) {
          if (field !== 'accountMetricsRaw') out.line(`  ${field.padEnd(26)} ${show(value)}`);
        }
      }
      for (const r of results) {
        out.heading(`${r.provider} › ${r.product}`);
        out.line(
          `  ${r.version ? `scoring version ${r.version}` : r.scoring ? "the provider's current rules (no version applied)" : 'not scored'}`,
        );
        for (const p of r.scoring?.breakdown ?? []) {
          const rule = p.rule ? `${p.rule.condition} ${p.rule.value}` : 'no rule matched';
          out.line(
            `  ${p.parameter.padEnd(26)} ${show(p.value).padEnd(16)} ${rule.padEnd(24)} ${p.points}/${p.weight}`,
          );
        }
        if (r.tiers.length === 0)
          out.warn('No approved amount tiers: every score gets a limit of 0.');
        for (const t of r.tiers) {
          const here = r.score >= t.fromScore && r.score <= t.toScore;
          out.line(
            `  ${here ? '->' : '  '} score ${t.fromScore}-${t.toScore}: ${t.loanAmount.toLocaleString('en-US')}`,
          );
        }
        out.line(
          `  score ${r.score} | ${r.isEligible ? 'eligible' : 'NOT eligible'}, limit ${r.maxLoanAmount.toLocaleString('en-US')} | "${r.reason}"`,
        );
      }
      out.heading('Changes awaiting approval (not used until approved)');
      if (pending.length === 0) out.line('  none');
      for (const c of pending) {
        out.line(
          `  ${c.entityType} ${c.changeType}, submitted ${c.createdAt.toISOString().slice(0, 16).replace('T', ' ')}`,
        );
      }
    });
    return ExitCode.OK;
  },
};

// ── scoring:check-data-fetch ───────────────────────────────────────────────────

type Check = { level: 'ok' | 'warn' | 'fail' | 'info'; message: string };

/** Fields the bank middleware used to return that the data API may not. */
const EXTRA_FIELDS = ['Branchcode', 'Kebele', 'Tinno'];

const loginHint = (status: number) =>
  status === 401
    ? ' - the data API refused the login: CUSTOMER_DATA_API_USERNAME / _PASSWORD must equal its API_USERNAME / API_PASSWORD'
    : '';

const checkDataFetch: CliCommand = {
  name: 'scoring:check-data-fetch',
  summary: 'Check that customer info and statements can be fetched for an account',
  description: [
    'Reads the settings, fetches the customer info and the statement of one account,',
    'computes the figures and shows what WOULD be stored, without touching any',
    "customer's data. Use it on a server before switching fetching on for everyone.",
    'With --phone it also shows what is stored for that borrower; with --write it does',
    'the real refresh for that borrower (their stored copy is updated).',
  ].join('\n'),
  options: [
    {
      name: 'account',
      type: 'string',
      valueName: 'number',
      description: 'Account number',
      required: true,
    },
    {
      name: 'phone',
      type: 'string',
      valueName: 'number',
      description: 'Borrower phone, to see (or refresh) their stored data',
    },
    {
      name: 'write',
      type: 'boolean',
      description: 'Refresh the borrower’s stored data for real (needs --phone)',
    },
  ],
  examples: [
    'scoring:check-data-fetch --account 7000101737506',
    'scoring:check-data-fetch --account 7000101737506 --phone 251911223344 --write --reason "CHG-3105"',
  ],
  mutates: (options) => options.flag('write'),
  audit: {
    action: 'CLI_SCORING_CHECK_DATA_FETCH',
    category: 'DATA_ACCESS',
    resourceType: 'Account',
  },
  async run({ get, options, out, auditTarget }) {
    const account = (options.string('account') ?? '').trim();
    if (!/^\d{6,19}$/.test(account))
      throw new UsageError('Pass an account number: --account 7000101737506');
    const phone = options.has('phone') ? phoneOf(options.string('phone')) : '';
    if (options.flag('write') && !phone) throw new UsageError('--write needs --phone');
    auditTarget(account, { phone: phone || null, write: options.flag('write') });

    const d = deps(get);
    const { env, prisma } = d;
    const api = customerDataApiScript(d);
    const settings = await dataFetchSettingsScript(d).loadDataFetchSettings();
    const definitions = await statementParametersScript(d).loadStatementParameters();
    const figuresScript = statementFiguresScript(d);
    const info = customerInfoScript(d);
    const checks: Check[] = [];
    const add = (level: Check['level'], message: string) => checks.push({ level, message });

    const base = env.CUSTOMER_DATA_API_URL?.trim();
    add(
      'info',
      `customer data comes from ${base ? `the data API at ${base}` : 'the bank middleware (CUSTOMER_DATA_API_URL is not set)'}`,
    );
    if (base && !(env.CUSTOMER_DATA_API_USERNAME && env.CUSTOMER_DATA_API_PASSWORD)) {
      add(
        'fail',
        'CUSTOMER_DATA_API_USERNAME and CUSTOMER_DATA_API_PASSWORD are not both set, so no login is sent',
      );
    }
    if (figuresScript.statementFiguresEnabled()) add('ok', 'statement fetching is ON');
    else
      add(
        'warn',
        'statement fetching is OFF (STATEMENT_FIGURES_ENABLED / CUSTOMER_DATA_API_URL); this check still works',
      );
    add(
      'info',
      `${settings.statementMonths} months of statement | fetched every ${settings.statementRefreshDays} days | used for ${settings.statementMaxAgeDays} days | customer info ${settings.customerInfoRefreshDays === 0 ? 'fetched once' : `every ${settings.customerInfoRefreshDays} days`}`,
    );
    add(
      'info',
      `statement parameters: ${definitions.length ? definitions.map((x) => x.field).join(', ') : 'none'}`,
    );

    let started = Date.now();
    const customer = await api.fetchCustomerInfo(account);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (!customer.ok) {
      add(
        'fail',
        `could not fetch customer info (${customer.status})${loginHint(customer.status)}: ${customer.body ?? ''}`,
      );
    } else {
      const body = customer.body as Record<string, unknown> | null;
      const detail = (body?.['detail'] ?? body?.['details']) as Record<string, unknown> | undefined;
      if (!detail || typeof detail !== 'object') {
        add(
          'fail',
          `the answer has no customer details: ${JSON.stringify(customer.body)?.slice(0, 200)}`,
        );
      } else {
        add(
          'ok',
          `customer info fetched in ${seconds}s (source: ${customer.source ?? 'middleware'})`,
        );
        const missing = EXTRA_FIELDS.filter((f) => !(f in detail));
        if (missing.length)
          add(
            'warn',
            `fields not returned: ${missing.join(', ')} (branch reports need Branchcode)`,
          );
        add('info', `fields: ${Object.keys(detail).join(', ')}`);
      }
    }

    const { periodStart, periodEnd, asOf } = figureWindow(settings.statementMonths);
    started = Date.now();
    const statement = await api.fetchAccountStatement(account, periodStart, periodEnd);
    const statementSeconds = (Date.now() - started) / 1000;
    type StatementInfo = {
      statementDetails?: Array<Record<string, unknown>> | Record<string, unknown> | null;
      OpeningBalance?: unknown;
    };
    const statementBody = statement.ok
      ? (statement.body as StatementInfo & { details?: StatementInfo })
      : null;
    const details: StatementInfo | null = statementBody?.details ?? statementBody;
    let wouldStore: ReturnType<typeof computeMetrics> | null = null;
    if (!statement.ok || !details || typeof details !== 'object') {
      add(
        'fail',
        `could not fetch the statement for ${periodStart}-${periodEnd} (${statement.ok ? 502 : statement.status})${statement.ok ? '' : loginHint(statement.status)}`,
      );
    } else {
      const lines = normalizeStatementLines(details.statementDetails);
      add(
        'ok',
        `statement fetched in ${statementSeconds.toFixed(1)}s: ${lines.length} transactions (source: ${statement.source ?? 'middleware'})`,
      );
      if (statementSeconds > 60)
        add('warn', 'that is slow; the first fetch of an account is the slow one');
      if (lines.length === 0)
        add('warn', 'no transactions in these months: every figure will be zero');
      const withDescription = lines.filter((l) => l.description).length;
      if (lines.length && withDescription === 0)
        add('fail', 'no transaction has a description: keyword-based figures cannot work');
      wouldStore = computeMetrics(
        lines,
        asOf,
        parseAmount(details.OpeningBalance),
        definitions,
        settings.statementMonths,
      );
    }

    let stored: Record<string, unknown> | null = null;
    if (phone) {
      const payloads = (await info.loadCustomerInfoCopies(phone)).map((c) =>
        parseStoredPayload(c.data),
      );
      if (payloads.length === 0)
        add('warn', `${phone} has no customer-info copy yet (created when they open the mini app)`);
      else {
        const figures = figuresForAccount(payloads, account);
        stored = {
          accounts: payloads.map((p) => storedAccountNumber(p)),
          figuresComputedAt: figures?.computedAt ?? null,
          avgMonthlyDeposit: figures?.avgMonthlyDeposit ?? null,
        };
        if (!figures) add('warn', 'no stored figures for this account yet');
        else if (
          (Date.now() - Date.parse(figures.computedAt)) / DAY_MS >
          settings.statementMaxAgeDays
        ) {
          add('warn', 'stored figures are too old to be used for scoring');
        } else add('ok', `stored figures computed ${figures.computedAt}`);
      }
      if (options.flag('write')) {
        const config = await prisma.dataProvisioningConfig.findFirst({
          where: { name: 'ExternalCustomerInfo' },
        });
        const borrower = await prisma.borrower.findUnique({
          where: { id: phone },
          select: { id: true },
        });
        if (!config) add('fail', 'no ExternalCustomerInfo config exists');
        else if (!borrower) add('fail', `${phone} is not a borrower yet`);
        else {
          const synced = await info.syncCustomerInfo(phone, account, config.id);
          add(
            synced.ok ? 'ok' : 'fail',
            synced.ok
              ? `customer info: ${synced.outcome}`
              : `customer info failed (${synced.status})`,
          );
          const refreshed = await figuresScript.refreshStatementFigures(phone, account);
          add(
            refreshed.ok ? 'ok' : 'fail',
            refreshed.ok
              ? `statement figures: ${refreshed.outcome} (avgMonthlyDeposit ${money(refreshed.figures.avgMonthlyDeposit)})`
              : `statement figures not stored: ${refreshed.reason}`,
          );
        }
      }
    }

    const problems = checks.filter((c) => c.level === 'warn' || c.level === 'fail').length;
    out.emit({ account, checks, wouldStore, stored, problems }, () => {
      printChecks(out, checks);
      if (wouldStore) {
        out.heading('Figures that would be stored');
        out.line(`  months: ${wouldStore.derived.monthsConsidered.join(', ')}`);
        out.line(
          `  monthly income: ${wouldStore.derived.monthlyDepositTotals.map(money).join(' | ')}`,
        );
        out.line(
          `  avgMonthlyDeposit ${money(wouldStore.avgMonthlyDeposit)} | avgBalance ${money(wouldStore.avgBalance)} | monthsAtEbirr ${wouldStore.monthsAtEbirr} | txCountRelevant ${wouldStore.txCountRelevant}`,
        );
        out.line(
          `  left out of income: loans ${money(wouldStore.derived.excludedFromDeposits.loanDisbursements)}, interest ${money(wouldStore.derived.excludedFromDeposits.interest)}, reversals ${money(wouldStore.derived.excludedFromDeposits.reversals)}`,
        );
      }
      if (problems === 0) out.success('All checks passed.');
      else out.warn(`${problems} thing(s) to look at above.`);
    });
    return checks.some((c) => c.level === 'fail') ? ExitCode.CHECK_FAILED : ExitCode.OK;
  },
};

function printChecks(out: Output, checks: Check[]) {
  for (const c of checks) {
    if (c.level === 'ok') out.success(c.message);
    else if (c.level === 'warn') out.warn(c.message);
    else if (c.level === 'fail') out.error(c.message);
    else out.line(`  ${c.message}`);
  }
}

// ── scoring:compare-figures ────────────────────────────────────────────────────

const FIGURES = [
  'avgMonthlyDeposit',
  'monthsAtEbirr',
  'txCountRelevant',
  'billPaymentsCount',
  'avgUniqueDepositSources',
  'avgMonthlyAirtimeCount',
  'avgMonthlyAirtimeValue',
  'withdrawalToDepositRatio',
  'avgBalance',
] as const;

const csvCell = (v: unknown) => {
  const s =
    v == null ? '' : typeof v === 'string' || typeof v === 'number' ? String(v) : JSON.stringify(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const percentile = (values: number[], p: number) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! : null;
};
const fmt = (v: number | null) =>
  v == null || !Number.isFinite(v)
    ? '-'
    : Math.abs(v) >= 100
      ? Math.round(v).toLocaleString('en-US')
      : v.toFixed(2);
const changedMuch = (oldV: number | null, newV: number | null) =>
  oldV == null || newV == null
    ? oldV !== newV
    : oldV === 0
      ? newV !== 0
      : Math.abs(newV - oldV) / Math.abs(oldV) > 0.2;

const compareFigures: CliCommand = {
  name: 'scoring:compare-figures',
  summary: 'Statement figures: the old calculation against the new one',
  description: [
    'For every account with a saved statement (AccountStatement, from before statement',
    'figures moved into the customer info), compares the figures scoring used then',
    '(AccountStatementMetrics) with what the current calculation gives for the same',
    'transactions. Use it to re-set scoring-rule thresholds on the figures. Writes one',
    'CSV row per account and prints the 10th / 50th / 90th percentile of each figure.',
  ].join('\n'),
  options: [
    {
      name: 'out',
      type: 'string',
      valueName: 'file',
      description: 'CSV file (default: statement-figures-comparison-<time>.csv)',
    },
  ],
  examples: ['scoring:compare-figures', 'scoring:compare-figures --out /tmp/figures.csv'],
  audit: {
    action: 'CLI_SCORING_COMPARE_FIGURES',
    category: 'DATA_ACCESS',
    resourceType: 'AccountStatement',
  },
  async run({ get, options, out, auditTarget }) {
    const { prisma } = deps(get);
    const statements = await prisma.accountStatement.findMany({
      select: {
        id: true,
        borrowerId: true,
        accountNumber: true,
        startDate: true,
        endDate: true,
        openingBalance: true,
      },
      orderBy: { fetchedAt: 'desc' },
    });
    // Newest statement per borrower and account.
    const seen = new Set<string>();
    const latest = statements.filter((s) => {
      const key = `${s.borrowerId}|${s.accountNumber}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const header = [
      'accountNumber',
      'fetchedUpTo',
      ...FIGURES.flatMap((f) => [`${f}_old`, `${f}_new`]),
    ];
    const rows: unknown[][] = [];
    const pairs: Record<
      string,
      Array<{ old: number | null; new: number | null }>
    > = Object.fromEntries(FIGURES.map((f) => [f, []]));
    for (const s of latest) {
      const [lines, old] = await Promise.all([
        prisma.accountStatementLine.findMany({
          where: { statementId: s.id },
          orderBy: { id: 'asc' },
        }),
        prisma.accountStatementMetrics.findFirst({
          where: {
            borrowerId: s.borrowerId,
            accountNumber: s.accountNumber,
            periodStart: s.startDate ?? '',
            periodEnd: s.endDate ?? '',
          },
        }),
      ]);
      if (!old) continue;
      const fresh = computeMetrics(lines, s.endDate ?? '', parseAmount(s.openingBalance));
      const row: unknown[] = [s.accountNumber, s.endDate];
      for (const f of FIGURES) {
        const o = (old as Record<string, unknown>)[f] as number | null;
        const n = (fresh as Record<string, unknown>)[f] as number | null;
        pairs[f]!.push({ old: o, new: n });
        row.push(o, n);
      }
      rows.push(row);
    }

    const file = resolve(
      options.string('out') ??
        `statement-figures-comparison-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`,
    );
    writeFileSync(file, [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'), 'utf8');
    auditTarget(null, { accounts: rows.length, file });

    const summary = FIGURES.map((f) => {
      const olds = pairs[f]!.map((p) => p.old).filter((v): v is number => v != null);
      const news = pairs[f]!.map((p) => p.new).filter((v): v is number => v != null);
      const band = (v: number[]) => [0.1, 0.5, 0.9].map((p) => fmt(percentile(v, p))).join(' / ');
      return {
        figure: f,
        old: band(olds),
        new: band(news),
        changed: `${pairs[f]!.filter((p) => changedMuch(p.old, p.new)).length} of ${pairs[f]!.length}`,
      };
    });
    out.emit({ accounts: rows.length, file, summary }, () => {
      out.success(`Compared ${rows.length} accounts. Per account: ${file}`);
      out.table(
        [
          { header: 'FIGURE', value: (r) => r.figure },
          { header: 'OLD P10 / P50 / P90', value: (r) => r.old, align: 'right' },
          { header: 'NEW P10 / P50 / P90', value: (r) => r.new, align: 'right' },
          { header: 'CHANGED >20%', value: (r) => r.changed, align: 'right' },
        ],
        summary,
      );
    });
    return ExitCode.OK;
  },
};

export const scoringCommands: readonly CliCommand[] = [showScore, checkDataFetch, compareFigures];
