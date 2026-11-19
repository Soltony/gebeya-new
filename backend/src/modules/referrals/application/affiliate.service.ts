import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { conflict, notFound, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import { normalizeEthiopianPhone } from '#modules/telegram/domain/phone.js';
import { codeProblem, generateCode, normalizeCode, toTitleCase } from '../domain/codes.js';
import { describeForCustomer, type ReferralRules } from '../domain/referral-rules.js';
import { checkSelfRegistration, type RegistrationCheck } from '../domain/registration.js';
import { ReferralRulesService } from './referral-rules.service.js';
import {
  AlreadyAffiliateError,
  CodeTakenError,
  CUSTOMER_DIRECTORY,
  REFERRAL_STORE,
  type AffiliateListFilter,
  type AffiliateListRow,
  type AffiliateRecord,
  type AffiliateStatus,
  type CustomerDirectory,
  type ReferralStore,
} from './referral.ports.js';

/** Audit entity of affiliate events. */
export const AFFILIATE_ENTITY = 'ReferralAffiliate';

/** A generated code clashing with an existing one is retried this many times. */
const CODE_ATTEMPTS = 5;

/** What the customer's Earn page shows about the referral program. */
export interface CustomerReferralView {
  /** The program accepts codes at checkout. */
  open: boolean;
  affiliate: { code: string; name: string; status: AffiliateStatus; source: string } | null;
  /** For customers who aren't affiliates yet: whether they can register, and why not. */
  registration: RegistrationCheck | null;
  howItWorks: string[];
  /**
   * What howItWorks says, as values, so the Earn page can word it in the
   * customer's language (only what it needs: no budget or sign-up rules).
   */
  terms: CustomerReferralTerms | null;
}

export type CustomerReferralTerms = Pick<
  ReferralRules,
  | 'reward'
  | 'minPointsPerOrder'
  | 'maxPointsPerOrder'
  | 'paymentTypes'
  | 'holdDays'
  | 'monthlyCapPoints'
>;

/** Affiliates: customers who register themselves, and agents staff add. */
@Injectable()
export class AffiliateService {
  constructor(
    @Inject(REFERRAL_STORE) private readonly store: ReferralStore,
    @Inject(CUSTOMER_DIRECTORY) private readonly customers: CustomerDirectory,
    private readonly rules: ReferralRulesService,
    private readonly audit: BusinessAudit,
  ) {}

  /** Whether the program accepts referral codes at checkout (approved rules with codes on). */
  async isOpen(): Promise<boolean> {
    const current = await this.rules.current();
    return current.version > 0 && current.rules.enabled;
  }

  async forCustomer(customerId: string): Promise<CustomerReferralView> {
    const [current, phones] = await Promise.all([
      this.rules.current(),
      this.customers.phonesOf(customerId),
    ]);
    const open = current.version > 0 && current.rules.enabled;
    const affiliate = await this.store.findAffiliateByCustomer(phones);
    const registration = affiliate
      ? null
      : checkSelfRegistration(current.rules, current.version, await this.customers.facts(phones));
    return {
      open,
      affiliate: affiliate && {
        code: affiliate.code,
        name: affiliate.name,
        status: affiliate.status,
        source: affiliate.source,
      },
      registration,
      howItWorks: open ? describeForCustomer(current.rules) : [],
      terms: open
        ? {
            reward: current.rules.reward,
            minPointsPerOrder: current.rules.minPointsPerOrder,
            maxPointsPerOrder: current.rules.maxPointsPerOrder,
            paymentTypes: current.rules.paymentTypes,
            holdDays: current.rules.holdDays,
            monthlyCapPoints: current.rules.monthlyCapPoints,
          }
        : null,
    };
  }

  /**
   * Registers the customer as an affiliate with a generated code. No approval:
   * the sign-up conditions were approved with the earning rules.
   */
  async registerSelf(customerId: string): Promise<AffiliateRecord> {
    const [current, phones] = await Promise.all([
      this.rules.current(),
      this.customers.phonesOf(customerId),
    ]);
    if (await this.store.findAffiliateByCustomer(phones))
      throw conflict('You already have a referral code.');
    const check = checkSelfRegistration(
      current.rules,
      current.version,
      await this.customers.facts(phones),
    );
    if (!check.eligible) throw refused(check.reasons[0]!, { reasons: check.reasons });
    const name =
      (await this.customers.accountName(phones, customerId)) ?? `Customer ${customerId.slice(-4)}`;
    const affiliate = await this.createWithGeneratedCode({
      customerId,
      name,
      source: 'SELF',
      createdById: null,
    });
    await this.audit.log({
      actorId: customerId,
      action: 'REFERRAL_AFFILIATE_REGISTERED',
      entity: AFFILIATE_ENTITY,
      entityId: affiliate.id,
      details: { code: affiliate.code, ruleVersion: current.version },
    });
    return affiliate;
  }

  /**
   * Adds an agent (or any customer) as an affiliate. The phone number must
   * belong to a customer account with a linked bank account: that customer's
   * wallet receives the points.
   */
  async addByStaff(
    actor: GebeyaActor,
    input: { phone: string; name?: string | null; code?: string | null },
  ): Promise<AffiliateRecord> {
    const customerId = normalizeEthiopianPhone(input.phone);
    if (!customerId) throw refused('Enter a valid Ethiopian mobile number, e.g. 0911223344.');
    const phones = await this.customers.phonesOf(customerId);
    if (await this.store.findAffiliateByCustomer(phones))
      throw conflict('This customer is already an affiliate.');
    const facts = await this.customers.facts(phones);
    if (!facts.hasLinkedAccount)
      throw refused(
        'This phone number has no linked bank account. Affiliates need a customer account, which receives their points.',
      );
    const name =
      input.name?.trim() ||
      (await this.customers.accountName(phones, customerId)) ||
      `Customer ${customerId.slice(-4)}`;

    let affiliate: AffiliateRecord;
    if (input.code?.trim()) {
      const code = normalizeCode(input.code);
      const problem = codeProblem(code);
      if (problem) throw refused(problem);
      affiliate = await this.create({
        customerId,
        code,
        name,
        source: 'ADMIN',
        createdById: actor.id,
      });
    } else {
      affiliate = await this.createWithGeneratedCode({
        customerId,
        name,
        source: 'ADMIN',
        createdById: actor.id,
      });
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'REFERRAL_AFFILIATE_ADDED',
      entity: AFFILIATE_ENTITY,
      entityId: affiliate.id,
      details: { customerId, code: affiliate.code, name },
    });
    return affiliate;
  }

  /** Activates or deactivates an affiliate at once (audited). Deactivating needs a reason. */
  async setStatus(
    actor: GebeyaActor,
    id: string,
    input: { status: AffiliateStatus; reason?: string | null },
  ): Promise<AffiliateRecord> {
    const affiliate = await this.store.findAffiliate(id);
    if (!affiliate) throw notFound('Affiliate not found');
    if (affiliate.status === input.status)
      throw refused(
        input.status === 'ACTIVE'
          ? 'This affiliate is already active.'
          : 'This affiliate is already inactive.',
      );
    const reason = input.reason?.trim() || null;
    if (input.status === 'INACTIVE' && !reason)
      throw refused('Give the reason for deactivating this affiliate.');
    const updated = await this.store.setAffiliateStatus(id, {
      status: input.status,
      reason,
      actorId: actor.id,
      at: new Date(),
    });
    await this.audit.log({
      actorId: actor.id,
      action:
        input.status === 'ACTIVE'
          ? 'REFERRAL_AFFILIATE_ACTIVATED'
          : 'REFERRAL_AFFILIATE_DEACTIVATED',
      entity: AFFILIATE_ENTITY,
      entityId: id,
      details: { code: affiliate.code, reason },
    });
    return updated;
  }

  list(filter: AffiliateListFilter): Promise<{ rows: AffiliateListRow[]; total: number }> {
    return this.store.listAffiliates(filter);
  }

  async get(id: string): Promise<AffiliateRecord> {
    const affiliate = await this.store.findAffiliate(id);
    if (!affiliate) throw notFound('Affiliate not found');
    return affiliate;
  }

  private async create(input: Parameters<ReferralStore['createAffiliate']>[0]) {
    try {
      return await this.store.createAffiliate({ ...input, name: toTitleCase(input.name) });
    } catch (error) {
      if (error instanceof CodeTakenError) throw conflict(error.message);
      if (error instanceof AlreadyAffiliateError) throw conflict(error.message);
      throw error;
    }
  }

  private async createWithGeneratedCode(
    input: Omit<Parameters<ReferralStore['createAffiliate']>[0], 'code'>,
  ): Promise<AffiliateRecord> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.store.createAffiliate({
          ...input,
          name: toTitleCase(input.name),
          code: generateCode(randomInt),
        });
      } catch (error) {
        if (error instanceof AlreadyAffiliateError) throw conflict(error.message);
        if (!(error instanceof CodeTakenError) || attempt >= CODE_ATTEMPTS) throw error;
      }
    }
  }
}
