/* Moved from gebeya/src/actions/eligibility.ts (see gebeya-core/infrastructure/script-deps.ts). Changed since:
   statement figures read as on Loan's Credit_scoring branch; each product scored with the configuration
   applied to it; eligibility allow-lists kept out of scoring data; "loans paid on time / late / early"
   counting the last five repaid loans; the score breakdown kept for the decision record. */
import { salaryAdvanceScript } from '#modules/loans/infrastructure/scripts/salary-advance.script.js';
import {
  scoreParameters,
  type ParameterScore,
  type ScoreResult,
  type ScoringParameterLike,
} from '#modules/loans/domain/scoring-rules.js';
import { parseStoredPayload } from '#modules/borrowers/domain/customer-info-payload.js';
import { statementFiguresScript } from '#modules/borrowers/infrastructure/scripts/statement-figures.script.js';
import { type Loan, type LoanProduct, Prisma } from '#generated/prisma/client.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const toCamelCase = (str: string) => {
  if (!str) return '';
  // This regex handles various separators (space, underscore, hyphen) and capitalizes the next letter.
  return str
    .replace(/[^a-zA-Z0-9]+(.)?/g, (match, chr) => (chr ? chr.toUpperCase() : ''))
    .replace(/^./, (match) => match.toLowerCase());
};

