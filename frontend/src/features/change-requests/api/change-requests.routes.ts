import { staffForward } from '@/features/gebeya-core/api/forward';
import { bodyId, bodyWithout } from '@/features/gebeya-core/api/targets';

/** Route handlers for the maker–checker workflow — re-exported by the thin files under app/api. */

/**
 * /api/change-requests/decision — Gebeya's POST /api/approvals
 * ({ changeId, approved, rejectionReason }); AppCore's approvals own /api/approvals.
 */
export const decide = staffForward((call) => ({
  path: `/change-requests/${bodyId(call, 'changeId', 'Change ID is required')}/decision`,
  body: bodyWithout(call, 'changeId'),
}));

/** /api/settings/pending-changes — submit a change for approval (lib/fetch-utils#postPendingChange). */
export const submit = staffForward('/change-requests');
