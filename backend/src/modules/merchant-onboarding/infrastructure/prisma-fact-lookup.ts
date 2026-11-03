import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { Answers } from '../application/engine.js';
import type { FactLookup } from '../application/onboarding.ports.js';
import type { FactKey, FactValue, Facts } from '../application/policy.js';
import { phoneSpellings } from '../domain/application.js';

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * The facts criteria test (policy.ts FACTS), from this database. Only the
 * facts the rules use are looked up. Merchant names and e-mails compare
 * without regard to case (the database collation).
 */
@Injectable()
export class PrismaFactLookup implements FactLookup {
  constructor(private readonly prisma: PrismaService) {}

  async lookup(input: {
    applicationId: string;
    phone: string;
    answers: Answers;
    keys: ReadonlySet<FactKey>;
  }): Promise<Facts> {
    const db = this.prisma.db;
    const phones = phoneSpellings(input.phone);
    const account = textOf(input.answers.accountNumber);
    const name = textOf(input.answers.businessName);
    const email = textOf(input.answers.email)?.toLowerCase() ?? null;
    const exists = (row: unknown) => row !== null;

    const lookups: Record<FactKey, () => Promise<FactValue>> = {
      accountNumberInUse: async () =>
        !!account &&
        exists(
          await db.merchant.findFirst({ where: { accountNumber: account }, select: { id: true } }),
        ),
      businessNameInUse: async () =>
        !!name && exists(await db.merchant.findFirst({ where: { name }, select: { id: true } })),
      phoneHasAccount: async () =>
        exists(
          await db.user.findFirst({
            where: { phoneNumber: { in: phones }, deletedAt: null },
            select: { id: true },
          }),
        ),
      emailHasAccount: async () =>
        !!email &&
        exists(
          await db.user.findFirst({ where: { email, deletedAt: null }, select: { id: true } }),
        ),
      accountLinkedToPhone: async () =>
        !!account &&
        exists(
          await db.phoneAccount.findFirst({
            where: { phoneNumber: { in: phones }, accountNumber: account },
            select: { id: true },
          }),
        ),
      isCustomer: async () =>
        exists(
          await db.borrower.findFirst({ where: { id: { in: phones } }, select: { id: true } }),
        ),
      hasNplLoan: async () =>
        exists(
          await db.borrower.findFirst({
            where: { id: { in: phones }, status: 'NPL' },
            select: { id: true },
          }),
        ),
      declinedApplications: () =>
        db.merchantApplication.count({
          where: { phone: input.phone, status: 'DECLINED', id: { not: input.applicationId } },
        }),
    };

    const facts: Facts = {};
    await Promise.all(
      [...input.keys].map(async (key) => {
        facts[key] = await lookups[key]();
      }),
    );
    return facts;
  }
}
