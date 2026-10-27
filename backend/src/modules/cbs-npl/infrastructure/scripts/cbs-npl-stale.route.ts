/* Moved from gebeya/src/app/api/cbs/npl/stale/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { cbsNplScript } from '#modules/cbs-npl/infrastructure/scripts/cbs-npl.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const REQUIRED_PERMS = ['npl-collection', 'npl'] as const;

/** GET /api/cbs/npl/stale — accounts on the CBS list that are no longer NPL here. */
export function cbsNplStaleRoute(deps: ScriptDeps) {
  const { getUserFromSession } = deps;
  const { computeStaleCbsAccounts } = cbsNplScript(deps);
  // Permission key used to gate access. Falls back to admin-level checks.

  function userHasAnyPerm(user: any, action: 'read' | 'update' | 'create'): boolean {
    if (!user?.permissions) return false;
    return REQUIRED_PERMS.some((key) => Boolean(user.permissions[key]?.[action]));
  }

  /**
   * Return accounts previously uploaded to the CBS that are no longer part of the
   * active NPL set and have not yet been deleted — i.e. candidates for cleanup.
   */
  async function GET(req: NextRequest) {
    const user = await getUserFromSession({ allowRefresh: false });
    if (!user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    if (!userHasAnyPerm(user, 'read')) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const url = new URL(req.url);
    const wantAll = ['1', 'true'].includes((url.searchParams.get('all') ?? '').toLowerCase());
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 50)));

    const all = await computeStaleCbsAccounts();
    const total = all.length;

    // `all=1` returns every candidate (used by the "Delete All" flow); otherwise
    // the list is paginated for display.
    const rows = wantAll ? all : all.slice((page - 1) * limit, (page - 1) * limit + limit);

    return NextResponse.json({
      page: wantAll ? 1 : page,
      limit: wantAll ? total : limit,
      total,
      totalPages: wantAll ? 1 : Math.max(1, Math.ceil(total / limit)),
      rows,
    });
  }

  return { GET };
}

export type CbsNplStaleRoute = ReturnType<typeof cbsNplStaleRoute>;
