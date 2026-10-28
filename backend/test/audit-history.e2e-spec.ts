import bcrypt from 'bcryptjs';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { AuditIntegrityService } from '#modules/audit/application/audit-integrity.service.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  LegacyAuditHistory,
  legacyAuditId,
} from '#modules/gebeya-core/infrastructure/legacy-audit-history.js';
import { unique, useApi } from './support/api.js';

/**
 * Gebeya's Audit Logs screen merged into Governance › Audit: the original
 * AuditLog table is copied once into the hash-chained trail (re-runs skip),
 * the audit-logs flag opens the trail without details, the Auditor role sees
 * them, Gebeya's checks of past events find each record once, and the chain
 * still verifies.
 */

const api = useApi();
const PASSWORD = 'Gebeya!Audit2026';
const phone = () => `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

interface AuditEntry {
  id: string;
  occurredAt: string;
  action: string;
  resourceId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
}

let db: PrismaService['client'];
let entityId: string;
let legacyId: string;
let auditorPhone: string;
let readerPhone: string;

async function account(roleId: string, label: string): Promise<string> {
  const phoneNumber = phone();
  await db.user.create({
    data: {
      fullName: `${label} ${phoneNumber}`,
      email: `${unique('audit')}@nib.et`,
      phoneNumber,
      password: await bcrypt.hash(PASSWORD, 10),
      passwordChangeRequired: false,
      status: 'Active',
      roleId,
    },
  });
  return phoneNumber;
}

async function staff(roleName: string, permissions: Record<string, unknown>): Promise<string> {
  const role = await db.role.create({
    data: { name: unique(roleName), permissions: JSON.stringify(permissions) },
  });
  return account(role.id, roleName.trim());
}

beforeAll(async () => {
  db = api.app.get(PrismaService).client;
  // An "Auditor" role (by name, as the original), and a role holding only the flag.
  const auditorRole =
    (await db.role.findFirst({ where: { name: 'Auditor', deletedAt: null } })) ??
    (await db.role.create({ data: { name: 'Auditor', permissions: '{}' } }));
  auditorPhone = await account(auditorRole.id, 'Auditor');
  readerPhone = await staff('Audit Reader ', {
    'audit-logs': { create: false, read: true, update: false, delete: false },
  });

  // An event of the original application, months before this backend existed.
  entityId = unique('loan-');
  const legacy = await db.legacyAuditLog.create({
    data: {
      actorId: 'legacy-actor',
      action: 'DISBURSEMENT_REVERSED',
      entity: 'LOAN',
      entityId,
      details: JSON.stringify({ transactionId: `T-${entityId}`, amount: 1200 }),
      ipAddress: '10.9.8.7',
      userAgent: 'LegacyBrowser/1.0',
      createdAt: new Date('2026-05-01T08:30:00Z'),
    },
  });
  legacyId = legacy.id;
});

describe('the original audit history in Governance › Audit', () => {
  it('is copied once, keeping the original time and details; a re-run skips it', async () => {
    const history = api.app.get(LegacyAuditHistory);
    const first = await history.import();
    expect(first.total).toBeGreaterThan(0);
    expect(first.imported).toBeGreaterThanOrEqual(1);

    const copy = await db.auditLog.findUniqueOrThrow({ where: { id: legacyAuditId(legacyId) } });
    expect(copy.occurredAt.toISOString()).toBe('2026-05-01T08:30:00.000Z');
    expect(copy.hash).not.toBeNull();
    expect(JSON.parse(copy.metadata!)).toMatchObject({
      transactionId: `T-${entityId}`,
      importedFrom: 'AuditLog',
      legacyId,
    });

    const again = await history.import();
    expect(again.imported).toBe(0);
    expect(again.skipped).toBe(again.total);
    expect(await db.auditLog.count({ where: { action: 'AUDIT_HISTORY_IMPORTED' } })).toBe(1);
  });

  it('is found once by the checks of past events (both stores are no longer merged)', async () => {
    const audit = api.app.get(BusinessAudit);
    const found = await audit.find({ action: 'DISBURSEMENT_REVERSED', entityId });
    expect(found).toHaveLength(1);
    expect(
      await audit.exists({ action: 'DISBURSEMENT_REVERSED', detailsContains: `T-${entityId}` }),
    ).toBe(true);
  });

  it('shows details to the Auditor and withholds them from the Audit Logs flag', async () => {
    const path = `/api/v1/audit-logs?filter[resourceId]=${encodeURIComponent(entityId)}`;

    const auditor = await api.as(auditorPhone, PASSWORD);
    const full = await auditor.get<AuditEntry[]>(path);
    expect(full.status).toBe(200);
    expect(full.body.data).toHaveLength(1);
    expect(full.body.data[0]).toMatchObject({
      id: legacyAuditId(legacyId),
      occurredAt: '2026-05-01T08:30:00.000Z',
      ipAddress: '10.9.8.7',
      userAgent: 'LegacyBrowser/1.0',
      metadata: expect.objectContaining({ transactionId: `T-${entityId}` }),
    });
    const one = await auditor.get<AuditEntry>(`/api/v1/audit-logs/${legacyAuditId(legacyId)}`);
    expect(one.status).toBe(200);

    const reader = await api.as(readerPhone, PASSWORD);
    const limited = await reader.get<AuditEntry[]>(path);
    expect(limited.status).toBe(200);
    expect(limited.body.data[0]).toMatchObject({
      action: 'DISBURSEMENT_REVERSED',
      resourceId: entityId,
      ipAddress: null,
      userAgent: null,
      metadata: null,
    });
  });

  it('leaves the tamper-evident chain intact', async () => {
    const report = await api.app.get(AuditIntegrityService).verify(null);
    expect(report.status).toBe('INTACT');
  });
});
