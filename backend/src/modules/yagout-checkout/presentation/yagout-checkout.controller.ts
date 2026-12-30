import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { Public } from '#core/presentation/decorators/metadata.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import { gebeyaError, notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  YAGOUT_CHECKOUT,
  type YagoutCheckout,
  type YagoutCheckoutView,
} from '../application/yagout-checkout.ports.js';
import {
  TransactionRefSchema,
  YagoutReturnSchema,
  YagoutWebhookSchema,
  type YagoutReturnBody,
  type YagoutWebhookBody,
} from './yagout-checkout.schemas.js';

/**
 * The public side of a YagoutPay checkout (relayed by the BFF from
 * /pay/yagout/* and /api/payments/yagout/*): the customer's browser holds no
 * session there, and YagoutPay signs its webhooks.
 */
@ApiTags('YagoutPay checkout')
@ApiStandardErrors()
@Public()
@Controller({ path: 'yagout-checkout', version: '1' })
export class YagoutCheckoutController extends BaseController {
  constructor(@Inject(YAGOUT_CHECKOUT) private readonly checkout: YagoutCheckout) {
    super();
  }

  @Post('return')
  @HttpCode(200)
  @ApiOperation({
    summary: 'The customer is back from YagoutPay: how it ended is asked of YagoutPay',
  })
  @ApiZodBody(YagoutReturnSchema)
  @ApiEnvelope(200, '{ path }')
  async handleReturn(
    @Body(zod(YagoutReturnSchema)) body: YagoutReturnBody,
  ): Promise<ApiResult<{ path: string }>> {
    return this.ok(await this.checkout.handleReturn(body.ref));
  }

  /** 503 makes YagoutPay send the event again later. */
  @Post('webhook')
  @HttpCode(200)
  @ApiOperation({ summary: 'YagoutPay’s signed webhook: a payment changed' })
  @ApiZodBody(YagoutWebhookSchema)
  @ApiEnvelope(200, '{ handled }')
  async handleWebhook(
    @Body(zod(YagoutWebhookSchema)) body: YagoutWebhookBody,
  ): Promise<ApiResult<{ handled: boolean }>> {
    const outcome = await this.checkout.handleWebhook(body);
    if (outcome === 'BAD_SIGNATURE') throw gebeyaError(401, 'Invalid signature.');
    if (outcome === 'NOT_CONFIRMED' || outcome === 'NOT_SET_UP')
      throw gebeyaError(503, 'The event cannot be handled yet.');
    return this.ok({ handled: outcome === 'HANDLED' });
  }

  @Get(':ref')
  @ApiOperation({
    summary: 'One payment attempt, with YagoutPay’s page for it while it can be paid',
  })
  @ApiEnvelope(200, 'Checkout')
  async view(
    @Param('ref', zod(TransactionRefSchema)) ref: string,
  ): Promise<ApiResult<YagoutCheckoutView>> {
    const view = await this.checkout.view(ref);
    if (!view) throw notFound('This payment was not found.');
    return this.ok(view);
  }
}
