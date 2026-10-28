import { Injectable } from '@nestjs/common';
import type {
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { badRequest, conflict } from '#modules/gebeya-core/application/gebeya-error.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  statementParametersScript,
  type StatementParametersScript,
} from './scripts/statement-parameters.script.js';

type ChangeType = 'CREATE' | 'UPDATE' | 'DELETE';

/**
 * Maker–checker for statement parameters (Loan's Credit_scoring branch: the
 * pending-changes and approvals routes). A change is checked when it is
 * requested, for clear errors to the maker, and again when it is approved,
 * since other changes may have happened in between (e.g. a rule now uses a
 * parameter being removed).
 */
@Injectable()
export class StatementParameterChangeHandler implements ChangeHandler {
  readonly entityTypes = ['StatementParameter'] as const;
  private readonly parameters: StatementParametersScript;

  constructor(scripts: ScriptDepsFactory) {
    this.parameters = statementParametersScript(scripts.create('StatementParameters'));
  }

  async onSubmit(change: {
    entityId?: string | null;
    changeType: string;
    payload: string;
  }): Promise<void> {
    let payload: unknown;
    try {
      payload = JSON.parse(change.payload);
    } catch {
      throw badRequest('Invalid statement parameter.');
    }
    const checked = await this.parameters.checkStatementParameterChange(
      change.changeType as ChangeType,
      change.entityId,
      payload,
    );
    if (!checked.ok) throw badRequest(checked.error);
  }

  async apply(change: PendingChangeRecord): Promise<void> {
    const checked = await this.parameters.checkStatementParameterChange(
      change.changeType as ChangeType,
      change.entityId,
      JSON.parse(change.payload),
    );
    if (!checked.ok) throw conflict(checked.error);
    await this.parameters.applyStatementParameterChange(change);
  }
}
