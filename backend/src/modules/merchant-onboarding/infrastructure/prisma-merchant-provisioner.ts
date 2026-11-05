import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '#core/application/ports/password-hasher.port.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  isMerchantPortalRole,
  parseStoredPermissions,
  PRIVILEGED_ROLE_NAMES,
} from '#modules/roles/domain/role-permissions.js';
import { generateTemporaryPassword } from '#modules/users/application/user-admin.use-cases.js';
import type {
  MerchantProvisioner,
  ProvisionInput,
  ProvisionResult,
  SignInDetails,
} from '../application/onboarding.ports.js';
import { localPhone } from '../domain/application.js';

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * The merchant an approved application becomes, with its merchant user (the
 * applicant, signing in with the phone they verified), as a branch staff
 * member would create them on the Branch page. Runs in the caller's
 * transaction: a refusal leaves nothing behind.
 */
@Injectable()
export class PrismaMerchantProvisioner implements MerchantProvisioner {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  async provision({
    application,
    policy,
    overrides,
    actorId,
  }: ProvisionInput): Promise<ProvisionResult> {
    const db = this.prisma.db;
    const answers = application.answers;
    const name = textOf(answers.businessName);
    if (!name) throw refused('The application has no business name.');
    const accountNumber = textOf(answers.accountNumber);
    const email = textOf(answers.email)?.toLowerCase() ?? null;
    const contactName = textOf(answers.contactName);
    const phone = localPhone(application.phone);

    const branchId =
      overrides.branchId !== undefined
        ? overrides.branchId
        : (textOf(answers.branchId) ?? policy.approval.defaultBranchId);
    if (branchId) {
      const branch = await db.branch.findUnique({
        where: { id: branchId },
        select: { status: true },
      });
      if (!branch || branch.status !== 'ACTIVE')
        throw refused('The chosen branch does not exist or is not active.');
    }
    const sameName = await db.merchant.findFirst({ where: { name }, select: { id: true } });
    if (sameName) throw refused(`A merchant named “${name}” already exists.`);
    if (accountNumber) {
      const sameAccount = await db.merchant.findFirst({
        where: { accountNumber },
        select: { name: true },
      });
      if (sameAccount)
        throw refused(
          `The account ${accountNumber} already belongs to the merchant “${sameAccount.name}”.`,
        );
    }

    const logo = await db.merchantApplicationFile.findFirst({
      where: { applicationId: application.id, fieldKey: 'logo' },
      orderBy: { createdAt: 'asc' },
      select: { contentType: true, content: true },
    });

    let merchantId: string;
    try {
      const merchant = await db.merchant.create({
        data: {
          name,
          accountNumber,
          branchId,
          iconUrl: logo
            ? `data:${logo.contentType};base64,${Buffer.from(logo.content).toString('base64')}`
            : null,
          contactPersonName: contactName,
          contactPersonPhone: phone,
          contactPersonEmail: email,
          additionalContactInfo: textOf(answers.additionalContactInfo),
          bnplEnabled: overrides.bnplEnabled ?? policy.approval.bnplEnabled,
          status: overrides.merchantStatus ?? policy.approval.merchantStatus,
        },
        select: { id: true },
      });
      merchantId = merchant.id;
    } catch (error) {
      throw uniqueRefusal(error, 'A merchant with this name or account number already exists.');
    }

    if (!policy.approval.createUser) return { merchantId, merchantName: name, user: null };

    const roleName = policy.approval.roleName;
    if (PRIVILEGED_ROLE_NAMES.includes(roleName))
      throw refused(`A self-registered merchant cannot be given the ${roleName} role.`);
    const role = await db.role.findFirst({
      where: { name: roleName, deletedAt: null },
      select: { id: true, name: true, permissions: true },
    });
    if (!role) throw refused(`There is no role named “${roleName}” for the merchant user.`);
    // An outside applicant gets the merchant portal and nothing of the bank's own.
    if (!isMerchantPortalRole(parseStoredPermissions(role.permissions), role.name))
      throw refused(
        `The ${roleName} role gives more than the merchant portal: a self-registered merchant cannot be given it.`,
      );
    if (!email) throw refused('The application has no e-mail address for the merchant user.');
    // Unique even among deleted accounts.
    const taken = await db.user.findFirst({
      where: { OR: [{ phoneNumber: phone }, { email }] },
      select: { phoneNumber: true },
    });
    if (taken)
      throw refused(
        taken.phoneNumber === phone
          ? `The phone number ${phone} already has a Gebeya account. Link it to the merchant on the Branch page, or turn the merchant user off in the registration settings.`
          : `The e-mail ${email} is already used by a Gebeya account.`,
      );

    const password = generateTemporaryPassword();
    try {
      const user = await db.user.create({
        data: {
          fullName: contactName ?? name,
          email,
          phoneNumber: phone,
          password: await this.hasher.hash(password),
          passwordChangeRequired: true,
          status: 'Active',
          roleId: role.id,
          merchantId,
          createdBy: actorId.slice(0, 64),
        },
        select: { id: true },
      });
      return {
        merchantId,
        merchantName: name,
        user: { id: user.id, phoneNumber: phone, email, password },
      };
    } catch (error) {
      throw uniqueRefusal(error, 'The phone number or e-mail is already used by a Gebeya account.');
    }
  }

  async newPassword(
    userId: string,
    merchantId: string,
    actorId: string,
  ): Promise<SignInDetails | null> {
    const db = this.prisma.db;
    const user = await db.user.findFirst({
      where: { id: userId, merchantId, deletedAt: null },
      select: { phoneNumber: true, email: true, status: true, lockedUntil: true },
    });
    if (!user) return null;
    const password = generateTemporaryPassword();
    // As a password reset does: a lockout after wrong passwords ends; an administrator's lock stays.
    const lockedOut = user.status === 'Locked' && !!user.lockedUntil;
    await db.user.update({
      where: { id: userId },
      data: {
        password: await this.hasher.hash(password),
        passwordChangeRequired: true,
        passwordChangedAt: new Date(),
        failedLoginAttempts: 0,
        ...(lockedOut && { status: 'Active', lockedUntil: null }),
        updatedBy: actorId.slice(0, 64),
        version: { increment: 1 },
      },
    });
    return { phoneNumber: user.phoneNumber, email: user.email, password };
  }
}

function uniqueRefusal(error: unknown, message: string): unknown {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
    ? refused(message)
    : error;
}
