/* Moved from gebeya/src/app/admin/reports/page.tsx — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import type {
  LoanProvider as LoanProviderType,
  LoanReportData,
  CollectionsReportData,
  IncomeReportData,
} from '#modules/gebeya-core/domain/types.js';
import {
  startOfToday,
  endOfToday,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  format,
} from 'date-fns';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** Providers offered on the reports screen (gebeya/src/app/admin/reports/page.tsx). */
export function reportsPageScript(deps: ScriptDeps) {
  const { prisma, getUserFromSession } = deps;
  async function getProviders(userId: string): Promise<LoanProviderType[]> {
    const user = await getUserFromSession();

    const isSuperAdminOrRecon = user?.role === 'Super Admin' || user?.role === 'Reconciliation';

    if (isSuperAdminOrRecon) {
      return (await prisma.loanProvider.findMany({
        orderBy: { displayOrder: 'asc' },
      })) as unknown as LoanProviderType[];
    }

    if (user?.loanProviderId) {
      const provider = await prisma.loanProvider.findUnique({
        where: { id: user.loanProviderId },
      });
      return provider ? ([provider] as unknown as LoanProviderType[]) : [];
    }

    // If the user can access reports but isn't bound to a specific provider,
    // allow them to select from all providers (common for Auditor/Loan Manager).
    if (user?.role !== 'Loan Provider') {
      return (await prisma.loanProvider.findMany({
        orderBy: { displayOrder: 'asc' },
      })) as unknown as LoanProviderType[];
    }

    return [];
  }

  return { getProviders };
}

export type ReportsPageScript = ReturnType<typeof reportsPageScript>;
