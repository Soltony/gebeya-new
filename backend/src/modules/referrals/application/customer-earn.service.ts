import { Injectable } from '@nestjs/common';
import { PointsQueryService } from '#modules/points/application/points-query.service.js';
import { AffiliateService, type CustomerReferralView } from './affiliate.service.js';
import { AttributionService } from './attribution.service.js';
import { ReferralReportService } from './referral-report.service.js';
import { normalizeCode } from '../domain/codes.js';

export type CustomerPoints = Awaited<ReturnType<PointsQueryService['forCustomer']>>;

/**
 * What a customer's Earn page shows and does, the same on every channel (the
 * super-app mini app, the web shop, the Telegram Mini App). The customer is
 * their phone number (Order.borrowerId), so one wallet and one referral code
 * serve all channels. Callers authenticate the customer and rate-limit code
 * checks.
 */
@Injectable()
export class CustomerEarnService {
  constructor(
    private readonly affiliates: AffiliateService,
    private readonly reports: ReferralReportService,
    private readonly attribution: AttributionService,
    private readonly points: PointsQueryService,
  ) {}

  /** Points (with the first page of history) and the referral code, or how to get one. */
  async overview(
    customerId: string,
  ): Promise<{ referral: CustomerReferralView; points: CustomerPoints }> {
    const [referral, points] = await Promise.all([
      this.affiliates.forCustomer(customerId),
      this.points.forCustomer(customerId, 1, 20),
    ]);
    return { referral, points };
  }

  referral(customerId: string): Promise<CustomerReferralView> {
    return this.affiliates.forCustomer(customerId);
  }

  pointsOf(customerId: string, page = 1, pageSize = 20): Promise<CustomerPoints> {
    return this.points.forCustomer(customerId, page, pageSize);
  }

  referredOrders(customerId: string, page = 1, pageSize = 20) {
    return this.reports.forCustomer(customerId, page, pageSize);
  }

  async register(customerId: string): Promise<{ code: string; name: string; status: string }> {
    const affiliate = await this.affiliates.registerSelf(customerId);
    return { code: affiliate.code, name: affiliate.name, status: affiliate.status };
  }

  /** Checks a code for the customer's next order. Throws CheckoutReferralRefused. */
  async checkCode(
    customerId: string,
    code: string,
    paymentType: 'DIRECT' | 'BNPL',
  ): Promise<{ code: string; affiliateName: string }> {
    const result = await this.attribution.check({ buyerId: customerId, code, paymentType });
    return { code: normalizeCode(code), affiliateName: result.affiliateName };
  }
}
