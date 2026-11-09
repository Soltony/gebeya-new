/**
 * Development / test seed. Idempotent: safe to run repeatedly.
 *
 *   npm run db:seed
 *
 * The Gebeya seed (standard roles with their stored permission flags, the
 * super-admin account and the manual-repayment policy) plus the AppCore
 * reference data lists. An existing database (e.g. a restored BNPLDB copy)
 * keeps every role, user and policy it already has: roles and users are only
 * created when missing.
 *
 * The super admin's first password is SEED_SUPER_ADMIN_PASSWORD when set (it
 * must meet the policy below), otherwise a random one printed once; it must be
 * changed at the first sign-in. No password is written in this file. A super
 * admin seeded by an earlier release, whose password was published in this
 * file and who has never signed in since, gets a new password the same way.
 *
 * NEVER run against production.
 */
import 'dotenv/config';
import { randomBytes, randomInt } from 'node:crypto';
import { PrismaMssql } from '@prisma/adapter-mssql';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { REFERENCE_DATA } from './seed-reference-data.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaMssql(process.env.DATABASE_URL!) });
const SEED_ACTOR = 'system:seed';
/**
 * Who set the super admin's current password when the seed did: this release.
 * Earlier releases left `system:seed`, with the password that was in this file.
 */
const SEED_PASSWORD_ACTOR = 'system:seed:password';

type Flags = { create: boolean; read: boolean; update: boolean; delete: boolean; approve?: boolean };
const all: Flags = { create: true, read: true, update: true, delete: true };
const none: Flags = { create: false, read: false, update: false, delete: false };
const readOnly: Flags = { ...none, read: true };

/** Role permissions exactly as the original Gebeya seed stores them. */
const PERMISSIONS: Record<string, Record<string, Flags>> = {
  superAdmin: {
    dashboard: all,
    reports: all,
    'access-control': all,
    'scoring-engine': all,
    settings: all,
    providers: all,
    products: all,
    tax: all,
    approvals: all,
    npl: all,
    'npl-collection': all,
    'audit-logs': all,
    'manual-repayment': { ...all, approve: true },
    'repayment-approvals': { ...all, approve: true },
    affiliates: all,
    points: all,
  },
  loanProvider: {
    dashboard: readOnly,
    reports: { ...none, create: true, read: true },
    'access-control': none,
    'scoring-engine': { ...none, read: true, update: true },
    settings: { ...none, read: true, update: true },
    products: all,
    tax: readOnly,
    approvals: none,
    npl: none,
    'npl-collection': none,
    'audit-logs': none,
    'manual-repayment': none,
    'repayment-approvals': none,
    affiliates: none,
    points: none,
  },
  reconciliation: {
    dashboard: readOnly,
    reports: readOnly,
    'access-control': none,
    'scoring-engine': none,
    settings: none,
    products: none,
    tax: readOnly,
    approvals: none,
    npl: none,
    'npl-collection': none,
    'audit-logs': none,
    'manual-repayment': readOnly,
    'repayment-approvals': readOnly,
    affiliates: none,
    points: none,
  },
};

const ROLES: Array<{ name: string; code: string; permissions: Record<string, Flags>; system: boolean }> = [
  { name: 'Super Admin', code: 'SUPER_ADMIN', permissions: PERMISSIONS.superAdmin!, system: true },
  { name: 'Loan Provider', code: 'LOAN_PROVIDER', permissions: PERMISSIONS.loanProvider!, system: true },
  { name: 'Reconciliation', code: 'RECONCILIATION', permissions: PERMISSIONS.reconciliation!, system: false },
  { name: 'Approver', code: 'APPROVER', permissions: PERMISSIONS.superAdmin!, system: false },
];

async function seedRoles(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const role of ROLES) {
    const existing = await prisma.role.findUnique({ where: { name: role.name } });
    const saved =
      existing ??
      (await prisma.role.create({
        data: {
          name: role.name,
          code: role.code,
          isSystem: role.system,
          permissions: JSON.stringify(role.permissions),
          createdBy: SEED_ACTOR,
          updatedBy: SEED_ACTOR,
        },
      }));
    ids.set(role.name, saved.id);
  }
  return ids;
}

/** At least 12 characters with upper- and lower-case letters, a digit and a symbol. */
const isStrongPassword = (password: string): boolean =>
  password.length >= 12 &&
  /[a-z]/.test(password) &&
  /[A-Z]/.test(password) &&
  /\d/.test(password) &&
  /[^A-Za-z0-9]/.test(password);

