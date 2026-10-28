/* Moved from Loan/src/lib/statement-parameters.ts (Credit_scoring branch): storage, approval checks and preview, unchanged apart from `prisma` and the statement client coming from ScriptDeps (the definition rules are in borrowers/domain/statement-parameters.ts). */
import { createHash } from 'node:crypto';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { toDefinition, validateDefinition } from '#modules/borrowers/domain/statement-parameters.js';
import {
  computeMetrics,
  fieldFromName,
  linesMatchingDefinition,
  normalizeStatementLines,
  parseAmount,
  type StatementParameterDefinition,
} from '#modules/borrowers/domain/statement-utils.js';
import { customerDataApiScript } from './customer-data-api.script.js';
import { dataFetchSettingsScript } from './data-fetch-settings.script.js';

/** Changes whenever any definition changes, so stored figures know to be recomputed. */
export function definitionsVersion(definitions: StatementParameterDefinition[]): string {
  const canonical = definitions.map(toDefinition).sort((a, b) => a.field.localeCompare(b.field));
  return createHash('sha1').update(JSON.stringify(canonical)).digest('hex').slice(0, 12);
}

type ChangeType = 'CREATE' | 'UPDATE' | 'DELETE';

export type StatementParameterPreview =
  | {
      ok: true;
      field: string;
      value: number | null;
      months: string[];
      matchedCount: number;
      sample: { date: string | null; direction: 'IN' | 'OUT'; amount: number; description: string | null; narrative: string | null }[];
    }
  | { ok: false; status: number; error: string };

export function statementParametersScript(deps: ScriptDeps) {
  const { prisma } = deps;
  const { fetchAccountStatement } = customerDataApiScript(deps);
  const { loadDataFetchSettings } = dataFetchSettingsScript(deps);

  /** All approved definitions, ordered by field. */
  async function loadStatementParameters(): Promise<StatementParameterDefinition[]> {
    const rows = await prisma.statementParameter.findMany({ orderBy: { field: 'asc' } });
    return rows.map(toDefinition);
  }

  /** camelCase names of every data-provisioning column, which rules also use as fields. */
  async function provisionedFieldNames(): Promise<Set<string>> {
    const configs = await prisma.dataProvisioningConfig.findMany({ select: { columns: true } });
    const names = new Set<string>();
    for (const c of configs) {
      try {
        for (const col of JSON.parse(c.columns) ?? []) if (col?.name) names.add(fieldFromName(col.name).toLowerCase());
      } catch {
        // ignore unreadable column lists
      }
    }
    return names;
  }

  /**
   * Checks a StatementParameter change request against the database. Used when the request is made
   * and again when it is approved, since other changes may have happened in between.
   * Returns the definition to store (CREATE/UPDATE), or an error message.
   */
  async function checkStatementParameterChange(
    changeType: ChangeType,
    entityId: string | null | undefined,
    payload: any
  ): Promise<{ ok: true; definition: StatementParameterDefinition | null } | { ok: false; error: string }> {
    if (changeType === 'CREATE') {
      const checked = validateDefinition(payload?.created);
      if (!checked.ok) return checked;
      const { field } = checked.definition;
      const existing = await prisma.statementParameter.findFirst({ where: { field } });
      if (existing) return { ok: false, error: `A statement parameter named "${existing.name}" already uses the field "${field}".` };
      if ((await provisionedFieldNames()).has(field.toLowerCase())) {
        return { ok: false, error: `"${field}" is already a column in uploaded data. Choose another name.` };
      }
      return checked;
    }

    const current = entityId ? await prisma.statementParameter.findUnique({ where: { id: entityId } }) : null;
    if (!current) return { ok: false, error: 'That statement parameter no longer exists.' };

    if (changeType === 'UPDATE') {
      // The field is what rules refer to, so it never changes; renaming only changes the label.
      const checked = validateDefinition({ ...payload?.updated, field: current.field });
      return checked;
    }

    const usedBy = await prisma.rule.findMany({
      where: { field: current.field },
      select: { parameter: { select: { provider: { select: { name: true } } } } },
    });
    if (usedBy.length > 0) {
      const providers = Array.from(new Set(usedBy.map((r) => r.parameter.provider.name))).join(', ');
      return { ok: false, error: `Scoring rules still use "${current.name}" (${providers}). Remove those rules first.` };
    }
    return { ok: true, definition: null };
  }

  /** Applies an approved StatementParameter change (called from the change-request approval). */
  async function applyStatementParameterChange(change: {
    changeType: string;
    entityId: string | null;
    payload: string;
  }) {
    const changeType = change.changeType as ChangeType;
    const checked = await checkStatementParameterChange(changeType, change.entityId, JSON.parse(change.payload));
    if (!checked.ok) throw new Error(checked.error);

    if (changeType === 'CREATE') {
      await prisma.statementParameter.create({ data: checked.definition! });
    } else if (changeType === 'UPDATE') {
      const { name, direction, matchWords, excludeWords, measure, minAmount } = checked.definition!;
      await prisma.statementParameter.update({
        where: { id: change.entityId! },
        data: { name, direction, matchWords, excludeWords, measure, minAmount },
      });
    } else {
      await prisma.statementParameter.delete({ where: { id: change.entityId! } });
    }
  }

  /**
   * Computes a definition (saved or not) for one account, from the same months and statement the
   * figures use, and shows the lines it matched. Lets the author check it before sending it for approval.
   */
  async function previewStatementParameter(input: any, accountNumber: string): Promise<StatementParameterPreview> {
    const checked = validateDefinition(input);
    if (!checked.ok) return { ok: false, status: 400, error: checked.error };
    if (!/^\d{6,19}$/.test(accountNumber)) return { ok: false, status: 400, error: 'Enter an account number (digits only).' };

    // Same window as the stored figures: whole months, ending with last month.
    const { statementMonths } = await loadDataFetchSettings();
    const today = new Date();
    const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const periodStart = ymd(new Date(today.getFullYear(), today.getMonth() - statementMonths, 1));
    const periodEnd = ymd(new Date(today.getFullYear(), today.getMonth(), 0));
    const asOf = ymd(today);

    const upstream = await fetchAccountStatement(accountNumber, periodStart, periodEnd);
    const info = upstream.ok ? (upstream.body?.details ?? upstream.body) : null;
    if (!upstream.ok || !info || typeof info !== 'object') {
      const status = upstream.ok ? 502 : upstream.status;
      return { ok: false, status: status === 404 ? 404 : 502, error: status === 404 ? 'Account not found.' : 'Could not get the statement. Try again later.' };
    }

    const lines = normalizeStatementLines(info.statementDetails);
    const definition = checked.definition;
    const metrics = computeMetrics(lines, asOf, parseAmount(info.OpeningBalance), [definition], statementMonths);
    const matched = linesMatchingDefinition(lines, asOf, definition, statementMonths);
    return {
      ok: true,
      field: definition.field,
      value: metrics.custom[definition.field] ?? null,
      months: metrics.derived.monthsConsidered,
      matchedCount: matched.length,
      sample: matched.slice(0, 25).map((l) => ({
        date: l.bookDate ?? null,
        direction: (l.credit ?? 0) > 0 ? 'IN' : 'OUT',
        amount: (l.credit ?? 0) > 0 ? l.credit! : (l.debit ?? 0),
        description: l.description ?? null,
        narrative: l.narrative ?? null,
      })),
    };
  }

  return {
    loadStatementParameters,
    checkStatementParameterChange,
    applyStatementParameterChange,
    previewStatementParameter,
  };
}

export type StatementParametersScript = ReturnType<typeof statementParametersScript>;
