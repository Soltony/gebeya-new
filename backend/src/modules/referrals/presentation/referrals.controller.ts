import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import {
  BorrowerAccess,
  RequirePermissions,
} from '#modules/authorization/presentation/authorization.decorators.js';
import type { BorrowerContext } from '#modules/gebeya-core/application/borrower-context.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  isBlocked,
  recordFailedAttempt,
  resetAttempts,
} from '#modules/gebeya-core/infrastructure/rate-limiter.js';
import { Actor, Borrower } from '#modules/gebeya-core/presentation/actor.decorator.js';
import { CheckoutReferralRefused } from '#modules/marketplace/application/checkout-referrals.port.js';
import { normalizeCode } from '../domain/codes.js';
import { describeRules } from '../domain/referral-rules.js';
import { AffiliateService } from '../application/affiliate.service.js';
import { AttributionService } from '../application/attribution.service.js';
import { EarningService } from '../application/earning.service.js';
import { ReferralReportService } from '../application/referral-report.service.js';
import { ReferralRulesService } from '../application/referral-rules.service.js';
import {
  AddAffiliateSchema,
  AffiliateListQuery,
  AffiliateStatusSchema,
  PageQuery,
  PeriodQuery,
  periodOf,
  ReferredOrdersQuery,
  RulesChangeSchema,
  ValidateCodeSchema,
  type AddAffiliateBody,
  type AffiliateListQueryDto,
  type AffiliateStatusBody,
  type PageQueryDto,
  type PeriodQueryDto,
  type ReferredOrdersQueryDto,
  type RulesChangeBody,
  type ValidateCodeBody,
} from './referrals.schemas.js';

type R<T = unknown> = Promise<ApiResult<T>>;

/**
 * Staff side of the referral program: the earning rules (changes go through
 * Approvals) and the affiliates. Needs the `affiliates` permission flags.
 */
@ApiTags('Referral program (staff)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'referrals', version: '1' })
export class ReferralsAdminController extends BaseController {
  constructor(
    private readonly rules: ReferralRulesService,
    private readonly affiliates: AffiliateService,
    private readonly reports: ReferralReportService,
    private readonly earnings: EarningService,
  ) {
    super();
  }

  @Post('earnings/run')
  @HttpCode(200)
  @RequirePermissions('affiliates:update')
  @ApiOperation({
    summary:
      'Process referred orders now, as the earnings job does every 5 minutes (also where it is not scheduled; audited)',
  })
  @ApiEnvelope(200, '{ scanned, earned, notEligible, cancelled, released, reversed, errors, … }')
  async runEarnings(@Actor() actor: GebeyaActor): R {
    return this.ok(await this.earnings.runNow(actor.id));
  }

  @Get('overview')
  @RequirePermissions('affiliates:read')
  @ApiOperation({
    summary:
      'The program at a glance (?from=&to= days, Addis Ababa): affiliates, referred orders, points earned, top affiliates, budget, and whether the earnings job runs on this server',
  })
  @ApiEnvelope(200, '{ period, affiliates, referredOrders, points, top, earnings, program }')
  async overview(@Query(zod(PeriodQuery)) query: PeriodQueryDto): R {
    return this.ok(await this.reports.overview(periodOf(query)));
  }

  @Get('orders')
  @RequirePermissions('affiliates:read')
  @ApiOperation({
    summary:
      'Referred orders and their points (?affiliateId=&status=&from=&to=&search=&page=&pageSize=); earningsJob: whether the earnings job runs on this server',
  })
  @ApiEnvelope(200, '{ rows, total, earningsJob }')
  async referredOrders(@Query(zod(ReferredOrdersQuery)) query: ReferredOrdersQueryDto): R {
    const { from, to, ...rest } = query;
    return this.ok(await this.reports.referredOrders({ ...rest, ...periodOf({ from, to }) }));
  }

  @Get('rules')
  @RequirePermissions('affiliates:read')
  @ApiOperation({ summary: 'The earning rules in force, their history and whether a change waits' })
  @ApiEnvelope(200, '{ version, rules, description, pendingChange, history }')
  async currentRules(): R {
    const [current, pendingChange, history] = await Promise.all([
      this.rules.current(),
      this.rules.hasPendingChange(),
      this.rules.history(),
    ]);
    return this.ok({
      version: current.version,
      rules: current.rules,
      description: describeRules(current.rules),
      approvedAt: current.createdAt,
      pendingChange,
      history,
    });
  }

  @Put('rules')
  @RequirePermissions('affiliates:update')
  @ApiOperation({ summary: 'Submit new earning rules for approval' })
  @ApiZodBody(RulesChangeSchema)
  @ApiEnvelope(200, '{ id, summary }')
  async submitRules(
    @Actor() actor: GebeyaActor,
    @Body(zod(RulesChangeSchema)) body: RulesChangeBody,
  ): R {
    return this.ok(await this.rules.submitChange(actor, body), 'Sent for approval');
  }

  @Get('affiliates')
  @RequirePermissions('affiliates:read')
  @ApiOperation({ summary: 'Affiliates (?status=&source=&search=&page=&pageSize=)' })
  @ApiEnvelope(200, '{ rows, total }')
  async listAffiliates(@Query(zod(AffiliateListQuery)) query: AffiliateListQueryDto): R {
    return this.ok(await this.affiliates.list(query));
  }

  @Post('affiliates')
  @RequirePermissions('affiliates:create')
  @ApiOperation({
    summary: 'Add an affiliate (an agent) by the phone number of its customer account',
  })
  @ApiZodBody(AddAffiliateSchema)
  @ApiEnvelope(201, 'The affiliate')
  async addAffiliate(
    @Actor() actor: GebeyaActor,
    @Body(zod(AddAffiliateSchema)) body: AddAffiliateBody,
  ): R {
    return this.ok(await this.affiliates.addByStaff(actor, body), 'Affiliate added');
  }

  @Get('affiliates/:id')
  @RequirePermissions('affiliates:read')
  @ApiOperation({ summary: 'One affiliate' })
  @ApiEnvelope(200, 'The affiliate')
  async getAffiliate(@Param('id', zod(EntityIdSchema)) id: string): R {
    return this.ok(await this.affiliates.get(id));
  }

  @Post('affiliates/:id/status')
  @HttpCode(200)
  @RequirePermissions('affiliates:update')
  @ApiOperation({ summary: 'Activate or deactivate an affiliate (immediate, audited)' })
  @ApiZodBody(AffiliateStatusSchema)
  @ApiEnvelope(200, 'The affiliate')
  async setAffiliateStatus(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(AffiliateStatusSchema)) body: AffiliateStatusBody,
  ): R {
    return this.ok(await this.affiliates.setStatus(actor, id, body));
  }
}

