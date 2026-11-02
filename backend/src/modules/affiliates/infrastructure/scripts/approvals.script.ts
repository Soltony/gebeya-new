/* Moved from gebeya/src/lib/affiliate/approvals.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { accountScript } from '#modules/affiliates/infrastructure/scripts/account.script.js';
import { payoutsScript } from '#modules/affiliates/infrastructure/scripts/payouts.script.js';
import { pointsScript } from '#modules/affiliates/infrastructure/scripts/points.script.js';
import { programsScript } from '#modules/affiliates/infrastructure/scripts/programs.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Hooks the affiliate entity types into the shared maker-checker flow
 * (change-requests module, through affiliates.change-handler.ts).
 */

export const AFFILIATE_ENTITY_TYPES = [
  'AffiliateProgram',
  'Affiliate',
  'AffiliatePayoutBatch',
  'AffiliatePointsSettings',
  'AffiliatePointAdjustment',
  'AffiliateAccount',
  'AffiliateAccountMovement',
] as const;

export function isAffiliateEntityType(entityType: string): boolean {
  return (AFFILIATE_ENTITY_TYPES as readonly string[]).includes(entityType);
}

type Change = {
  id: string;
  entityType: string;
  entityId: string | null;
  changeType: string;
  payload: string;
  createdById: string;
};

export function approvalsScript(deps: ScriptDeps) {
  const { logger } = deps;
  const { applyAffiliateChange, applyProgramChange } = programsScript(deps);
  const { approvePayoutBatch, rejectPayoutBatch, sendApprovedPayouts } = payoutsScript(deps);
  const { applyPointAdjustment, applyPointsSettingsChange } = pointsScript(deps);
  const { applyAccountChange, applyAccountMovement } = accountScript(deps);

  async function applyAffiliateApproval(change: Change, context?: { actorId?: string }) {
    switch (change.entityType) {
      case 'AffiliateProgram':
        await applyProgramChange(change, context?.actorId);
        return;
      case 'Affiliate':
        await applyAffiliateChange(change, context?.actorId);
        return;
      case 'AffiliatePayoutBatch': {
        if (!change.entityId) throw new Error('Missing payout batch id');
        const batchId = change.entityId;
        await approvePayoutBatch(batchId, context?.actorId);
        // Send in the background; the approval itself is complete. Anything not
        // sent here (e.g. disbursements switched off) is picked up by the worker.
        void sendApprovedPayouts(batchId).catch((error) =>
          logger.error(`[affiliate] sending approved batch ${batchId} failed: ${String(error)}`)
        );
        return;
      }
      case 'AffiliatePointsSettings':
        await applyPointsSettingsChange(change, context?.actorId);
        return;
      case 'AffiliatePointAdjustment':
        await applyPointAdjustment(change, context?.actorId);
        return;
      case 'AffiliateAccount':
        await applyAccountChange(change, context?.actorId);
        return;
      case 'AffiliateAccountMovement':
        await applyAccountMovement(change, context?.actorId);
        return;
      default:
        throw new Error(`Unknown affiliate entity type: ${change.entityType}`);
    }
  }

  /** Undo side effects of a request that a checker rejected. */
  async function handleAffiliateRejection(change: Change) {
    if (change.entityType === 'AffiliatePayoutBatch' && change.entityId) {
      await rejectPayoutBatch(change.entityId);
    }
  }

  return { applyAffiliateApproval, handleAffiliateRejection };
}
