import { Inject, Injectable } from '@nestjs/common';
import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';
import {
  CheckoutReferralRefused,
  type CheckoutReferralInput,
  type CheckoutReferrals,
} from '#modules/marketplace/application/checkout-referrals.port.js';
import { addisDayStart } from '../domain/addis-time.js';
import { checkAttribution, type AttributionDecision } from '../domain/attribution.js';
import { CODE_PATTERN, normalizeCode } from '../domain/codes.js';
import { ReferralRulesService } from './referral-rules.service.js';
import {
  CUSTOMER_DIRECTORY,
  REFERRAL_STORE,
  type CustomerDirectory,
  type ReferralStore,
} from './referral.ports.js';

const INVALID = 'This code is not valid. Please check it and try again.';

/**
 * Attaching a referral code to one order. Nothing links the buyer to the
 * affiliate beyond that order: the next order can carry another code, or the
 * same one again.
 */
@Injectable()
export class AttributionService implements CheckoutReferrals {
  constructor(
    @Inject(REFERRAL_STORE) private readonly store: ReferralStore,
    @Inject(CUSTOMER_DIRECTORY) private readonly customers: CustomerDirectory,
    private readonly rules: ReferralRulesService,
  ) {}

  /** Whether the code can be used on the buyer's next order of this payment type. */
  async check(input: CheckoutReferralInput): Promise<{ affiliateName: string }> {
    const decision = await this.decide(input, new Date());
    return { affiliateName: decision.affiliateName };
  }

  /**
   * Records the code on the order inside the order's transaction `db`. The
   * same checks run again, so a code that stopped working between the check
   * and the order is refused and the order is rolled back with it.
   */
  async attach(
    input: CheckoutReferralInput & { orderId: string },
    db: TransactionHandle,
  ): Promise<void> {
    const now = new Date();
    const decision = await this.decide(input, now, db);
    await this.store.createOrderReferral(
      {
        orderId: input.orderId,
        affiliateId: decision.affiliate.id,
        customerId: input.buyerId,
        codeUsed: decision.affiliate.code,
        ruleVersion: decision.ruleVersion,
        paymentType: input.paymentType,
      },
      db,
    );
  }

  private async decide(
    input: CheckoutReferralInput,
    now: Date,
    db?: TransactionHandle,
  ): Promise<Extract<AttributionDecision, { ok: true }> & { ruleVersion: number }> {
    const code = normalizeCode(input.code);
    if (!CODE_PATTERN.test(code)) throw new CheckoutReferralRefused(INVALID, 400);
    const [affiliate, current, buyerPhones] = await Promise.all([
      this.store.findAffiliateByCode(code),
      this.rules.current(),
      this.customers.phonesOf(input.buyerId),
    ]);
    const [affiliatePhones, referredToday] = affiliate
      ? await Promise.all([
          this.customers.phonesOf(affiliate.customerId),
          current.rules.maxReferredOrdersPerAffiliatePerDay != null
            ? this.store.countReferredOrdersSince(affiliate.id, addisDayStart(now), db)
            : Promise.resolve(0),
        ])
      : [[], 0];
    const decision = checkAttribution({
      rules: current.rules,
      ruleVersion: current.version,
      affiliate,
      paymentType: input.paymentType,
      buyerPhones,
      affiliatePhones,
      referredToday,
    });
    if (!decision.ok)
      throw new CheckoutReferralRefused(
        decision.message,
        decision.reason === 'DAILY_LIMIT' ? 429 : decision.reason === 'SELF_REFERRAL' ? 403 : 409,
      );
    return { ...decision, ruleVersion: current.version };
  }
}