/** The signed-in customer: their referral code (Earn page) and checking a code at checkout. */
@ApiTags('Referral program (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ path: 'referrals', version: '1' })
export class ReferralsCustomerController extends BaseController {
  constructor(
    private readonly affiliates: AffiliateService,
    private readonly attribution: AttributionService,
    private readonly reports: ReferralReportService,
  ) {
    super();
  }

  @Get('me')
  @ApiOperation({
    summary: 'My referral code, or whether I can get one, and how the program works',
  })
  @ApiEnvelope(200, 'CustomerReferralView')
  async me(@Borrower() borrower: BorrowerContext): R {
    return this.ok(await this.affiliates.forCustomer(borrower.borrowerId));
  }

  @Get('me/orders')
  @ApiOperation({
    summary: 'Orders placed with my code and the points they earn (?page=&pageSize=)',
  })
  @ApiEnvelope(200, '{ rows, total }')
  async myOrders(
    @Borrower() borrower: BorrowerContext,
    @Query(zod(PageQuery)) query: PageQueryDto,
  ): R {
    return this.ok(await this.reports.forCustomer(borrower.borrowerId, query.page, query.pageSize));
  }

  @Post('me/register')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get my referral code (no approval needed)' })
  @ApiEnvelope(200, '{ code, name, status }')
  async register(@Borrower() borrower: BorrowerContext): R {
    const affiliate = await this.affiliates.registerSelf(borrower.borrowerId);
    return this.ok({ code: affiliate.code, name: affiliate.name, status: affiliate.status });
  }

  @Post('validate-code')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check a referral code before placing an order' })
  @ApiZodBody(ValidateCodeSchema)
  @ApiEnvelope(200, '{ code, affiliateName }')
  async validateCode(
    @Borrower() borrower: BorrowerContext,
    @Body(zod(ValidateCodeSchema)) body: ValidateCodeBody,
  ): R {
    // Slows down guessing other people's codes: 5 failures in 15 minutes lock for a minute.
    const key = `referral-code:${borrower.borrowerId}`;
    if (isBlocked(key))
      throw gebeyaError(429, 'Too many attempts. Please wait a minute and try again.');
    try {
      const result = await this.attribution.check({
        buyerId: borrower.borrowerId,
        code: body.code,
        paymentType: body.paymentType,
      });
      resetAttempts(key);
      return this.ok({ code: normalizeCode(body.code), affiliateName: result.affiliateName });
    } catch (error) {
      if (error instanceof CheckoutReferralRefused) {
        recordFailedAttempt(key);
        throw gebeyaError(error.status, error.message);
      }
      throw error;
    }
  }
}
