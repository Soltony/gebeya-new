/* Moved from Loan/src/app/api/settings/data-fetch/route.ts (Credit_scoring branch) — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { NextRequest } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { DATA_FETCH_LIMITS, validateDataFetchSettings } from '#modules/borrowers/domain/data-fetch-settings.js';
import { dataFetchSettingsScript } from './data-fetch-settings.script.js';

/**
 * GET/PUT /api/settings/data-fetch
 *
 * How customer data is fetched: months of statement, how often statements and customer info are
 * fetched again, and how old figures may be before scoring stops using them. Saved directly (like
 * the disbursement control) with the scoring-engine permission, and written to the audit log.
 */
export function dataFetchRoute(deps: ScriptDeps) {
  const { console, createAuditLog, getUserFromSession } = deps;
  const { loadDataFetchSettings, saveDataFetchSettings } = dataFetchSettingsScript(deps);

  async function GET() {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    if (!user.permissions?.['scoring-engine']?.read) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    return NextResponse.json({ settings: await loadDataFetchSettings(), limits: DATA_FETCH_LIMITS });
  }

  async function PUT(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    if (!user.permissions?.['scoring-engine']?.update) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    // One setting for every provider: staff tied to a provider may not change it.
    if (user.loanProviderId && user.role !== 'Super Admin') {
      return NextResponse.json(
        { error: 'These settings apply to every provider: only bank staff can change them.' },
        { status: 403 },
      );
    }

    try {
      const checked = validateDataFetchSettings(await req.json());
      if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

      const before = await loadDataFetchSettings();
      const settings = await saveDataFetchSettings(checked.settings, user.id);

      await createAuditLog({
        actorId: user.id,
        action: 'DATA_FETCH_SETTINGS_UPDATED',
        entity: 'DataFetchSetting',
        entityId: 'global',
        details: { before, after: settings },
        ipAddress: req.headers.get('x-forwarded-for') || 'N/A',
        userAgent: req.headers.get('user-agent') || 'N/A',
      });

      return NextResponse.json({ settings });
    } catch (err) {
      console.error('[settings][data-fetch] error', err);
      return NextResponse.json({ error: 'Could not save the settings.' }, { status: 500 });
    }
  }

  return { GET, PUT };
}

export type DataFetchRoute = ReturnType<typeof dataFetchRoute>;
