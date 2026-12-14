import { describe, expect, it } from 'vitest';
import { jobCorrelationId } from './kv-job-scheduler.js';

const UUID = '2b8f71fb-9fd5-4eff-89d0-1f7bca303658';

describe('a job run’s correlation id', () => {
  it('is job-<name>-<uuid> when that fits', () => {
    expect(jobCorrelationId('approval-expiry', UUID)).toBe(`job-approval-expiry-${UUID}`);
    expect(jobCorrelationId('gebeya:interest-accrual', UUID)).toHaveLength(64);
  });

  it('fits the 64-character columns with a long, namespaced name', () => {
    // Was 69 characters: the reconciliation's audit record failed to save.
    expect(jobCorrelationId('gebeya:points-reconciliation', UUID)).toBe(
      'job-gebeya:points-reconciliation-2b8f71fb9fd5',
    );
    for (const name of [
      'gebeya:referral-earnings',
      'gebeya:points-redemptions',
      'gebeya:nib-push-reconcile',
      'gebeya:provider-distribution',
      'x'.repeat(64),
    ]) {
      const id = jobCorrelationId(name);
      expect(id.length, name).toBeLessThanOrEqual(64);
      expect(id).toMatch(/^job-.+-[0-9a-f]{12}$/);
    }
  });

  it('differs between runs', () => {
    const name = 'gebeya:points-reconciliation';
    expect(jobCorrelationId(name)).not.toBe(jobCorrelationId(name));
  });
});
