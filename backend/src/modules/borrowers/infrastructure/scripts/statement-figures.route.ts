/* Moved from Loan/src/app/api/settings/statement-figures/route.ts (Credit_scoring branch) — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { openingBalanceWanted } from './customer-data-api.script.js';
import { statementFiguresLookupScript } from './statement-figures-lookup.script.js';

/**
 * GET /api/settings/statement-figures?q=<account number or phone number>
 *
 * The statement figures saved for an account (or every account of a phone), as scoring sees them.
 * Reads only what is saved; never fetches. Shows customer financial figures, so only people who may
 * create or change scoring settings can use it, and every lookup is written to the audit log.
 */
export function statementFiguresRoute(deps: ScriptDeps) {
  const { console, env, createAuditLog, getUserFromSession } = deps;
  const { lookupStatementFigures } = statementFiguresLookupScript(deps);

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    const scoring = user.permissions?.['scoring-engine'];
    if (!scoring?.create && !scoring?.update) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    let q = (req.nextUrl.searchParams.get('q') ?? '').replace(/\s+/g, '');
    if (/^0?9\d{8}$/.test(q)) q = `251${q.slice(-9)}`; // 0911223344 -> 251911223344
    if (!/^\d{6,19}$/.test(q)) {
      return NextResponse.json({ error: 'Enter an account number or a phone number, digits only.' }, { status: 400 });
    }

    try {
      await createAuditLog({
        actorId: user.id,
        action: 'STATEMENT_FIGURES_VIEWED',
        entity: 'StatementFigures',
        details: { query: q },
      });
      const results = await lookupStatementFigures(q);
      return NextResponse.json({ query: q, results, withoutBalances: !openingBalanceWanted(env) });
    } catch (err) {
      console.error('[statement-figures][lookup] error', err);
      return NextResponse.json({ error: 'Could not look up the figures.' }, { status: 500 });
    }
  }

  return { GET };
}

export type StatementFiguresRoute = ReturnType<typeof statementFiguresRoute>;
