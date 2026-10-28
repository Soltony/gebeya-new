/* Moved from Loan/src/app/api/phone-accounts/data-status/route.ts (Credit_scoring branch) — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { MiniAppAuthError } from '#modules/gebeya-core/infrastructure/script-session.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { borrowerDataSyncScript, within } from './borrower-data-sync.script.js';

// While data is being fetched, one call waits this long for it to land before answering.
const WAIT_MS = 20_000;

/**
 * GET /api/phone-accounts/data-status?accountNumber=
 *
 * For the signed-in borrower's account: { busy, customerInfoFetchedAt, figuresComputedAt }.
 * busy = customer info or statement figures are still being fetched (see borrower-data-sync.script.ts).
 * While busy, the call waits up to 20 s for them to land, so the dashboard asks about three times a
 * minute rather than polling; when a stamp changes, scoring has new data and the limit is redone.
 */
export function dataStatusRoute(deps: ScriptDeps) {
  const { console, requireMiniAppAuthContext } = deps;
  const { borrowerDataInProgress, storedDataStamps } = borrowerDataSyncScript(deps);

  async function GET(req: NextRequest) {
    try {
      const ctx = await requireMiniAppAuthContext();
      const accountNumber = new URL(req.url).searchParams.get('accountNumber')?.trim();
      if (!accountNumber) {
        return NextResponse.json({ error: 'accountNumber required' }, { status: 400 });
      }
      const borrowerId = String(ctx.borrowerId);

      const work = borrowerDataInProgress(borrowerId, accountNumber);
      if (work) await within(work.catch(() => undefined), WAIT_MS);

      return NextResponse.json(
        {
          busy: borrowerDataInProgress(borrowerId, accountNumber) !== null,
          ...(await storedDataStamps(borrowerId, accountNumber)),
        },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    } catch (err: any) {
      if (err instanceof MiniAppAuthError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error('[phone-accounts][data-status] error', err);
      return NextResponse.json({ error: String(err?.message ?? err) }, { status: 500 });
    }
  }

  return { GET };
}

export type DataStatusRoute = ReturnType<typeof dataStatusRoute>;
