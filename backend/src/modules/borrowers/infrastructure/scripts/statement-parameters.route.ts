/* Moved from Loan/src/app/api/settings/statement-parameters/route.ts and .../statement-parameters/preview/route.ts (Credit_scoring branch) — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { statementParametersScript } from './statement-parameters.script.js';

/**
 * GET /api/settings/statement-parameters — the approved statement parameters, plus change requests
 * still awaiting approval. Creating, changing and removing go through the change requests
 * (entityType "StatementParameter").
 *
 * POST /api/settings/statement-parameters/preview { definition, accountNumber } — "Try it": computes
 * a (not yet saved) statement parameter for one account and returns the value with the transactions
 * it matched. Shows customer transactions, so only people who may create or change scoring settings
 * can use it, and every use is written to the audit log.
 */
export function statementParametersRoute(deps: ScriptDeps) {
  const { prisma, console, createAuditLog, getUserFromSession } = deps;
  const { previewStatementParameter } = statementParametersScript(deps);

  async function GET() {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    if (!user.permissions?.['scoring-engine']?.read) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [parameters, pendingChanges] = await Promise.all([
      prisma.statementParameter.findMany({ orderBy: { name: 'asc' } }),
      prisma.pendingChange.findMany({
        where: { entityType: 'StatementParameter', status: 'PENDING' },
        select: { id: true, entityId: true, changeType: true, payload: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const pending = pendingChanges.map((c) => {
      let proposed: any = null;
      try {
        const parsed = JSON.parse(c.payload);
        proposed = parsed.created ?? parsed.updated ?? parsed.original ?? null;
      } catch {
        // keep null
      }
      return { id: c.id, entityId: c.entityId, changeType: c.changeType, createdAt: c.createdAt, proposed };
    });

    return NextResponse.json({ parameters, pending });
  }

  async function PREVIEW(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    const scoring = user.permissions?.['scoring-engine'];
    if (!scoring?.create && !scoring?.update) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
      const { definition, accountNumber } = await req.json();
      const account = String(accountNumber ?? '').trim();

      await createAuditLog({
        actorId: user.id,
        action: 'STATEMENT_PARAMETER_PREVIEW',
        entity: 'StatementParameter',
        details: { accountNumber: account, name: definition?.name ?? null },
      });

      const result = await previewStatementParameter(definition, account);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json(result);
    } catch (err) {
      console.error('[statement-parameters][preview] error', err);
      return NextResponse.json({ error: 'Could not compute the preview.' }, { status: 500 });
    }
  }

  return { GET, PREVIEW };
}

export type StatementParametersRoute = ReturnType<typeof statementParametersRoute>;
