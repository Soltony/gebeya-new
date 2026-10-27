/* Moved from gebeya/src/app/api/cbs/notifications/[id]/retry/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { cbsNplScript } from '#modules/cbs-npl/infrastructure/scripts/cbs-npl.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const REQUIRED_PERMS = ['npl-collection', 'npl'] as const;

/** POST /api/cbs/notifications/:id/retry — retry collecting a failed credit notification. */
export function cbsNotificationRetryRoute(deps: ScriptDeps) {
  const { getUserFromSession } = deps;
  const { attemptRepayForNotification } = cbsNplScript(deps);
  function userHasAnyPerm(user: any, action: 'update'): boolean {
    if (!user?.permissions) return false;
    return REQUIRED_PERMS.some((key) => Boolean(user.permissions[key]?.[action]));
  }

  /** Manual retry of /repay for a previously failed/unmatched notification. */
  async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    void req;
    const user = await getUserFromSession({ allowRefresh: false });
    if (!user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }
    if (!userHasAnyPerm(user, 'update')) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Missing notification id' }, { status: 400 });
    }

    try {
      const result = await attemptRepayForNotification(id, user.id);
      return NextResponse.json(result, { status: 200 });
    } catch (error: any) {
      return NextResponse.json(
        { error: error?.message || 'Internal Server Error' },
        { status: 500 },
      );
    }
  }

  return { POST };
}

export type CbsNotificationRetryRoute = ReturnType<typeof cbsNotificationRetryRoute>;
