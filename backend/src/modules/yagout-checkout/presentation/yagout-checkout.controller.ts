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
import { notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import { Client, type ClientMeta } from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  YAGOUT_CHECKOUT,
  type YagoutCheckout,
  type YagoutCheckoutView,
} from '../application/yagout-checkout.ports.js';
import {
  TransactionRefSchema,
  YagoutReturnSchema,
  type YagoutReturnBody,
} from './yagout-checkout.schemas.js';

/**
 * The public side of a YagoutPay checkout (relayed by the BFF from
 * /pay/yagout/* and /api/payments/yagout/*): the customer's browser holds no
 * session there, and a return only counts if it decrypts with our key.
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
  @ApiOperation({ summary: 'YagoutPay’s page returns a customer with the encrypted result' })
  @ApiZodBody(YagoutReturnSchema)
  @ApiEnvelope(200, '{ path }')
  async handleReturn(
    @Body(zod(YagoutReturnSchema)) body: YagoutReturnBody,
    @Client() client: ClientMeta,
  ): Promise<ApiResult<{ path: string }>> {
    return this.ok(await this.checkout.handleReturn(body, client));
  }

  @Get(':ref')
  @ApiOperation({ summary: 'One payment attempt, with the form to post to YagoutPay while open' })
  @ApiEnvelope(200, 'Checkout')
  async view(
    @Param('ref', zod(TransactionRefSchema)) ref: string,
  ): Promise<ApiResult<YagoutCheckoutView>> {
    const view = await this.checkout.view(ref);
    if (!view) throw notFound('This payment was not found.');
    return this.ok(view);
  }
}
