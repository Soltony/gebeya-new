import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { BorrowerAccounts } from '../application/borrower-accounts.port.js';

/** gebeya/src/lib/account-utils.ts, unchanged in behaviour (falls back to the phone itself). */
@Injectable()
export class PrismaBorrowerAccounts implements BorrowerAccounts {
  private readonly logger = new Logger('BorrowerAccounts');

  constructor(private readonly prisma: PrismaService) {}

  async phoneNumbersForAccount(phoneNumber: string): Promise<string[]> {
    try {
      const phoneAccountsForBorrower = await this.prisma.db.phoneAccount.findMany({
        where: { phoneNumber },
        select: { accountNumber: true },
        distinct: ['accountNumber'],
      });
      if (phoneAccountsForBorrower.length === 0) return [phoneNumber];

      const accountNumbers = phoneAccountsForBorrower.map((pa) => pa.accountNumber);
      const allPhoneAccounts = await this.prisma.db.phoneAccount.findMany({
        where: { accountNumber: { in: accountNumbers } },
        select: { phoneNumber: true },
        distinct: ['phoneNumber'],
      });
      const phoneNumbers = allPhoneAccounts.map((pa) => pa.phoneNumber);
      return phoneNumbers.length > 0 ? phoneNumbers : [phoneNumber];
    } catch (error) {
      this.logger.error({ err: error }, 'Error retrieving phone numbers for account');
      return [phoneNumber];
    }
  }

  async activeAccountNumber(phoneNumber: string): Promise<string | null> {
    try {
      const activeAccount = await this.prisma.db.phoneAccount.findFirst({
        where: { phoneNumber, isActive: true },
        select: { accountNumber: true },
      });
      return activeAccount?.accountNumber || null;
    } catch (error) {
      this.logger.error({ err: error }, 'Error retrieving active account number');
      return null;
    }
  }
}
