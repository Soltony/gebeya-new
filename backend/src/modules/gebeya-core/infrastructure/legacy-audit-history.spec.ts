import { z } from 'zod';
import { IMPORTED_FROM, legacyAuditId, toImportedRecord } from './legacy-audit-history.js';

const row = (over: Partial<Parameters<typeof toImportedRecord>[0]> = {}) => ({
  id: 'cmnrlxzk8000onww4f3hel7mh',
  actorId: 'u1',
  action: 'DISBURSEMENT_REVERSED',
  entity: 'LOAN',
  entityId: 'loan-1',
  details: JSON.stringify({ transactionId: 'T-77', amount: 1200 }),
  ipAddress: '10.0.0.5',
  userAgent: 'Mozilla/5.0',
  createdAt: new Date('2026-05-01T08:30:00Z'),
  ...over,
});

describe('copying the original audit log into the audit trail', () => {
  it('gives each original record a fixed UUID (re-runs skip it; the API accepts it)', () => {
    const id = legacyAuditId('cmnrlxzk8000onww4f3hel7mh');
    expect(id).toBe(legacyAuditId('cmnrlxzk8000onww4f3hel7mh'));
    expect(id).not.toBe(legacyAuditId('cmnrlxzk8000onww4f3hel7mi'));
    expect(z.uuid().safeParse(id).success).toBe(true);
  });

  it('keeps time, actor, action, entity and details, and marks the record as imported', () => {
    const record = toImportedRecord(row(), '0911000001');
    expect(record).toMatchObject({
      id: legacyAuditId('cmnrlxzk8000onww4f3hel7mh'),
      occurredAt: new Date('2026-05-01T08:30:00Z'),
      actorId: 'u1',
      actorUsername: '0911000001',
      action: 'DISBURSEMENT_REVERSED',
      category: 'FINANCIAL',
      outcome: 'SUCCESS',
      resourceType: 'LOAN',
      resourceId: 'loan-1',
      ipAddress: '10.0.0.5',
      userAgent: 'Mozilla/5.0',
    });
    // Flat, like events the backend writes now: checks on detail fields keep working.
    expect(record.metadata).toEqual({
      transactionId: 'T-77',
      amount: 1200,
      importedFrom: IMPORTED_FROM,
      legacyId: 'cmnrlxzk8000onww4f3hel7mh',
    });
  });

  it('drops "N/A" placeholders and keeps non-JSON details as text', () => {
    const record = toImportedRecord(
      row({ ipAddress: 'N/A', userAgent: 'N/A', details: 'plain note', action: 'LOGIN_FAILED' }),
      null,
    );
    expect(record.ipAddress).toBeNull();
    expect(record.userAgent).toBeNull();
    expect(record.outcome).toBe('FAILURE');
    expect(record.metadata).toMatchObject({ value: 'plain note', importedFrom: IMPORTED_FROM });
  });
});
