import { Injectable } from '@nestjs/common';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { approvalsApplyScript } from '#modules/change-requests/infrastructure/scripts/approvals-apply.script.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Maker–checker for payments resolved by hand: an approved PendingPaymentResolve
 * posts the gateway payment with its FT reference through the repayment
 * waterfall; an approved DirectPaymentResolve settles the order payment.
 */
@Injectable()
export class PaymentResolutionChangeHandler implements ChangeHandler {
  readonly entityTypes = ['PendingPaymentResolve', 'DirectPaymentResolve'] as const;
  private readonly applyChange: ReturnType<typeof approvalsApplyScript>['applyChange'];

  constructor(scripts: ScriptDepsFactory) {
    this.applyChange = approvalsApplyScript(scripts.create('PaymentResolution')).applyChange;
  }

  apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    return this.applyChange(change, context);
  }
}
