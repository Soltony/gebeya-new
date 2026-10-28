/* Moved from Loan/src/lib/data-fetch-settings.ts (Credit_scoring branch): the stored settings, unchanged apart from `prisma` coming from ScriptDeps (the rules are in borrowers/domain/data-fetch-settings.ts). */
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  DEFAULT_DATA_FETCH_SETTINGS,
  type DataFetchSettings,
} from '#modules/borrowers/domain/data-fetch-settings.js';

/**
 * Read on every statement refresh and every scoring run, so the values are cached for a few
 * seconds. If the table is missing (migration not applied yet) the defaults are used.
 */
const CACHE_MS = 10_000;
// Shared by every user of the settings in this process (kept on globalThis as in Loan).
const cache: { value: DataFetchSettings | null; readAt: number } =
  ((globalThis as any).__dataFetchSettings ??= { value: null, readAt: 0 });

export function clearDataFetchSettingsCache() {
  cache.value = null;
  cache.readAt = 0;
}

export function dataFetchSettingsScript(deps: ScriptDeps) {
  const { prisma, console } = deps;

  /** The current settings, or the defaults when they have never been saved. */
  async function loadDataFetchSettings(): Promise<DataFetchSettings> {
    if (cache.value && Date.now() - cache.readAt < CACHE_MS) return cache.value;
    let settings = DEFAULT_DATA_FETCH_SETTINGS;
    try {
      const row = await prisma.dataFetchSetting.findUnique({ where: { id: 'global' } });
      if (row) {
        settings = {
          statementMonths: row.statementMonths,
          statementRefreshDays: row.statementRefreshDays,
          statementMaxAgeDays: row.statementMaxAgeDays,
          customerInfoRefreshDays: row.customerInfoRefreshDays,
          updatedAt: row.updatedAt,
        };
      }
    } catch (e) {
      // Fall back to the defaults so fetching keeps working if the table is not there yet.
      console.error('[data-fetch-settings] could not read the settings', e);
    }
    cache.value = settings;
    cache.readAt = Date.now();
    return settings;
  }

  async function saveDataFetchSettings(
    settings: Omit<DataFetchSettings, 'updatedAt'>,
    updatedById: string
  ): Promise<DataFetchSettings> {
    const row = await prisma.dataFetchSetting.upsert({
      where: { id: 'global' },
      create: { id: 'global', ...settings, updatedById },
      update: { ...settings, updatedById },
    });
    clearDataFetchSettingsCache();
    return {
      statementMonths: row.statementMonths,
      statementRefreshDays: row.statementRefreshDays,
      statementMaxAgeDays: row.statementMaxAgeDays,
      customerInfoRefreshDays: row.customerInfoRefreshDays,
      updatedAt: row.updatedAt,
    };
  }

  return { loadDataFetchSettings, saveDataFetchSettings };
}
