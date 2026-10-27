import { Injectable } from '@nestjs/common';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { approvalsApplyScript } from '#modules/change-requests/infrastructure/scripts/approvals-apply.script.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** Maker–checker for merchants, their items (variants, option groups) and discount rules. */
@Injectable()
export class MerchantChangeHandler implements ChangeHandler {
  readonly entityTypes = ['Merchant', 'MerchantItem', 'MerchantDiscountRule'] as const;
  private readonly applyChange: ReturnType<typeof approvalsApplyScript>['applyChange'];

  constructor(scripts: ScriptDepsFactory) {
    this.applyChange = approvalsApplyScript(scripts.create('MerchantChanges')).applyChange;
  }

  apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    return this.applyChange(change, context);
  }
}
