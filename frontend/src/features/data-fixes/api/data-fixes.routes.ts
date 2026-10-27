import { relayRoute } from '@/features/gebeya-core/api/relay';

/**
 * /api/admin/data-fixes/repayment — the operator data fix (curl / Postman with
 * x-data-fix-token; answers 404 unless DATA_FIX_TOKEN is configured).
 */
export const repaymentFix = relayRoute({
  to: '/admin/data-fixes/repayment',
  passHeaders: ['x-data-fix-token'],
  timeoutMs: 600_000,
});
