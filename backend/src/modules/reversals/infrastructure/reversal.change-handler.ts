import { Injectable } from '@nestjs/common';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { approvalsApplyScript } from '#modules/change-requests/infrastructure/scripts/approvals-apply.script.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Maker–checker for reversals: failed disbursements reversed or cancelled,
 * posted loans reversed or cancelled (ledger mirror entries, provider funds,
 * markers in the audit trail so a reversal is never applied twice).
 */
@Injectable()
export class ReversalChangeHandler implements ChangeHandler {
  readonly entityTypes = [
    'DisbursementReversal',
    'DisbursementCancel',
    'LoanReversal',
    'LoanCancel',
  ] as const;
  private readonly applyChange: ReturnType<typeof approvalsApplyScript>['applyChange'];

  constructor(scripts: ScriptDepsFactory) {
    this.applyChange = approvalsApplyScript(scripts.create('Reversals')).applyChange;
  }

  apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    return this.applyChange(change, context);
  }
}
