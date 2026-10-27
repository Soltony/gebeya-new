/* Moved from gebeya/src/app/api/cbs/npl/upload/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { cbsNplScript } from '#modules/cbs-npl/infrastructure/scripts/cbs-npl.script.js';
import { parseDayEnd, parseDayStart } from '#modules/gebeya-core/domain/as-of-date.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const REQUIRED_PERMS = ['npl-collection', 'npl'] as const;

const EXPORT_ROW_CAP = 10000;

/** /api/cbs/npl/upload — push the NPL list to the CBS now; upload history. */
export function cbsNplUploadRoute(deps: ScriptDeps) {
  const { prisma, getUserFromSession } = deps;
  const { uploadNplListToCbs } = cbsNplScript(deps);
  // Permission key used to gate access. Falls back to admin-level checks.

  // Upper bound on rows returned to an export request, to keep the payload sane.

  function userHasAnyPerm(user: any, action: 'read' | 'update' | 'create'): boolean {
    if (!user?.permissions) return false;
    return REQUIRED_PERMS.some((key) => Boolean(user.permissions[key]?.[action]));
  }

  /** Trigger a daily NPL bulk upload to the CBS. */
  async function POST(req: NextRequest) {
    void req;
    const user = await getUserFromSession({ allowRefresh: false });
    if (!user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    if (!userHasAnyPerm(user, 'update') && !userHasAnyPerm(user, 'create')) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const result = await uploadNplListToCbs({ triggeredByUserId: user.id, source: 'MANUAL' });
      return NextResponse.json(result, { status: result.success ? 200 : 502 });
    } catch (error: any) {
      return NextResponse.json(
        { error: error?.message || 'Internal Server Error' },
        { status: 500 },
      );
    }
  }

  /** List recent upload batches. */
  async function GET(req: NextRequest) {
    const user = await getUserFromSession({ allowRefresh: false });
    if (!user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    if (!userHasAnyPerm(user, 'read')) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 20)));
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    // `all=1` returns every matching row (capped) for spreadsheet exports.
    const exportAll = url.searchParams.get('all') === '1';

    const where: any = {};
    const fromDate = parseDayStart(from);
    const toDate = parseDayEnd(to);
    if (fromDate || toDate) {
      where.startedAt = {};
      if (fromDate) where.startedAt.gte = fromDate;
      if (toDate) where.startedAt.lte = toDate;
    }

    const [total, rows] = await Promise.all([
      prisma.nplCbsUploadBatch.count({ where }),
      prisma.nplCbsUploadBatch.findMany({
        where,
        orderBy: { startedAt: 'desc' },
        skip: exportAll ? undefined : (page - 1) * limit,
        take: exportAll ? EXPORT_ROW_CAP : limit,
      }),
    ]);

    return NextResponse.json({
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      truncated: exportAll && total > EXPORT_ROW_CAP,
      rows: rows.map((r) => ({
        id: r.id,
        source: r.source,
        status: r.status,
        accountsSentCount: r.accountsSentCount,
        totalReceived: r.totalReceived,
        insertedCount: r.insertedCount,
        alreadyExistsCount: r.alreadyExistsCount,
        httpStatus: r.httpStatus,
        errorMessage: r.errorMessage,
        triggeredByUserId: r.triggeredByUserId,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt?.toISOString() ?? null,
      })),
    });
  }

  return { POST, GET };
}

export type CbsNplUploadRoute = ReturnType<typeof cbsNplUploadRoute>;