/** Loan eligibility: active-loan rules, eligibility lists, salary advance, credit score, amount tiers and loan cycles. */
export function eligibilityScript(deps: ScriptDeps) {
  const { prisma, console, getPhoneNumbersForAccount } = deps;
  const { getSalaryEntryForProduct, computeAllowedFromSalary } = salaryAdvanceScript(deps);
  const { statementScoringData } = statementFiguresScript(deps);
  /**
   * @fileOverview Implements a loan eligibility check and credit scoring.
   *
   * - checkLoanEligibility - First checks for basic eligibility, then calculates a credit score to determine the maximum loan amount.
   * - recalculateScoreAndLoanLimit - Calculates a credit score for a given provider and returns the max loan amount.
   */

  /** Provisioned rows merged into one record keyed by camel-cased column names; the newest row wins per key. */
  function mergeProvisioned(entries: Array<{ id: string; data: string }>, into: Record<string, any>) {
    for (const entry of entries) {
      try {
        const parsed = JSON.parse(entry.data as string);
        // Some payloads are stored as { detail: { ...fields } } (from external API)
        // while others may be flat objects. Normalize by preferring `detail` when present.
        const sourceContent =
          parsed && typeof parsed === 'object' && parsed.detail && typeof parsed.detail === 'object'
            ? parsed.detail
            : parsed;

        const standardizedData: Record<string, any> = {};
        for (const key in sourceContent) {
          if (!Object.prototype.hasOwnProperty.call(sourceContent, key)) continue;
          let val = sourceContent[key];
          // Convert numeric-like strings to numbers so rules comparing numbers work.
          if (typeof val === 'string' && val.trim() !== '' && !isNaN(Number(val))) {
            const maybeNum = Number(val);
            // Only coerce if the string is an integer or float representation
            if (String(maybeNum) === val.trim() || /^\d+(\.\d+)?$/.test(val.trim())) {
              val = maybeNum;
            }
          }
          standardizedData[toCamelCase(key)] = val;
        }

        for (const key in standardizedData) {
          if (!Object.prototype.hasOwnProperty.call(into, key)) {
            into[key] = standardizedData[key];
          }
        }
      } catch (e) {
        console.error(`Failed to parse data for entry ${entry.id}:`, e);
      }
    }
    return into;
  }

  /**
   * The borrower's data: `data` for scoring and the loan cycle, `listData` for a product's
   * eligibility list. Eligibility allow-lists are product access lists, so only `listData` reads them.
   */
  async function getBorrowerDataForScoring(
    borrowerId: string,
    providerId: string,
  ): Promise<{ data: Record<string, any>; listData: Record<string, any> }> {
    // Borrowers are identified by phone number in the mini-app/USSD flows.
    // Some provisioned datasets (e.g., salary lists) may be uploaded keyed by AccountNumber.
    // To make scoring consistent, also merge provisioned data keyed by the borrower's active account.
    const activeAccount = await prisma.phoneAccount.findFirst({
      where: { phoneNumber: borrowerId, isActive: true },
      select: { accountNumber: true },
    });

    // Get all phone numbers linked to this account to support phone number changes
    // This ensures we find provisioned data and account info even after phone number update
    const allPhoneNumbersForAccount = await getPhoneNumbersForAccount(borrowerId);

    const borrowerIdsToFetch = Array.from(
      new Set(
        [...allPhoneNumbersForAccount, activeAccount?.accountNumber].filter((v): v is string =>
          Boolean(v && String(v).trim()),
        ),
      ),
    );

    // Load provisioned data for:
    // - ExternalCustomerInfo across all providers (shared customer info)
    // - any provider-scoped provisioning for the requested provider
    const provisionedDataEntries = await prisma.provisionedData.findMany({
      where: {
        borrowerId: { in: borrowerIdsToFetch },
        OR: [{ config: { name: 'ExternalCustomerInfo' } }, { config: { providerId } }],
      },
      include: {
        config: true,
        upload: { select: { purpose: true, LoanProduct: { select: { id: true }, take: 1 } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    // An upload is an allow-list when marked so, or when a product uses it as one (lists made
    // before uploads were marked, or by the original application).
    const isAllowList = (entry: (typeof provisionedDataEntries)[number]) =>
      entry.upload?.purpose === 'ELIGIBILITY' || (entry.upload?.LoanProduct.length ?? 0) > 0;

    const listData = mergeProvisioned(provisionedDataEntries, { id: borrowerId });
    const combinedData = mergeProvisioned(
      provisionedDataEntries.filter((entry) => !isAllowList(entry)),
      { id: borrowerId },
    );

    // Statement figures live in the customer-info copy (see statement-figures.script.ts) and only count
    // for the active account, when recent enough. Until the background fetch stores them, scoring
    // goes ahead without.
    const statementData = activeAccount?.accountNumber
      ? await statementScoringData(
          provisionedDataEntries.map((e) => parseStoredPayload(e.data as string)),
          activeAccount.accountNumber,
        )
      : {};
    for (const [key, value] of Object.entries(statementData)) {
      if (value != null) combinedData[key] = value;
    }

    // Fetch all previous loans across all phone numbers linked to this account
    // This ensures credit history is visible even after phone number changes
    const previousLoans = await prisma.loan.findMany({
      where: { borrowerId: { in: allPhoneNumbersForAccount } },
      select: { repaymentBehavior: true, disbursedDate: true },
    });

    combinedData['totalLoansCount'] = previousLoans.length;
    combinedData['loansOnTime'] = previousLoans.filter(
      (l) => l.repaymentBehavior === 'ON_TIME',
    ).length;
    combinedData['loansLate'] = previousLoans.filter((l) => l.repaymentBehavior === 'LATE').length;
    combinedData['loansEarly'] = previousLoans.filter(
      (l) => l.repaymentBehavior === 'EARLY',
    ).length;

    // Recent behaviour: how the last five repaid loans (newest disbursement first) were repaid.
    // repaymentBehavior is set when a loan is fully repaid, against the loan's due date.
    const lastRepaid = previousLoans
      .filter((l) => ['ON_TIME', 'LATE', 'EARLY'].includes(String(l.repaymentBehavior)))
      .sort((a, b) => b.disbursedDate.getTime() - a.disbursedDate.getTime())
      .slice(0, 5);
    combinedData['loansOnTimeTop5'] = lastRepaid.filter((l) => l.repaymentBehavior === 'ON_TIME').length;
    combinedData['loansLateTop5'] = lastRepaid.filter((l) => l.repaymentBehavior === 'LATE').length;
    combinedData['loansEarlyTop5'] = lastRepaid.filter((l) => l.repaymentBehavior === 'EARLY').length;

    return { data: combinedData, listData };
  }

  const asNumber = (value: unknown) => (typeof value === 'number' ? value : Number(value) || 0);

  /** A stored parameter (rules table or configuration history JSON) as the evaluator reads it. */
  function toScoringParameter(raw: any): ScoringParameterLike {
    return {
      name: String(raw?.name ?? ''),
      weight: asNumber(raw?.weight),
      rules: (Array.isArray(raw?.rules) ? raw.rules : []).map((rule: any) => ({
        field: String(rule?.field ?? ''),
        condition: String(rule?.condition ?? ''),
        value: String(rule?.value ?? ''),
        score: asNumber(rule?.score),
      })),
    };
  }

  /**
   * The rules a product is scored with: the configuration version last applied to the product
   * in the Scoring Engine, else (never applied) the provider's current rules.
   */
  async function scoringParametersFor(
    providerId: string,
    productId: string,
  ): Promise<{ parameters: ScoringParameterLike[]; scoringConfigId: string | null }> {
    const assignment = await prisma.scoringConfigurationProduct.findFirst({
      where: { productId, config: { providerId } },
      orderBy: { assignedAt: 'desc' },
      select: { config: { select: { id: true, parameters: true } } },
    });
    if (assignment) {
      try {
        const parsed = JSON.parse(assignment.config.parameters);
        if (Array.isArray(parsed)) {
          return { parameters: parsed.map(toScoringParameter), scoringConfigId: assignment.config.id };
        }
      } catch (e) {
        console.error(`Unreadable scoring configuration ${assignment.config.id}:`, e);
      }
    }
    const rows = await prisma.scoringParameter.findMany({
      where: { providerId },
      include: { rules: true },
    });
    return { parameters: rows.map(toScoringParameter), scoringConfigId: null };
  }

  /** The borrower's score for a product, with how each parameter contributed. */
  async function calculateScore(
    borrowerData: Record<string, any>,
    providerId: string,
    productId: string,
  ): Promise<ScoreResult & { scoringConfigId: string | null; configured: boolean }> {
    const { parameters, scoringConfigId } = await scoringParametersFor(providerId, productId);
    const valueOf = (field: string) => {
      const key = toCamelCase(field);
      // Repayment fields count the last five repaid loans.
      if (key === 'loansOnTime' || key === 'loansLate' || key === 'loansEarly') {
        return borrowerData[`${key}Top5`];
      }
      return borrowerData[key];
    };
    return {
      ...scoreParameters(parameters, valueOf),
      scoringConfigId,
      configured: parameters.length > 0,
    };
  }

  /** The eligibility check, with how the score was reached when the product was scored. */
  async function checkLoanEligibilityWithScoring(
    borrowerId: string,
    providerId: string,
    productId: string,
  ): Promise<EligibilityOutcome> {
    try {
      const borrower = await prisma.borrower.findUnique({
        where: { id: borrowerId },
      });

      if (!borrower) {
        return {
          isEligible: false,
          reason: 'Borrower profile not found.',
          score: 0,
          maxLoanAmount: 0,
        };
      }

      if (borrower.status === 'NPL') {
        return {
          isEligible: false,
          reason:
            'Your account is currently restricted due to a non-performing loan. Please contact support.',
          score: 0,
          maxLoanAmount: 0,
        };
      }

      const product = await prisma.loanProduct.findUnique({
        where: { id: productId },
      });

      if (!product) {
        return { isEligible: false, reason: 'Loan product not found.', score: 0, maxLoanAmount: 0 };
      }

      type LoanWithProduct = Loan & { product: LoanProduct };

      // Get all phone numbers associated with this account to prevent phone number change bypass
      const allPhoneNumbersForAccount = await getPhoneNumbersForAccount(borrowerId);

      const allActiveLoans: LoanWithProduct[] = await prisma.loan.findMany({
        where: {
          borrowerId: { in: allPhoneNumbersForAccount },
          repaymentStatus: 'Unpaid',
        },
        include: { product: true },
      });

      const hasActiveLoanOfSameType = allActiveLoans.some(
        (loan: LoanWithProduct) => loan.productId === productId,
      );
      if (hasActiveLoanOfSameType) {
        return {
          isEligible: false,
          reason: `You already have an active loan for the "${product.name}" product.`,
          score: 0,
          maxLoanAmount: 0,
        };
      }

      if (!product.allowConcurrentLoans && allActiveLoans.length > 0) {
        const otherProductNames = allActiveLoans.map((l) => `"${l.product.name}"`).join(', ');
        return {
          isEligible: false,
          reason: `This is an exclusive loan product. You must repay your active loans (${otherProductNames}) before applying.`,
          score: 0,
          maxLoanAmount: 0,
        };
      }

      const { data: borrowerDataForScoring, listData } = await getBorrowerDataForScoring(
        borrowerId,
        providerId,
      );

      if (product.dataProvisioningEnabled && product.eligibilityFilter) {
        const filter = eligibilityFilterSets(product.id, product.eligibilityFilter as string);

        const isMatch = Object.entries(filter).every(([key, allowed]) => {
          const borrowerValue = String(listData[toCamelCase(key)] || '').toLowerCase();
          return allowed.has(borrowerValue);
        });

        if (!isMatch) {
          return {
            isEligible: false,
            reason: 'This loan product is not available for your profile.',
            score: 0,
            maxLoanAmount: 0,
          };
        }
      }

      // If this product is a salary advance, bypass provider scoring and compute limit from salary mapping
      if (product.isSalaryAdvance) {
        try {
          const activeAccount = await prisma.phoneAccount.findFirst({
            where: { phoneNumber: borrowerId, isActive: true },
          });
          if (!activeAccount || !activeAccount.accountNumber) {
            return {
              isEligible: false,
              reason: 'No active account selected. Please select your salary account to apply.',
              score: 0,
              maxLoanAmount: 0,
            };
          }

          const mapping = await getSalaryEntryForProduct(productId, activeAccount.accountNumber);
          if (!mapping || typeof mapping.salary === 'undefined' || mapping.salary === null) {
            return {
              isEligible: false,
              reason:
                'No salary record found for your active account. Please contact the provider.',
              score: 0,
              maxLoanAmount: 0,
            };
          }

          const allowed = computeAllowedFromSalary(
            Number(mapping.salary),
            Number(product.advancePercent || 0),
            Number(product.maxLoan || 0),
          );
          const allowedRounded = Math.floor(Number(allowed) || 0);
          if (allowedRounded <= 0) {
            return {
              isEligible: false,
              reason: 'Configured salary advance yields no available amount for your account.',
              score: 0,
              maxLoanAmount: 0,
            };
          }

          return {
            isEligible: true,
            reason: 'Salary advance available.',
            score: 0,
            maxLoanAmount: allowedRounded,
          };
        } catch (e) {
          console.error('Salary-advance eligibility check failed:', e);
          return {
            isEligible: false,
            reason: 'Failed to determine salary advance eligibility.',
            score: 0,
            maxLoanAmount: 0,
          };
        }
      }

      const scored = await calculateScore(borrowerDataForScoring, providerId, productId);
      if (!scored.configured) {
        return {
          isEligible: false,
          reason: 'This provider has not configured their credit scoring rules.',
          score: 0,
          maxLoanAmount: 0,
        };
      }
      const score = scored.score;

      const applicableTier = await prisma.loanAmountTier.findFirst({
        where: {
          productId: productId,
          fromScore: { lte: score },
          toScore: { gte: score },
        },
      });

      const productMaxLoan = applicableTier?.loanAmount || 0;
      const scoring: ScoringOutcome = {
        maxScore: scored.maxScore,
        breakdown: scored.breakdown,
        scoringConfigId: scored.scoringConfigId,
        tier: applicableTier
          ? {
              fromScore: applicableTier.fromScore,
              toScore: applicableTier.toScore,
              loanAmount: applicableTier.loanAmount,
            }
          : null,
      };

      // --- Loan Cycle logic (limits accessible amount based on cycle progression) ---
      let cyclePercentage = 1; // default 100%
      try {
        const cycleConfig = await prisma.loanCycleConfig.findUnique({
          where: { productId: productId },
        });
        if (cycleConfig && (cycleConfig.enabled === undefined || cycleConfig.enabled === true)) {
          // determine metric count
          let metricCount = 0;
          switch ((cycleConfig.metric || '').toUpperCase()) {
            case 'PAID_EARLY':
              metricCount = borrowerDataForScoring['loansEarly'] || 0;
              break;
            case 'PAID_LATE':
              metricCount = borrowerDataForScoring['loansLate'] || 0;
              break;
            case 'PAID_ON_TIME':
              metricCount = borrowerDataForScoring['loansOnTime'] || 0;
              break;
            case 'TOTAL_COUNT':
              metricCount = borrowerDataForScoring['totalLoansCount'] || 0;
              break;
            default:
              metricCount = 0;
          }

          // Prefer new grade-based structure when present
          if (cycleConfig.grades && cycleConfig.cycleRanges) {
            const grades =
              typeof cycleConfig.grades === 'string'
                ? (JSON.parse(cycleConfig.grades) as Array<{
                    label: string;
                    minScore: number;
                    percentages: number[];
                  }>)
                : (cycleConfig.grades as any[]);
            const ranges =
              typeof cycleConfig.cycleRanges === 'string'
                ? (JSON.parse(cycleConfig.cycleRanges) as Array<{
                    label?: string;
                    min: number;
                    max: number;
                  }>)
                : (cycleConfig.cycleRanges as any[]);

            // determine which range index the metricCount falls into
            let idx = -1;
            for (let i = 0; i < ranges.length; i++) {
              const r = ranges[i];
              if (typeof r?.min === 'number' && typeof r?.max === 'number') {
                if (metricCount >= r.min && metricCount <= r.max) {
                  idx = i;
                  break;
                }
              }
            }

            if (idx === -1 && ranges.length > 0) {
              idx = ranges.length - 1;
            }

            // find matching grade by score - choose highest minScore <= score
            let matchedGrade = null as null | (typeof grades)[0];
            const sortedGrades = (grades || [])
              .slice()
              .sort((a, b) => (b?.minScore ?? 0) - (a?.minScore ?? 0));
            for (const g of sortedGrades) {
              if (typeof g?.minScore === 'number' && score >= g.minScore) {
                matchedGrade = g;
                break;
              }
            }

            if (matchedGrade && Array.isArray(matchedGrade.percentages)) {
              const pct =
                matchedGrade.percentages[
                  Math.max(0, Math.min(matchedGrade.percentages.length - 1, idx))
                ];
              if (typeof pct === 'number') {
                cyclePercentage = Math.max(0, Math.min(1, pct / 100));
              }
            } else if (cycleConfig.cycles) {
              // fallback to legacy cycles if present
              try {
                const cyclesArr =
                  typeof cycleConfig.cycles === 'string'
                    ? (JSON.parse(cycleConfig.cycles) as number[])
                    : (cycleConfig.cycles as number[]);
                const legacyIdx = Math.min(metricCount + 1, Math.max(1, cyclesArr.length)) - 1;
                const pct = cyclesArr[Math.max(0, Math.min(cyclesArr.length - 1, legacyIdx))];
                if (typeof pct === 'number') {
                  cyclePercentage = Math.max(0, Math.min(1, pct / 100));
                }
              } catch (e) {
                // ignore fallback errors
              }
            }
          } else if (cycleConfig.cycles) {
            // legacy single-dimension cycles behavior
            const cyclesArr =
              typeof cycleConfig.cycles === 'string'
                ? (JSON.parse(cycleConfig.cycles) as number[])
                : (cycleConfig.cycles as number[]);
            // progression rule: 0 -> cycle 1, 1 -> cycle 2, etc., capped to cycles length
            const idx = Math.min(metricCount + 1, Math.max(1, cyclesArr.length)) - 1; // index in array
            const pct = cyclesArr[Math.max(0, Math.min(cyclesArr.length - 1, idx))];
            if (typeof pct === 'number') {
              cyclePercentage = Math.max(0, Math.min(1, pct / 100));
            }
          }
        }
      } catch (e) {
        console.error('Failed to compute loan cycle for product', productId, e);
      }

      // accessible amount based on cycle
      const accessibleByCycle = Math.floor(productMaxLoan * cyclePercentage);

      if (productMaxLoan <= 0) {
        return {
          isEligible: false,
          reason:
            'Your credit score does not meet the minimum requirement for a loan with this provider.',
          score,
          maxLoanAmount: 0,
          scoring,
        };
      }

      const totalOutstandingPrincipal = allActiveLoans.reduce(
        (sum, loan) => sum + loan.loanAmount - (loan.repaidAmount || 0),
        0,
      );

      // Effective cap for borrower is the cycle-limited amount
      const effectiveMaxForBorrower = Math.min(productMaxLoan, accessibleByCycle);

      const availableToBorrow = Math.max(0, effectiveMaxForBorrower - totalOutstandingPrincipal);

      if (availableToBorrow <= 0 && allActiveLoans.length > 0) {
        return {
          isEligible: true,
          reason: `You have reached your credit limit with this provider. Your current outstanding balance is ${totalOutstandingPrincipal}. Please repay your active loans to be eligible for more.`,
          score,
          maxLoanAmount: 0,
          scoring,
        };
      }

      return {
        isEligible: true,
        reason: 'Congratulations! You are eligible for a loan.',
        score,
        maxLoanAmount: availableToBorrow,
        scoring,
      };
    } catch (error) {
      console.error('Error in checkLoanEligibility:', error);
      return {
        isEligible: false,
        reason: 'An unexpected server error occurred.',
        score: 0,
        maxLoanAmount: 0,
      };
    }
  }

  /** The eligibility check as the dashboard, USSD and apply flows see it (no score breakdown). */
  async function checkLoanEligibility(
    borrowerId: string,
    providerId: string,
    productId: string,
  ): Promise<{ isEligible: boolean; reason: string; score: number; maxLoanAmount: number }> {
    const { scoring: _scoring, ...result } = await checkLoanEligibilityWithScoring(
      borrowerId,
      providerId,
      productId,
    );
    return result;
  }

  /**
   * Records the credit decision of a loan request (CreditScoreDecision): the outcome, the score and
   * how each parameter contributed. Never throws; returns the record's id, or null if not written.
   */
  async function recordCreditDecision(input: {
    borrowerId: string;
    providerId: string;
    productId: string;
    requestedAmount: number | null;
    outcome: EligibilityOutcome;
    isEligible: boolean;
    reason: string;
  }): Promise<string | null> {
    const { outcome } = input;
    try {
      const decision = await prisma.creditScoreDecision.create({
        data: {
          borrowerId: input.borrowerId,
          providerId: input.providerId,
          productId: input.productId,
          scoringConfigId: outcome.scoring?.scoringConfigId ?? null,
          score: outcome.score,
          maxScore: outcome.scoring?.maxScore ?? 0,
          breakdown: JSON.stringify(outcome.scoring?.breakdown ?? []),
          tierFromScore: outcome.scoring?.tier?.fromScore ?? null,
          tierToScore: outcome.scoring?.tier?.toScore ?? null,
          tierLoanAmount: outcome.scoring?.tier?.loanAmount ?? null,
          maxLoanAmount: outcome.maxLoanAmount,
          requestedAmount: input.requestedAmount,
          isEligible: input.isEligible,
          reason: input.reason.slice(0, 1000),
        },
        select: { id: true },
      });
      return decision.id;
    } catch (e) {
      console.error('Failed to record the credit decision:', e);
      return null;
    }
  }

  /** Links a recorded decision to the loan it allowed. Never throws. */
  async function linkCreditDecision(decisionId: string | null, loanId: string): Promise<void> {
    if (!decisionId) return;
    try {
      await prisma.creditScoreDecision.update({ where: { id: decisionId }, data: { loanId } });
    } catch (e) {
      console.error('Failed to link the credit decision to its loan:', e);
    }
  }

  return {
    checkLoanEligibility,
    checkLoanEligibilityWithScoring,
    recordCreditDecision,
    linkCreditDecision,
  };
}

/** How a scored product's score was reached (kept with the decision of a loan request). */
export interface ScoringOutcome {
  maxScore: number;
  breakdown: ParameterScore[];
  /** The configuration version used; null for the provider's current rules. */
  scoringConfigId: string | null;
  tier: { fromScore: number; toScore: number; loanAmount: number } | null;
}

export interface EligibilityOutcome {
  isEligible: boolean;
  reason: string;
  score: number;
  maxLoanAmount: number;
  /** Set when the product was scored. */
  scoring?: ScoringOutcome;
}

// A product's eligibility list, parsed once per list (it can hold thousands of identifiers).
const eligibilityFilterCache = new Map<string, { raw: string; sets: Record<string, Set<string>> }>();

/** `{ column: "id1,id2,…" }` as a lower-cased set of identifiers per column. */
function eligibilityFilterSets(productId: string, raw: string): Record<string, Set<string>> {
  const cached = eligibilityFilterCache.get(productId);
  if (cached && cached.raw === raw) return cached.sets;
  const filter = JSON.parse(raw) as Record<string, unknown>;
  const sets: Record<string, Set<string>> = {};
  for (const [key, value] of Object.entries(filter)) {
    sets[key] = new Set(
      String(value)
        .toLowerCase()
        .split(',')
        .map((s) => s.trim()),
    );
  }
  eligibilityFilterCache.set(productId, { raw, sets });
  return sets;
}

export type EligibilityScript = ReturnType<typeof eligibilityScript>;
