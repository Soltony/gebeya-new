/* Moved from gebeya/src/app/api/loan-accounts/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { MiniAppAuthError } from '#modules/gebeya-core/infrastructure/script-session.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { bankAccountsScript } from './bank-accounts.script.js';

/** POST /api/loan-accounts — the borrower's bank accounts from the core banking service. */
export function loanAccountsRoute(deps: ScriptDeps) {
  const { console, env, requireMiniAppAuthContext } = deps;
  const { fetchBankAccounts } = bankAccountsScript(deps);
  async function POST(req: NextRequest) {
    try {
      const ctx = await requireMiniAppAuthContext();
      const body = await req.json();
      const { phoneNumber } = body;
      if (!phoneNumber) {
        return NextResponse.json({ error: 'phoneNumber is required' }, { status: 400 });
      }

      if (String(phoneNumber) !== String(ctx.borrowerId)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      console.info(
        `[loan-accounts] proxy request phone=${phoneNumber} -> ${env.EXTERNAL_API_URL ?? ''}`,
      );
      const { status, data } = await fetchBankAccounts(phoneNumber);
      const detailsCount = Array.isArray(data?.details) ? data.details.length : 0;
      console.info(`[loan-accounts] upstream status=${status} details=${detailsCount}`);
      return NextResponse.json(data ?? { status: 'Error', status_code: status }, { status });
    } catch (err: any) {
      if (err instanceof MiniAppAuthError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error('[loan-accounts] error', err);
      return NextResponse.json({ error: String(err?.message ?? err) }, { status: 500 });
    }
  }

  return { POST };
}

export type LoanAccountsRoute = ReturnType<typeof loanAccountsRoute>;
