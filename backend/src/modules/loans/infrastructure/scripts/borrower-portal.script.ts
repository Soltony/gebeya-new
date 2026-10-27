/* Moved from the server components of gebeya/src/app/{dashboard,loan,history,history/[loanId],apply,apply/upload}/page.tsx — the data functions are unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { calculateTotalRepayable } from '#modules/loans/domain/loan-calculator.js';
import { calculateInstallmentPenalty } from '#modules/loans/domain/installment-penalty.js';
import { installmentRolloverScript } from '#modules/loans/infrastructure/scripts/installment-rollover.script.js';
import type {
  FeeRule,
  LoanApplication,
  LoanDetails,
  LoanProvider,
  PenaltyRule,
  Tax,
} from '#modules/gebeya-core/domain/types.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

// Helper function to safely parse JSON from DB
const safeJsonParse = (jsonString: string | null | undefined, defaultValue: any) => {
  if (!jsonString) return defaultValue;
  try {
    return JSON.parse(jsonString);
  } catch (e) {
    return defaultValue;
  }
};

/** What the borrower pages of the mini app show (each page's own queries). */
export function borrowerPortalScript(deps: ScriptDeps) {
  const { prisma, getAsOfDate, getPhoneNumbersForAccount, console } = deps;
  const { ensureInstallmentRollover } = installmentRolloverScript(deps);

  async function getTaxConfigs(): Promise<Tax[]> {
    return (await prisma.tax.findMany()) as unknown as Tax[];
  }

  // ── /dashboard (app/dashboard/page.tsx) ───────────────────────────────────

  async function dashboardProviders(): Promise<LoanProvider[]> {
    try {
      const providers = await prisma.loanProvider.findMany({
        include: {
          products: {
            where: {
              status: 'Active',
            },
            orderBy: {
              name: 'asc',
            },
          },
        },
        orderBy: {
          displayOrder: 'asc',
        },
      });

      return providers.map((p) => ({
        ...p,
        products: p.products.map((prod) => ({
          ...prod,
          serviceFee: safeJsonParse(prod.serviceFee, { type: 'percentage', value: 0 }) as FeeRule,
          dailyFee: safeJsonParse(prod.dailyFee, { type: 'percentage', value: 0 }) as FeeRule,
          penaltyRules: safeJsonParse(prod.penaltyRules, []) as PenaltyRule[],
        })),
      })) as unknown as LoanProvider[];
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  async function dashboardLoanHistory(borrowerId: string): Promise<LoanDetails[]> {
    try {
      if (!borrowerId) return [];

      // Get all phone numbers linked to this account to support phone number changes
      const allPhoneNumbersForAccount = await getPhoneNumbersForAccount(borrowerId);

      // First, ensure any overdue installments are rolled over (merged)
      // so dashboard sees the combined installment amounts without requiring
      // the user to open the loan detail page.
      const loans = await prisma.loan.findMany({
        where: { borrowerId: { in: allPhoneNumbersForAccount } },
        select: { id: true },
      });

      // Use centralized rollover logic: when an installment is overdue,
      // close it and merge its amount into the next installment
      for (const l of loans) {
        await ensureInstallmentRollover(prisma, l.id);
      }

      const refreshedLoans = await prisma.loan.findMany({
        where: { borrowerId: { in: allPhoneNumbersForAccount } },
        include: {
          product: { include: { provider: true } },
          payments: { orderBy: { date: 'asc' } },
          installments: { orderBy: { installmentNumber: 'asc' } },
        },
        orderBy: { disbursedDate: 'desc' },
      });

      return refreshedLoans.map((loan) => ({
        id: loan.id,
        borrowerId: loan.borrowerId,
        providerName: loan.product.provider.name,
        productName: loan.product.name,
        loanAmount: loan.loanAmount,
        serviceFee: loan.serviceFee,
        disbursedDate: loan.disbursedDate,
        dueDate: loan.dueDate,
        repaymentStatus: loan.repaymentStatus as 'Paid' | 'Unpaid',
        repaidAmount: loan.repaidAmount || 0,
        penaltyAmount: loan.penaltyAmount,
        product: {
          ...loan.product,
          serviceFee: safeJsonParse(loan.product.serviceFee, { type: 'percentage', value: 0 }),
          dailyFee: safeJsonParse(loan.product.dailyFee, { type: 'percentage', value: 0 }),
          penaltyRules: safeJsonParse(loan.product.penaltyRules, []),
          penaltyPerInstallment: loan.product.penaltyPerInstallment ?? false,
        },
        payments: loan.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          date: p.date,
          outstandingBalanceBeforePayment: p.outstandingBalanceBeforePayment,
        })),
        installments: loan.installments
          ? loan.installments.map((i) => {
              const penaltyPerInstallment = loan.product.penaltyPerInstallment ?? false;
              // If penaltyPerInstallment is OFF, use loan due date for penalty calculation
              const penaltyDueDate = penaltyPerInstallment ? i.dueDate : loan.dueDate;
              return {
                id: i.id,
                installmentNumber: i.installmentNumber,
                dueDate: i.dueDate,
                amount: i.amount,
                paidAmount: i.paidAmount || 0,
                paidAt: i.paidAt,
                status: i.status,
                penaltyAmount: calculateInstallmentPenalty({
                  dueDate: penaltyDueDate,
                  principalOutstanding: Math.max(0, (i.amount || 0) - (i.paidAmount || 0)),
                  penaltyRules: (safeJsonParse(loan.product.penaltyRules as any, []) as any) || [],
                  asOfDate: getAsOfDate(),
                }),
                isActive: i.isActive,
              };
            })
          : [],
      })) as unknown as LoanDetails[];
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  // ── /loan (app/loan/page.tsx) ─────────────────────────────────────────────

  async function loanPageProviders(): Promise<LoanProvider[]> {
    try {
      const providers = await prisma.loanProvider.findMany({
        include: {
          products: {
            where: {
              status: 'Active',
            },
            orderBy: {
              name: 'asc',
            },
          },
        },
        orderBy: {
          displayOrder: 'asc',
        },
      });

      return providers.map((p) => ({
        id: p.id,
        name: p.name,
        icon: p.icon,
        colorHex: p.colorHex,
        displayOrder: p.displayOrder,
        nplThresholdDays: p.nplThresholdDays,
        accountNumber: p.accountNumber,
        startingCapital: p.startingCapital,
        initialBalance: p.initialBalance,
        allowCrossProviderLoans: p.allowCrossProviderLoans,
        products: p.products.map((prod) => ({
          id: prod.id,
          providerId: p.id,
          name: prod.name,
          description: prod.description,
          icon: prod.icon,
          minLoan: prod.minLoan,
          maxLoan: prod.maxLoan,
          duration: prod.duration,
          serviceFee: safeJsonParse(prod.serviceFee, { type: 'percentage', value: 0 }) as FeeRule,
          dailyFee: safeJsonParse(prod.dailyFee, { type: 'percentage', value: 0 }) as FeeRule,
          penaltyRules: safeJsonParse(prod.penaltyRules, []) as PenaltyRule[],
          requiredDocuments: safeJsonParse((prod as any).requiredDocuments, []) as any,
          status: prod.status as 'Active' | 'Disabled',
          allowConcurrentLoans: prod.allowConcurrentLoans,
        })),
      })) as unknown as LoanProvider[];
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  async function loanPageLoanHistory(borrowerId: string): Promise<LoanDetails[]> {
    try {
      if (!borrowerId) return [];

      // Get all phone numbers linked to this account to support phone number changes
      // This ensures the borrower sees all their loans even after changing their phone number
      const allPhoneNumbersForAccount = await getPhoneNumbersForAccount(borrowerId);

      // Ensure overdue installments are rolled over (merged) so the borrower UI
      // reflects the combined installment amount as soon as a due date passes.
      const loanIds = await prisma.loan.findMany({
        where: { borrowerId: { in: allPhoneNumbersForAccount }, repaymentStatus: 'Unpaid' },
        select: { id: true },
      });

      // Use centralized rollover logic: when an installment is overdue,
      // close it and merge its amount into the next installment
      for (const l of loanIds) {
        await ensureInstallmentRollover(prisma, l.id);
      }

      const loans = await prisma.loan.findMany({
        where: { borrowerId: { in: allPhoneNumbersForAccount } },
        include: {
          product: {
            include: {
              provider: true,
            },
          },
          payments: {
            orderBy: {
              date: 'asc',
            },
          },
          installments: {
            orderBy: { installmentNumber: 'asc' },
          },
        },
        orderBy: {
          disbursedDate: 'desc',
        },
      });

      return loans.map((loan) => ({
        id: loan.id,
        borrowerId: loan.borrowerId,
        providerName: loan.product.provider.name,
        productName: loan.product.name,
        loanAmount: loan.loanAmount,
        serviceFee: loan.serviceFee,
        disbursedDate: loan.disbursedDate,
        dueDate: loan.dueDate,
        repaymentStatus: loan.repaymentStatus as 'Paid' | 'Unpaid',
        repaidAmount: loan.repaidAmount || 0,
        penaltyAmount: loan.penaltyAmount,
        product: {
          ...loan.product,
          id: loan.product.id,
          providerId: loan.product.providerId,
          serviceFee: safeJsonParse(loan.product.serviceFee, { type: 'percentage', value: 0 }),
          dailyFee: safeJsonParse(loan.product.dailyFee, {
            type: 'percentage',
            value: 0,
            calculationBase: 'principal',
          }),
          penaltyRules: safeJsonParse(loan.product.penaltyRules, []),
          requiredDocuments: safeJsonParse((loan.product as any).requiredDocuments, []) as string[],
        },
        payments: loan.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          date: p.date,
          outstandingBalanceBeforePayment: p.outstandingBalanceBeforePayment,
        })),
        installments:
          loan.installments?.map((i) => ({
            id: i.id,
            installmentNumber: i.installmentNumber,
            dueDate: i.dueDate,
            amount: i.amount,
            paidAmount: i.paidAmount || 0,
            status: i.status,
            isActive: i.isActive,
            penaltyAmount: calculateInstallmentPenalty({
              dueDate: i.dueDate,
              principalOutstanding: Math.max(0, (i.amount || 0) - (i.paidAmount || 0)),
              penaltyRules: (safeJsonParse(loan.product.penaltyRules, []) as any) || [],
              asOfDate: getAsOfDate(),
            }),
          })) || [],
      })) as unknown as LoanDetails[];
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  /**
   * Whether the borrower has an active (unpaid) loan — counted across all phone
   * numbers linked to the account so it is still detected after a phone change.
   */
  async function hasActiveLoan(borrowerId: string): Promise<boolean> {
    const phoneNumbersForActiveLoanCheck = await getPhoneNumbersForAccount(borrowerId);
    return (
      (await prisma.loan.count({
        where: { borrowerId: { in: phoneNumbersForActiveLoanCheck }, repaymentStatus: 'Unpaid' },
      })) > 0
    );
  }

  // ── /history (app/history/page.tsx) ───────────────────────────────────────

  async function historyProviders(): Promise<LoanProvider[]> {
    const providers = await prisma.loanProvider.findMany({
      orderBy: { displayOrder: 'asc' },
    });
    return providers as unknown as LoanProvider[];
  }

  async function historyLoanHistory(borrowerId: string): Promise<LoanDetails[]> {
    try {
      if (!borrowerId) return [];

      // Get all phone numbers linked to this account to support phone number changes
      const allPhoneNumbersForAccount = await getPhoneNumbersForAccount(borrowerId);

      // Ensure overdue installments are rolled over (merged) so the borrower UI
      // reflects the combined installment amount as soon as a due date passes.
      const loanIds = await prisma.loan.findMany({
        where: { borrowerId: { in: allPhoneNumbersForAccount }, repaymentStatus: 'Unpaid' },
        select: { id: true },
      });

      // Use centralized rollover logic: when an installment is overdue,
      // close it and merge its amount into the next installment
      for (const l of loanIds) {
        await ensureInstallmentRollover(prisma, l.id);
      }

      const [loans, taxConfigs] = await Promise.all([
        prisma.loan.findMany({
          where: { borrowerId: { in: allPhoneNumbersForAccount } },
          include: {
            product: {
              include: {
                provider: true,
              },
            },
            payments: {
              orderBy: {
                date: 'asc',
              },
            },
            installments: {
              orderBy: { installmentNumber: 'asc' },
            },
          },
          orderBy: {
            disbursedDate: 'desc',
          },
        }),
        prisma.tax.findMany(),
      ]);

      return loans.map((loan) => {
        const parsedProduct = {
          ...loan.product,
          serviceFee: safeJsonParse(loan.product.serviceFee as string, {
            type: 'percentage',
            value: 0,
          }),
          dailyFee: safeJsonParse(loan.product.dailyFee as string, {
            type: 'percentage',
            value: 0,
            calculationBase: 'principal',
          }),
          penaltyRules: safeJsonParse(loan.product.penaltyRules as string, []),
        };

        const { total: totalRepayable } = calculateTotalRepayable(
          loan as any,
          parsedProduct as any,
          taxConfigs as any,
          getAsOfDate(),
        );

        return {
          id: loan.id,
          providerId: loan.product.providerId,
          providerName: loan.product.provider.name,
          productName: loan.product.name,
          loanAmount: loan.loanAmount,
          serviceFee: loan.serviceFee,
          disbursedDate: loan.disbursedDate,
          dueDate: loan.dueDate,
          repaymentStatus: loan.repaymentStatus as 'Paid' | 'Unpaid',
          repaidAmount: loan.repaidAmount || 0,
          penaltyAmount: loan.penaltyAmount,
          product: parsedProduct,
          totalRepayableAmount: totalRepayable,
          payments: loan.payments.map((p) => ({
            id: p.id,
            amount: p.amount,
            date: p.date,
            outstandingBalanceBeforePayment: p.outstandingBalanceBeforePayment,
          })),
          installments: loan.installments.map((i) => ({
            id: i.id,
            installmentNumber: i.installmentNumber,
            dueDate: i.dueDate,
            amount: i.amount,
            paidAmount: i.paidAmount || 0,
            status: i.status,
            isActive: i.isActive,
            penaltyAmount: calculateInstallmentPenalty({
              dueDate: i.dueDate,
              principalOutstanding: Math.max(0, (i.amount || 0) - (i.paidAmount || 0)),
              penaltyRules: (parsedProduct as any).penaltyRules || [],
              asOfDate: getAsOfDate(),
            }),
          })),
        } as unknown as LoanDetails;
      });
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  // ── /history/[loanId] (app/history/[loanId]/page.tsx) ─────────────────────

  async function loanDetails(loanId: string, borrowerId: string): Promise<LoanDetails | null> {
    try {
      if (!loanId) return null;

      // Get all phone numbers linked to this account to support phone number changes
      const allPhoneNumbersForAccount = await getPhoneNumbersForAccount(borrowerId);

      const [loan, taxConfigs] = await Promise.all([
        prisma.loan.findFirst({
          where: { id: loanId, borrowerId: { in: allPhoneNumbersForAccount } },
          include: {
            product: {
              include: {
                provider: true,
              },
            },
            payments: {
              orderBy: {
                date: 'desc',
              },
            },
          },
        }),
        prisma.tax.findMany(),
      ]);

      if (!loan) return null;

      const parsedProduct = {
        ...loan.product,
        serviceFee: safeJsonParse(loan.product.serviceFee, { type: 'percentage', value: 0 }),
        dailyFee: safeJsonParse(loan.product.dailyFee, {
          type: 'percentage',
          value: 0,
          calculationBase: 'principal',
        }),
        penaltyRules: safeJsonParse(loan.product.penaltyRules, []),
      };

      // Here we perform the calculation on the server side
      const calculated = calculateTotalRepayable(
        loan as any,
        parsedProduct as any,
        taxConfigs as any,
        getAsOfDate(),
      );

      return {
        id: loan.id,
        borrowerId: loan.borrowerId,
        providerName: loan.product.provider.name,
        productName: loan.product.name,
        loanAmount: loan.loanAmount,
        serviceFee: loan.serviceFee,
        disbursedDate: loan.disbursedDate,
        dueDate: loan.dueDate,
        repaymentStatus: loan.repaymentStatus as 'Paid' | 'Unpaid',
        repaidAmount: loan.repaidAmount || 0,
        penaltyAmount: loan.penaltyAmount,
        product: parsedProduct,
        payments: loan.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          date: p.date,
          outstandingBalanceBeforePayment: p.outstandingBalanceBeforePayment,
        })),
        // Pass the calculated values to the client
        calculatedRepayment: calculated,
      } as unknown as LoanDetails;
    } catch (e) {
      console.error(e);
      return null;
    }
  }

  // ── /apply (app/apply/page.tsx) ───────────────────────────────────────────

  async function applyProvider(providerId: string): Promise<LoanProvider | null> {
    const provider = await prisma.loanProvider.findUnique({
      where: { id: providerId },
      include: {
        products: {
          where: {
            status: 'Active',
          },
          orderBy: {
            name: 'asc',
          },
        },
      },
    });

    if (!provider) return null;

    return {
      id: provider.id,
      name: provider.name,
      icon: provider.icon,
      colorHex: provider.colorHex,
      displayOrder: provider.displayOrder,
      accountNumber: provider.accountNumber,
      startingCapital: provider.startingCapital,
      initialBalance: provider.initialBalance,
      allowCrossProviderLoans: provider.allowCrossProviderLoans,
      nplThresholdDays: provider.nplThresholdDays,
      products: provider.products.map((prod) => ({
        ...prod,
        serviceFee: safeJsonParse(prod.serviceFee, { type: 'percentage', value: 0 }) as FeeRule,
        dailyFee: safeJsonParse(prod.dailyFee, { type: 'percentage', value: 0 }) as FeeRule,
        penaltyRules: safeJsonParse(prod.penaltyRules, []) as PenaltyRule[],
      })),
    } as unknown as LoanProvider;
  }

  // ── /apply/upload (app/apply/upload/page.tsx) ─────────────────────────────

  async function uploadApplication(applicationId: string): Promise<LoanApplication | null> {
    if (!applicationId) return null;

    const application = await prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: {
        product: {
          include: {
            requiredDocuments: true,
            provider: true,
          },
        },
        uploadedDocuments: true,
      },
    });

    // If the application doesn't exist, we can't continue.
    if (!application) {
      return null;
    }

    // Don't allow access if the loan is already fully disbursed.
    if (application.status === 'DISBURSED') {
      // You might want to redirect or show a different page, but for now, we'll treat it as not found.
      return null;
    }

    return application as unknown as LoanApplication;
  }

  return {
    getTaxConfigs,
    dashboardProviders,
    dashboardLoanHistory,
    loanPageProviders,
    loanPageLoanHistory,
    hasActiveLoan,
    historyProviders,
    historyLoanHistory,
    loanDetails,
    applyProvider,
    uploadApplication,
  };
}

export type BorrowerPortalScript = ReturnType<typeof borrowerPortalScript>;
