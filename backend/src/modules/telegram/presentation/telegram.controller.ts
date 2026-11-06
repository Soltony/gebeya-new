import { Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiStandardErrors } from '#core/presentation/decorators/api-docs.decorators.js';
import { Public, RawResponse } from '#core/presentation/decorators/metadata.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import {
  runHandler,
  runRawHandler,
} from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { TELEGRAM_HANDLERS, type TelegramHandlers } from '../application/telegram.ports.js';

type R = Promise<ApiResult<unknown>>;

/** Telegram's bot webhook (secret token header checked by the handler). */
@ApiTags('Telegram')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ path: 'telegram', version: '1' })
export class TelegramWebhookController {
  constructor(@Inject(TELEGRAM_HANDLERS) private readonly h: TelegramHandlers) {}

  @Post('webhook')
  @ApiOperation({ summary: 'Bot updates from Telegram' })
  webhook(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    return runRawHandler(this.h.webhook, req, res, {});
  }
}

/**
 * The Telegram Mini App API (relayed by the BFF from /api/tg/*). No AppCore
 * session: every request carries the Telegram initData (x-telegram-init-data
 * or "Authorization: tma …"), validated by the handlers as before.
 */
@ApiTags('Telegram Mini App')
@ApiStandardErrors()
@Public()
@Controller({ path: 'tg', version: '1' })
export class TelegramMiniAppController {
  constructor(@Inject(TELEGRAM_HANDLERS) private readonly h: TelegramHandlers) {}

  @Get('me')
  @ApiOperation({ summary: 'The Telegram user and their link to a borrower' })
  me(@Req() req: Request): R {
    return runHandler(this.h.me, req, {});
  }

  @Get('catalog')
  @ApiOperation({ summary: 'Catalogue (items orderable from Telegram)' })
  catalog(@Req() req: Request): R {
    return runHandler(this.h.catalog, req, {});
  }

  @Get('catalog/:id')
  @ApiOperation({ summary: 'One catalogue item' })
  catalogItem(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.catalogItem, req, { id });
  }

  @Get('orders')
  @ApiOperation({ summary: 'The linked customer’s orders' })
  orders(@Req() req: Request): R {
    return runHandler(this.h.listOrders, req, {});
  }

  @Post('orders')
  @ApiOperation({ summary: 'Place an order' })
  placeOrder(@Req() req: Request): R {
    return runHandler(this.h.placeOrder, req, {});
  }

  @Post('orders/quote')
  @HttpCode(200)
  @ApiOperation({ summary: 'Price a cart' })
  quote(@Req() req: Request): R {
    return runHandler(this.h.quote, req, {});
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'One order' })
  order(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.order, req, { id });
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an order' })
  cancel(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.cancelOrder, req, { id });
  }

  @Get('orders/:id/pay')
  @ApiOperation({ summary: 'Payment status of an order' })
  paymentStatus(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.paymentStatus, req, { id });
  }

  @Post('orders/:id/pay')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Pay an order: body { method } is "nib" (NIB USSD push, the default) or "yagout" (YagoutPay’s page)',
  })
  pay(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.pay, req, { id });
  }

  @Post('orders/:id/delivery-code')
  @HttpCode(200)
  @ApiOperation({
    summary: 'An order paid entirely with points: send its delivery code by SMS',
  })
  sendDeliveryCode(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.sendDeliveryCode, req, { id });
  }

  @Post('orders/:id/confirm-delivery')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'An order paid entirely with points: confirm the delivery with the code (body { code })',
  })
  confirmDelivery(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.confirmDelivery, req, { id });
  }

  @Get('earn')
  @ApiOperation({ summary: 'My points (first page of history) and my referral code' })
  earn(@Req() req: Request): R {
    return runHandler(this.h.earn, req, {});
  }

  @Get('earn/points')
  @ApiOperation({ summary: 'My points history (?page=)' })
  earnPoints(@Req() req: Request): R {
    return runHandler(this.h.earnPoints, req, {});
  }

  @Get('earn/orders')
  @ApiOperation({ summary: 'Orders placed with my referral code (?page=)' })
  earnOrders(@Req() req: Request): R {
    return runHandler(this.h.earnOrders, req, {});
  }

  @Post('earn/register')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get my referral code' })
  earnRegister(@Req() req: Request): R {
    return runHandler(this.h.earnRegister, req, {});
  }

  @Post('earn/validate-code')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check a referral code before ordering (body { code })' })
  earnValidateCode(@Req() req: Request): R {
    return runHandler(this.h.earnValidateCode, req, {});
  }
}
