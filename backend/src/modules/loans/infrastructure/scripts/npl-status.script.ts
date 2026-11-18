/*
 * Moved from gebeya/src/actions/npl.ts (see gebeya-core/infrastructure/script-deps.ts).
 * Since 2026-11-18 the threshold counts days past the due date on the business
 * day; it counted from the disbursement date on the real date, so a threshold
 * of 0 flagged every unpaid loan, even ones not yet due.
 */
import { subDays } from 'date-fns';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { nplThresholdProblem } from '#modules/lending-config/domain/npl-threshold.js';

/**
 * The due dates past a provider's NPL threshold on the business day `asOf`
 * (start of day): a loan due before the returned day is more than `days` days
 * past due. With 0, any overdue loan; a loan not yet due never is.
 */
export function nplDueBefore(asOf: Date, days: number): Date {
  return subDays(asOf, days);
}

/** Flags borrowers with loans past their provider's NPL threshold (and tells them by SMS). */
export function nplStatusScript(deps: ScriptDeps) {
  const { prisma, console, sendSms, getAsOfDate } = deps;
  /**
   * @fileOverview Implements logic to identify and flag Non-Performing Loans (NPL).
   *
   * - updateNplStatus: A service to find loans overdue by a certain threshold and flag the borrower as NPL.
   */

  async function updateNplStatusInternal(): Promise<{
    success: boolean;
    message: string;
    updatedCount: number;
  }> {
    // NPL status update started (log removed to reduce console noise)

    // Get all providers and their NPL thresholds
    const providers = await prisma.loanProvider.findMany({
      select: {
        id: true,
        nplThresholdDays: true,
        products: {
          select: {
            id: true,
          },
        },
      },
    });

    if (providers.length === 0) {
      return { success: true, message: 'No providers to process.', updatedCount: 0 };
    }

    let totalUpdatedCount = 0;
    const asOf = getAsOfDate();

    for (const provider of providers) {
      const days = provider.nplThresholdDays;
      const thresholdProblem = nplThresholdProblem(days);
      if (thresholdProblem) {
        console.warn(`[npl] provider ${provider.id} skipped (threshold ${days}): ${thresholdProblem}`);
        continue;
      }
      const productIds = provider.products.map((p) => p.id);

      if (productIds.length === 0) continue;

      // Unpaid loans of this provider more than `days` days past their due date.
      const overdueLoans = await prisma.loan.findMany({
        where: {
          productId: { in: productIds },
          repaymentStatus: 'Unpaid',
          dueDate: {
            lt: nplDueBefore(asOf, days),
          },
        },
        select: {
          borrowerId: true,
        },
      });

      if (overdueLoans.length === 0) {
        continue; // No NPL loans for this provider
      }

      const borrowerIdsToFlag = [...new Set(overdueLoans.map((loan) => loan.borrowerId))];

      try {
        // Find borrowers to flag (exclude those already NPL)
        const borrowersToFlag = await prisma.borrower.findMany({
          where: { id: { in: borrowerIdsToFlag }, status: { not: 'NPL' } },
          select: { id: true },
        });
        if (borrowersToFlag.length === 0) continue;

        const idsToUpdate = borrowersToFlag.map((b) => b.id);
        const { count } = await prisma.borrower.updateMany({
          where: { id: { in: idsToUpdate } },
          data: { status: 'NPL' },
        });
        totalUpdatedCount += count;

        // Send SMS notification to each borrower updated
        for (const b of borrowersToFlag) {
          (async () => {
            try {
              const phone = b.id; // borrowerId stored as id
              const msg = `Your loan account has been flagged as Non-Performing Loan (NPL). Please contact support to regularize your account.`;
              const smsRes = await sendSms(String(phone), msg);
              if (!smsRes.ok) console.warn('[npl] sms send failed', smsRes);
            } catch (e) {
              console.error('[npl] sms notify error', e);
            }
          })();
        }
      } catch (error) {
        console.error(`Failed to update NPL statuses for provider ${provider.id}:`, error);
        // We continue to the next provider even if one fails
      }
    }

    // NPL status update finished (log removed to reduce console noise)
    return {
      success: true,
      message: `Successfully updated a total of ${totalUpdatedCount} borrowers to NPL status.`,
      updatedCount: totalUpdatedCount,
    };
  }

  // For scheduled/background execution (no user session)
  async function updateNplStatusJob(): Promise<{
    success: boolean;
    message: string;
    updatedCount: number;
  }> {
    return updateNplStatusInternal();
  }

  return { updateNplStatusJob };
}

export type NplStatusScript = ReturnType<typeof nplStatusScript>;
