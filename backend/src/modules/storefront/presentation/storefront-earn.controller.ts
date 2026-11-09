import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import { ShopperAccess } from '#modules/authorization/presentation/authorization.decorators.js';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  isBlocked,
  recordFailedAttempt,
  resetAttempts,
} from '#modules/gebeya-core/infrastructure/rate-limiter.js';
import { CheckoutReferralRefused } from '#modules/marketplace/application/checkout-referrals.port.js';
import { CustomerEarnService } from '#modules/referrals/application/customer-earn.service.js';
import { Shopper, type ShopperContext } from './shopper.decorator.js';
import {
  EarnPageQuery,
  ValidateCodeSchema,
  type EarnPageQueryDto,
  type ValidateCodeBody,
} from './storefront.schemas.js';

type R<T = unknown> = Promise<ApiResult<T>>;

/**
 * The web shopper's Earn page (relayed by the BFF from /api/store/earn/*):
 * their loyalty points and referral code, the same wallet and code as in the
 * super app and Telegram (the customer is their verified phone number).
 */
@ApiTags('Web shop')
@ApiAuth()
@ApiStandardErrors()
@ShopperAccess()
@Controller({ path: 'storefront/earn', version: '1' })
export class StorefrontEarnController extends BaseController {
  constructor(private readonly earn: CustomerEarnService) {
    super();
  }

  @Get()
  @ApiOperation({ summary: 'My points (first page of history) and my referral code' })
  @ApiEnvelope(200, '{ referral, points }')
  async overview(@Shopper() shopper: ShopperContext): R {
    return this.ok(await this.earn.overview(shopper.phone));
  }

  @Get('points')
  @ApiOperation({ summary: 'My points history (?page=)' })
  @ApiEnvelope(200, 'Wallet summary with history')
  async points(
    @Shopper() shopper: ShopperContext,
    @Query(zod(EarnPageQuery)) query: EarnPageQueryDto,
  ): R {
    return this.ok(await this.earn.pointsOf(shopper.phone, query.page, 20));
  }

  @Get('orders')
  @ApiOperation({ summary: 'Orders placed with my referral code (?page=)' })
  @ApiEnvelope(200, '{ rows, total }')
  async orders(
    @Shopper() shopper: ShopperContext,
    @Query(zod(EarnPageQuery)) query: EarnPageQueryDto,
  ): R {
    return this.ok(await this.earn.referredOrders(shopper.phone, query.page, 20));
  }

  @Post('register')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get my referral code' })
  @ApiEnvelope(200, '{ code, name, status }')
  async register(@Shopper() shopper: ShopperContext): R {
    return this.ok(await this.earn.register(shopper.phone));
  }

  @Post('validate-code')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check a referral code before placing an order' })
  @ApiZodBody(ValidateCodeSchema)
  @ApiEnvelope(200, '{ code, affiliateName }')
  async validateCode(
    @Shopper() shopper: ShopperContext,
    @Body(zod(ValidateCodeSchema)) body: ValidateCodeBody,
  ): R {
    // The same limit as the other channels: 5 failures in 15 minutes lock for a minute.
    const key = `referral-code:${shopper.phone}`;
    if (isBlocked(key))
      throw gebeyaError(429, 'Too many attempts. Please wait a minute and try again.');
    try {
      const result = await this.earn.checkCode(shopper.phone, body.code, 'DIRECT');
      resetAttempts(key);
      return this.ok(result);
    } catch (error) {
      if (error instanceof CheckoutReferralRefused) {
        recordFailedAttempt(key);
        throw gebeyaError(error.status, error.message);
      }
      throw error;
    }
  }
}
