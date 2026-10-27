import { staffForward } from '@/features/gebeya-core/api/forward';
import { relayRoute } from '@/features/gebeya-core/api/relay';

/** Route handlers for NPL collection through the core banking system — re-exported under app/api. */

/** /api/cbs/notifications */
export const notifications = staffForward('/cbs/notifications');

/** /api/cbs/notifications/[id]/retry */
export const retryNotification = staffForward<{ id: string }>(
  ({ params }) => `/cbs/notifications/${encodeURIComponent(params.id)}/retry`,
);

/** /api/cbs/npl/upload (GET history, POST upload now) */
export const nplUpload = staffForward('/cbs/npl/upload');

/** /api/cbs/npl/delete (GET history, POST delete accounts) */
export const nplDelete = staffForward('/cbs/npl/delete');

/** /api/cbs/npl/stale */
export const nplStale = staffForward('/cbs/npl/stale');

/** /api/cbs/notifications/credit — the bank's credit notifications (public URL; Bearer / x-cbs-token). */
export const creditNotification = relayRoute({
  to: '/cbs/notifications/credit',
  passHeaders: ['x-cbs-token'],
});
