import { staffForward } from '@/features/gebeya-core/api/forward';

/**
 * Route handlers for Gebeya's audit-log screen (both audit stores) at
 * /api/business-audit/logs — AppCore's own audit API owns /api/audit-logs.
 */

/** /api/business-audit/logs (?id= one event, ?meta=1 filter values, filters + paging) */
export const logs = staffForward('/business-audit/logs');

/** /api/business-audit/logs/export (file download) */
export const exportLogs = staffForward('/business-audit/logs/export');