/** 28 characters from the CSPRNG, one of each kind the policy asks for among them. */
function generatePassword(): string {
  const pick = (alphabet: string) => alphabet[randomInt(alphabet.length)]!;
  const chars = [
    ...randomBytes(18).toString('base64url'),
    pick('ABCDEFGHJKLMNPQRSTUVWXYZ'),
    pick('abcdefghijkmnopqrstuvwxyz'),
    pick('23456789'),
    pick('!@#$%^&*'),
  ];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

/** SEED_SUPER_ADMIN_PASSWORD when set, otherwise a random password to print once. */
function initialAdminPassword(): { password: string; generated: boolean } {
  const configured = process.env.SEED_SUPER_ADMIN_PASSWORD?.trim();
  if (!configured) return { password: generatePassword(), generated: true };
  if (!isStrongPassword(configured)) {
    throw new Error(
      'SEED_SUPER_ADMIN_PASSWORD must have at least 12 characters, with upper- and lower-case letters, a digit and a symbol.',
    );
  }
  return { password: configured, generated: false };
}

type AdminOutcome =
  | { action: 'kept' }
  | { action: 'created' | 'rotated'; password: string; generated: boolean };

async function seedSuperAdmin(roleId: string): Promise<AdminOutcome> {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: 'admin@example.com' }, { phoneNumber: '0900000000' }] },
  });
  // Seeded by an earlier release and never signed in since (the forced change
  // is still pending, nobody else set a password): its password is public.
  const stillOnPublishedPassword =
    existing?.createdBy === SEED_ACTOR &&
    existing.updatedBy === SEED_ACTOR &&
    existing.passwordChangeRequired;
  if (existing && !stillOnPublishedPassword) return { action: 'kept' };

  const { password, generated } = initialAdminPassword();
  const hash = await bcrypt.hash(password, 12);
  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: { password: hash, passwordChangeRequired: true, updatedBy: SEED_PASSWORD_ACTOR },
    });
    return { action: 'rotated', password, generated };
  }
  await prisma.user.create({
    data: {
      fullName: 'Super Admin',
      email: 'admin@example.com',
      phoneNumber: '0900000000',
      password: hash,
      passwordChangeRequired: true,
      status: 'Active',
      roleId,
      createdBy: SEED_ACTOR,
      updatedBy: SEED_PASSWORD_ACTOR,
    },
  });
  return { action: 'created', password, generated };
}

/** Manual repayment policy. Created once; a bank-tuned policy survives a re-seed. */
async function seedManualRepaymentPolicy(): Promise<void> {
  await prisma.manualRepaymentConfig.upsert({
    where: { id: 'global' },
    update: {},
    create: { id: 'global', makerApprovalLimit: null, requireAttachment: false, notifyCustomer: true },
  });
}

async function seedReferenceData(): Promise<number> {
  for (const list of REFERENCE_DATA) {
    const attributes = JSON.stringify(list.attributes);
    const type = await prisma.referenceDataType.upsert({
      where: { code: list.code },
      update: {
        name: list.name,
        description: list.description,
        attributes,
        parentTypeCode: list.parentTypeCode ?? null,
        isSystem: list.isSystem,
      },
      create: {
        code: list.code,
        name: list.name,
        description: list.description,
        attributes,
        parentTypeCode: list.parentTypeCode ?? null,
        isSystem: list.isSystem,
        createdBy: SEED_ACTOR,
        updatedBy: SEED_ACTOR,
      },
    });
    let order = 0;
    for (const item of list.items) {
      order += 10;
      const data = {
        label: item.label,
        labels: JSON.stringify(item.am ? { am: item.am } : {}),
        parentCode: item.parent ?? null,
        attributes: JSON.stringify(item.attributes ?? {}),
        sortOrder: order,
        active: item.active ?? true,
      };
      await prisma.referenceDataItem.upsert({
        where: { typeId_code: { typeId: type.id, code: item.code } },
        update: data,
        create: {
          ...data,
          typeId: type.id,
          code: item.code,
          createdBy: SEED_ACTOR,
          updatedBy: SEED_ACTOR,
        },
      });
    }
  }
  return REFERENCE_DATA.length;
}

async function main(): Promise<void> {
  const roles = await seedRoles();
  const admin = await seedSuperAdmin(roles.get('Super Admin')!);
  await seedManualRepaymentPolicy();
  const lists = await seedReferenceData();
  console.log(
    `Seeded ${ROLES.length} standard roles (missing ones created), ` +
      `${admin.action === 'created' ? 'the super-admin account' : 'no new accounts'}, the manual repayment policy and ${lists} reference lists.`,
  );
  if (admin.action !== 'kept') {
    if (admin.action === 'rotated') {
      console.log(
        'The super admin had never signed in and still had the password published by an earlier release: it has a new one.',
      );
    }
    console.log(
      admin.generated
        ? `Super admin: phone 0900000000, password ${admin.password} (shown once; change it at the first sign-in).`
        : 'Super admin: phone 0900000000, password from SEED_SUPER_ADMIN_PASSWORD (change it at the first sign-in).',
    );
  }
}

try {
  await main();
} catch (error: unknown) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
