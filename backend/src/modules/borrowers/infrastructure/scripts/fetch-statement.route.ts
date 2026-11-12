/* Moved from Loan/src/app/api/phone-accounts/fetch-statement/route.ts (Credit_scoring branch) — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { MiniAppAuthError } from '#modules/gebeya-core/infrastructure/script-session.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { statementFiguresScript } from './statement-figures.script.js';

/**
 * POST /api/phone-accounts/fetch-statement { phoneNumber, accountNumber }
 *
 * Makes sure the account's statement figures are within the refresh interval and returns them. This
 * normally runs in the background after /api/phone-accounts/fetch-customer; this route waits for
 * it instead, which can take minutes on the first statement fetch of the day. Only the figures
 * are stored (in the borrower's customer-info copy), never the transactions.
 */
export function fetchStatementRoute(deps: ScriptDeps) {
  const { prisma, console, requireMiniAppAuthContext, isMiniAppBypassEnabled } = deps;
  const { refreshStatementFigures } = statementFiguresScript(deps);

  async function POST(req: NextRequest) {
    try {
      const ctx = await requireMiniAppAuthContext();
      const { phoneNumber, accountNumber } = await req.json();
      if (!phoneNumber || !accountNumber) return NextResponse.json({ error: 'phoneNumber and accountNumber required' }, { status: 400 });

      if (String(phoneNumber) !== String(ctx.borrowerId)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      // Only an account linked to the borrower's phone: the figures are another
      // customer's statement otherwise.
      if (
        !isMiniAppBypassEnabled() &&
        !(await prisma.phoneAccount.findUnique({
          where: {
            phoneNumber_accountNumber: {
              phoneNumber: String(phoneNumber),
              accountNumber: String(accountNumber).trim(),
            },
          },
          select: { phoneNumber: true },
        }))
      ) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const result = await refreshStatementFigures(String(phoneNumber), String(accountNumber).trim());
      if (result.ok) {
        return NextResponse.json({ ok: true, [result.outcome]: true, figures: result.figures });
      }
      switch (result.reason) {
        case 'disabled':
          return NextResponse.json({ error: 'Statement fetching is switched off (STATEMENT_FIGURES_ENABLED).' }, { status: 503 });
        case 'no-customer-info':
          return NextResponse.json({ error: 'Fetch the customer info for this account first (/api/phone-accounts/fetch-customer).' }, { status: 409 });
        case 'account-changed':
          return NextResponse.json({ error: 'The active account changed while the statement was being fetched.' }, { status: 409 });
        case 'recent-failure':
          return NextResponse.json({ error: 'The last statement fetch for this account failed. Try again in 30 minutes.' }, { status: 503 });
        case 'busy':
          return NextResponse.json({ error: 'Too many statements are being fetched right now. Try again shortly.' }, { status: 503 });
        default:
          return NextResponse.json({ error: 'Upstream error', status: result.status, body: result.body }, { status: 502 });
      }
    } catch (err: any) {
      if (err instanceof MiniAppAuthError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error('[phone-accounts][fetch-statement] error', err);
      return NextResponse.json({ error: String(err?.message ?? err) }, { status: 500 });
    }
  }

  return { POST };
}

export type FetchStatementRoute = ReturnType<typeof fetchStatementRoute>;
