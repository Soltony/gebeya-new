import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import {
  DISBURSEMENT_SWITCH,
  type DisbursementSwitch,
} from '#modules/gebeya-core/application/disbursement-switch.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { badRequest, forbidden } from '#modules/gebeya-core/application/gebeya-error.js';
import { LENDING_CONFIG_STORE, type LendingConfigStore } from './lending-config.ports.js';

/**
 * Lending configuration reads and the few direct writes the original
 * application allowed (everything else goes through maker–checker).
 */
@Injectable()
export class LendingConfigUseCases {
  constructor(
    @Inject(LENDING_CONFIG_STORE) private readonly store: LendingConfigStore,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    @Inject(DISBURSEMENT_SWITCH) private readonly disbursements: DisbursementSwitch,
    private readonly audit: BusinessAudit,
  ) {}

  /** Super Admin sees every provider; others only their own (none when not tied to one). */
  providers(actor: GebeyaActor) {
    return this.store.providersWithProducts(
      actor.isSuperAdmin ? 'ALL' : (actor.loanProviderId ?? null),
    );
  }

  /** Staff tied to a provider see that provider; everyone else sees all of them. */
  settings(actor: GebeyaActor) {
    return this.store.settingsData(actor.loanProviderId ?? undefined);
  }

  /** Every role except Super Admin gets the non-sensitive tax fields only. */
  async taxes(actor: GebeyaActor) {
    const configs = await this.store.taxes();
    if (actor.hasRole('Approver') || !actor.isSuperAdmin) {
      return configs.map(({ id, name, rate, appliedTo, isInclusive, status }) => ({
        id,
        name,
        rate,
        appliedTo,
        isInclusive,
        status,
      }));
    }
    return configs;
  }

  /** Staff tied to a loan provider act on their own provider only. */
  private assertOwnProvider(actor: GebeyaActor, providerId: string | null | undefined) {
    if (actor.isSuperAdmin || !actor.loanProviderId) return;
    if (providerId !== actor.loanProviderId) {
      throw forbidden('You can only manage your own provider.');
    }
  }

  private async assertOwnProduct(actor: GebeyaActor, productId: string) {
    if (actor.isSuperAdmin || !actor.loanProviderId) return;
    this.assertOwnProvider(actor, await this.store.productProviderId(productId));
  }

  /**
   * The settings screen's direct write: switching a product on or off. Only the
   * status (everything else goes through maker–checker; the original wrote any
   * field it was sent, the provider included).
   */
  async updateProduct(actor: GebeyaActor, id: string, status: 'Active' | 'Disabled') {
    await this.assertOwnProduct(actor, id);
    return this.store.updateProduct(id, { status });
  }

  async deleteEligibilityFilter(actor: GebeyaActor, productId: string) {
    await this.assertOwnProduct(actor, productId);
    const outcome = await this.store.deleteEligibilityFilter(productId);
    return outcome === 'NONE'
      ? { message: 'No filter to delete.' }
      : { message: 'Eligibility filter and list deleted successfully.' };
  }

  async loanCycle(actor: GebeyaActor, productId: string) {
    await this.assertOwnProduct(actor, productId);
    return this.store.loanCycle(productId);
  }

  activeTerms(actor: GebeyaActor, providerId: string) {
    this.assertOwnProvider(actor, providerId);
    return this.store.activeTerms(providerId);
  }

  deliveryAgreement(actor: GebeyaActor, providerId: string) {
    this.assertOwnProvider(actor, providerId);
    return this.store.deliveryAgreement(providerId);
  }

  /** A new agreement version is published only after approval. */
  async submitDeliveryAgreement(actor: GebeyaActor, input: { providerId?: string; content?: string }) {
    if (!input.providerId || !input.content) {
      throw badRequest('Provider ID and content are required');
    }
    this.assertOwnProvider(actor, input.providerId);
    const nextVersion = await this.store.nextDeliveryAgreementVersion(input.providerId);
    const pending = await this.changes.submit({
      entityType: 'DeliveryAgreementTemplate',
      changeType: 'CREATE',
      payload: {
        created: { providerId: input.providerId, content: input.content, version: nextVersion },
      },
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'CHANGE_REQUEST_CREATED',
      entity: 'DeliveryAgreementTemplate',
      details: { changeRequestId: pending.id, changeType: 'CREATE', version: nextVersion },
    });
    return { message: 'Submitted for approval', version: nextVersion, changeId: pending.id };
  }

  activeDeliveryAgreement(providerId: string) {
    return this.store.activeDeliveryAgreement(providerId);
  }

  async disbursementControl() {
    const control = await this.disbursements.get();
    return { enabled: control.enabled, updatedAt: control.updatedAt };
  }

  /** Only a Super Admin switches disbursements on or off. */
  async setDisbursementControl(
    actor: GebeyaActor,
    enabled: boolean,
    client: { ipAddress: string; userAgent: string },
  ) {
    if (!actor.isSuperAdmin) {
      throw forbidden('Only Super Admins can change disbursement controls.');
    }
    try {
      const control = await this.disbursements.set(enabled, actor.id);
      await this.audit.log({
        actorId: actor.id,
        action: enabled ? 'DISBURSEMENTS_ENABLED' : 'DISBURSEMENTS_DISABLED',
        entity: 'DISBURSEMENT_CONTROL',
        entityId: 'global',
        details: { enabled },
        ...client,
      });
      return { enabled: control.enabled, updatedAt: control.updatedAt };
    } catch (error) {
      await this.audit.log({
        actorId: actor.id,
        action: 'DISBURSEMENT_CONTROL_UPDATE_FAILED',
        entity: 'DISBURSEMENT_CONTROL',
        entityId: 'global',
        details: { error: error instanceof Error ? error.message : String(error) },
        ...client,
      });
      throw error;
    }
  }
}
