import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { BusinessClock } from '#modules/gebeya-core/application/business-clock.js';
import {
  BORROWER_ACCOUNTS,
  type BorrowerAccounts,
} from '#modules/gebeya-core/application/borrower-accounts.port.js';
import { SETTLED_STATUSES } from '#modules/loans/domain/installment-status.js';
import { toTitleCase } from '../domain/codes.js';
import type { CustomerFacts } from '../domain/registration.js';
import type { CustomerDirectory } from '../application/referral.ports.js';

/** Customer facts from loans, borrowers and phone ⇄ account links. */
@Injectable()
export class PrismaCustomerDirectory implements CustomerDirectory {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BORROWER_ACCOUNTS) private readonly accounts: BorrowerAccounts,
    private readonly clock: BusinessClock,
  ) {}

  async phonesOf(customerId: string): Promise<string[]> {
    const linked = await this.accounts.phoneNumbersForAccount(customerId);
    return [customerId, ...linked.filter((phone) => phone !== customerId)];
  }

  async facts(phones: readonly string[]): Promise<CustomerFacts> {
    const asOf = this.clock.asOfDate();
    const ids = [...phones];
    const db = this.prisma.db;
    const [repaidLoans, unpaid, nplBorrowers, linkedAccounts] = await Promise.all([
      db.loan.count({ where: { borrowerId: { in: ids }, repaymentStatus: 'Paid' } }),
      db.loan.findMany({
        where: { borrowerId: { in: ids }, repaymentStatus: 'Unpaid' },
        select: {
          dueDate: true,
          installments: {
            where: { status: { notIn: SETTLED_STATUSES } },
            select: { dueDate: true },
          },
          _count: { select: { installments: true } },
        },
      }),
      db.borrower.count({ where: { id: { in: ids }, status: 'NPL' } }),
      db.phoneAccount.count({ where: { phoneNumber: { in: ids }, isActive: true } }),
    ]);
    // Same rule as the "Overdue" label on the loan dashboard: an open
    // installment, or the loan itself when it has no schedule, is past due.
    const hasOverdue = unpaid.some((loan) =>
      loan._count.installments > 0
        ? loan.installments.some((i) => i.dueDate < asOf)
        : loan.dueDate < asOf,
    );
    return {
      repaidLoans,
      hasOverdue,
      isNpl: nplBorrowers > 0,
      hasLinkedAccount: linkedAccounts > 0,
    };
  }

  async accountName(phones: readonly string[], customerId: string): Promise<string | null> {
    const accounts = await this.prisma.db.phoneAccount.findMany({
      where: { phoneNumber: { in: [...phones] }, customerName: { not: null } },
      select: { customerName: true, isActive: true, phoneNumber: true },
    });
    const best =
      accounts.find((a) => a.isActive && a.phoneNumber === customerId) ??
      accounts.find((a) => a.isActive) ??
      accounts[0];
    const name = best?.customerName?.trim();
    return name ? toTitleCase(name) : null;
  }
}
