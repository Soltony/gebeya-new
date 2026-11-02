import { Injectable } from '@nestjs/common';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { AFFILIATE_ENTITY_TYPES, approvalsScript } from './scripts/approvals.script.js';

/**
 * Maker–checker for the affiliate program: programs and affiliates (new
 * versions on approval), payout batches (sent once approved), points settings
 * and adjustments, the Affiliate Program account's settings and movements.
 */
@Injectable()
export class AffiliateChangeHandler implements ChangeHandler {
  readonly entityTypes = AFFILIATE_ENTITY_TYPES;
  private readonly approvals: ReturnType<typeof approvalsScript>;

  constructor(scripts: ScriptDepsFactory) {
    this.approvals = approvalsScript(scripts.create('Affiliates'));
  }

  apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    return this.approvals.applyAffiliateApproval(change, context);
  }

  /** A rejected payout batch frees its commissions for the next batch. */
  onReject(change: PendingChangeRecord): Promise<void> {
    return this.approvals.handleAffiliateRejection(change);
  }
}
