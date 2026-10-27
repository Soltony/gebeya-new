import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import AuditLogsPage from '@/features/business-audit/components/audit-logs-page';

export const metadata: Metadata = { title: 'Audit Logs' };

export default async function Page() {
  await requireUser({ permission: 'audit-logs:read' });
  return <AuditLogsPage />;
}
