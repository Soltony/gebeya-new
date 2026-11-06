/**
 * Development / test seed. Idempotent: safe to run repeatedly.
 *
 *   npm run db:seed
 *
 * The Gebeya seed (standard roles with their stored permission flags, the
 * super-admin account and the manual-repayment policy) plus the AppCore
 * reference data lists. An existing database (e.g. a restored BNPLDB copy)
 * keeps every role, user and policy it already has: roles and users are only
 * created when missing, and the super-admin password is never reset.
 *
 * NEVER run against production.
 */
import 'dotenv/config';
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

async function seedSuperAdmin(roleId: string): Promise<boolean> {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: 'admin@example.com' }, { phoneNumber: '0900000000' }] },
  });
  if (existing) return false;
  await prisma.user.create({
    data: {
      fullName: 'Super Admin',
      email: 'admin@example.com',
      phoneNumber: '0900000000',
      password: await bcrypt.hash('SuperAdm!2025', 12),
      passwordChangeRequired: true,
      status: 'Active',
      roleId,
      createdBy: SEED_ACTOR,
      updatedBy: SEED_ACTOR,
    },
  });
  return true;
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
  const createdAdmin = await seedSuperAdmin(roles.get('Super Admin')!);
  await seedManualRepaymentPolicy();
  const lists = await seedReferenceData();
  console.log(
    `Seeded ${ROLES.length} standard roles (missing ones created), ` +
      `${createdAdmin ? 'the super-admin account' : 'no new accounts'}, the manual repayment policy and ${lists} reference lists.`,
  );
  if (createdAdmin) {
    console.log('Super admin: phone 0900000000 / SuperAdm!2025 (change it at first sign-in).');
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
