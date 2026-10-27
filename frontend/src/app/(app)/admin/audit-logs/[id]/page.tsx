import type { Metadata } from 'next';
import Link from 'next/link';
import { format } from 'date-fns';
import { requireUser } from '@/features/auth/api/session';
import { staffPageAttempt, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/shadcn/card';

export const metadata: Metadata = { title: 'Audit Log Detail' };

/* Moved from gebeya/src/app/admin/audit-logs/[id]/page.tsx; the record, its actor
   and the change request come from the backend (both audit stores). */

interface AuditLogRecord {
  id: string;
  actorId: string;
  actor: { id: string; fullName: string; email: string } | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface ChangeRecord {
  status: string;
  changeType: string;
  payload: string;
  createdById: string;
  approvedById: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  createdBy: { id: string; fullName: string; email: string } | null;
  approvedBy: { id: string; fullName: string; email: string } | null;
}

function prettyJson(value: unknown) {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch {
    return String(value ?? '');
  }
}

function safeParseJson(text: string | null | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

function omitFileContentForDisplay(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(omitFileContentForDisplay);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === 'fileContent') {
      out[k] = '[omitted: fileContent]';
      continue;
    }
    out[k] = omitFileContentForDisplay(v);
  }
  return out;
}

export default async function AuditLogDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  await requireUser({ permission: 'audit-logs:read' });
  const { id } = await params;

  const [user, found] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageAttempt<AuditLogRecord>('/business-audit/logs', { id }),
  ]);
  const isPrivileged = user.role === 'Super Admin' || user.role === 'Auditor';

  if (!found.ok) {
    return (
      <div className="p-8">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-semibold">Audit Log Detail</h1>
          <Button asChild variant="ghost">
            <Link href="/admin/audit-logs">Back</Link>
          </Button>
        </div>
        <Card>
          <CardContent>
            <div className="py-8 text-center">Not found.</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // The backend leaves out details, IP address and user agent for other roles.
  const sanitizedLog = found.data;
  const actor = sanitizedLog.actor;

  const detailsObj = safeParseJson(isPrivileged ? sanitizedLog.details : null);
  const changeId = detailsObj?.changeRequestId || detailsObj?.changeId;

  const change =
    typeof changeId === 'string' && changeId.trim() && isPrivileged
      ? await staffPageAttempt<ChangeRecord>(
          `/change-requests/${encodeURIComponent(changeId)}`,
        ).then((r) => (r.ok ? r.data : null))
      : null;

  const changePayloadObj = safeParseJson(change?.payload);

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-semibold">Audit Log Detail</h1>
        <Button asChild className="bg-yellow-500 text-black hover:bg-yellow-600">
          <Link href="/admin/audit-logs">Back</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Log #{sanitizedLog.id}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div className="text-muted-foreground">Date</div>
              <div className="col-span-2 font-mono">
                {format(new Date(sanitizedLog.createdAt), 'yyyy-MM-dd HH:mm:ss')}
              </div>

              <div className="text-muted-foreground">Actor</div>
              <div className="col-span-2">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">{actor?.fullName || 'Unknown user'}</span>
                  <span className="text-xs text-muted-foreground font-mono break-all">
                    {actor?.email || sanitizedLog.actorId}
                  </span>
                </div>
              </div>

              <div className="text-muted-foreground">Action</div>
              <div className="col-span-2">{sanitizedLog.action}</div>

              <div className="text-muted-foreground">Entity</div>
              <div className="col-span-2">{sanitizedLog.entity || '—'}</div>

              <div className="text-muted-foreground">Entity ID</div>
              <div className="col-span-2 font-mono break-all">{sanitizedLog.entityId || '—'}</div>

              <div className="text-muted-foreground">IP Address</div>
              <div className="col-span-2 font-mono break-all">
                {sanitizedLog.ipAddress || 'N/A'}
              </div>

              <div className="text-muted-foreground">User Agent</div>
              <div className="col-span-2 font-mono break-all">
                {sanitizedLog.userAgent || 'N/A'}
              </div>
            </div>

            <div>
              <div className="text-sm font-medium">Details</div>
              <pre className="mt-2 w-full overflow-auto rounded-md bg-muted p-4 text-sm">
                <code>{prettyJson(omitFileContentForDisplay(detailsObj))}</code>
              </pre>
            </div>

            {change && (
              <>
                <div className="text-sm font-medium">Change Request</div>
                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div className="text-muted-foreground">Status</div>
                  <div className="col-span-2">{change.status}</div>

                  <div className="text-muted-foreground">Type</div>
                  <div className="col-span-2">{change.changeType}</div>

                  <div className="text-muted-foreground">Requested By</div>
                  <div className="col-span-2">
                    {change.createdBy
                      ? `${change.createdBy.fullName} (${change.createdBy.email})`
                      : change.createdById}
                  </div>

                  <div className="text-muted-foreground">Approved By</div>
                  <div className="col-span-2">
                    {change.approvedBy
                      ? `${change.approvedBy.fullName} (${change.approvedBy.email})`
                      : change.approvedById || '—'}
                  </div>

                  <div className="text-muted-foreground">Approved At</div>
                  <div className="col-span-2 font-mono">
                    {change.approvedAt
                      ? format(new Date(change.approvedAt), 'yyyy-MM-dd HH:mm:ss')
                      : '—'}
                  </div>

                  <div className="text-muted-foreground">Rejection Reason</div>
                  <div className="col-span-2">{change.rejectionReason || '—'}</div>
                </div>

                <div>
                  <div className="text-sm font-medium">Change Payload</div>
                  <pre className="mt-2 w-full overflow-auto rounded-md bg-muted p-4 text-sm">
                    <code>{prettyJson(omitFileContentForDisplay(changePayloadObj))}</code>
                  </pre>
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
