import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { Public } from '#core/presentation/decorators/metadata.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import { ShopperAccess } from '#modules/authorization/presentation/authorization.decorators.js';
import { notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import { Client, type ClientMeta } from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  STOREFRONT,
  type Storefront,
  type StorefrontCatalogResult,
  type StorefrontItemDetail,
  type StorefrontOrder,
  type StorefrontQuote,
} from '../application/storefront.ports.js';
import { Shopper, type ShopperContext } from './shopper.decorator.js';
import {
  CancelOrderSchema,
  CartSchema,
  CatalogQuerySchema,
  PayOrderSchema,
  type CancelOrderBody,
  type CartBody,
  type CatalogQuery,
  type PayOrderBody,
} from './storefront.schemas.js';

const ORDER_NOT_FOUND = 'Order not found.';

/**
 * The web shop (relayed by the BFF from /api/store/*). Browsing and pricing
 * are public; orders need a shopper session, and every read and write is
 * scoped to the phone number that session verified.
 */
@ApiTags('Web shop')
@ApiStandardErrors()
@Controller({ path: 'storefront', version: '1' })
export class StorefrontController extends BaseController {
  constructor(@Inject(STOREFRONT) private readonly shop: Storefront) {
    super();
  }

  @Get('catalog')
  @Public()
  @ApiOperation({ summary: 'Catalogue: items that can be paid for directly, categories, shops' })
  @ApiEnvelope(200, '{ items, categories, merchants }')
  async catalog(
    @Query(zod(CatalogQuerySchema)) query: CatalogQuery,
  ): Promise<ApiResult<StorefrontCatalogResult>> {
    return this.ok(await this.shop.catalog(query));
  }

  @Get('catalog/:id')
  @Public()
  @ApiOperation({ summary: 'One catalogue item with its photos, options and stock' })
  @ApiEnvelope(200, 'Item')
  async item(
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<StorefrontItemDetail>> {
    const item = await this.shop.item(id);
    if (!item) throw notFound('This item is not available.');
    return this.ok(item);
  }

  @Post('orders/quote')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Price one merchant’s items exactly as the order would be placed' })
  @ApiZodBody(CartSchema)
  @ApiEnvelope(200, 'Quote')
  async quote(@Body(zod(CartSchema)) cart: CartBody): Promise<ApiResult<StorefrontQuote>> {
    return this.ok(await this.shop.quote(cart));
  }

  @Get('orders')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'The shopper’s web shop orders, newest first' })
  @ApiEnvelope(200, 'Orders')
  async orders(@Shopper() shopper: ShopperContext): Promise<ApiResult<StorefrontOrder[]>> {
    return this.ok(await this.shop.listOrders(shopper.phone));
  }

  @Post('orders')
  @ShopperAccess()
  @ApiAuth()
  @HttpCode(201)
  @ApiOperation({ summary: 'Place an order with one merchant (paid on delivery)' })
  @ApiZodBody(CartSchema)
  @ApiEnvelope(201, '{ id, status }')
  async placeOrder(
    @Shopper() shopper: ShopperContext,
    @Body(zod(CartSchema)) cart: CartBody,
  ): Promise<ApiResult<{ id: string; status: string }>> {
    return this.ok(await this.shop.placeOrder(shopper.phone, cart));
  }

  @Get('orders/:id')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'One of the shopper’s orders' })
  @ApiEnvelope(200, 'Order')
  async order(
    @Shopper() shopper: ShopperContext,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<StorefrontOrder>> {
    const order = await this.shop.order(shopper.phone, id);
    if (!order) throw notFound(ORDER_NOT_FOUND);
    return this.ok(order);
  }

  @Post('orders/:id/cancel')
  @ShopperAccess()
  @ApiAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an order before it is delivered' })
  @ApiZodBody(CancelOrderSchema)
  @ApiEnvelope(200, 'Cancelled')
  async cancel(
    @Shopper() shopper: ShopperContext,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(CancelOrderSchema)) body: CancelOrderBody,
  ): Promise<ApiResult<null>> {
    await this.shop.cancelOrder(shopper.phone, id, body.reason || 'Cancelled by customer');
    return this.empty('Order cancelled.');
  }

  @Get('orders/:id/pay')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'The order with its payment state (polled while the PIN is entered)' })
  @ApiEnvelope(200, 'Order')
  async paymentStatus(
    @Shopper() shopper: ShopperContext,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<StorefrontOrder>> {
    const order = await this.shop.paymentStatus(shopper.phone, id);
    if (!order) throw notFound(ORDER_NOT_FOUND);
    return this.ok(order);
  }

  @Post('orders/:id/pay')
  @ShopperAccess()
  @ApiAuth()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Send a payment prompt to the shopper’s phone: NIB USSD push, or a YagoutPay wallet push (telebirr, M-PESA, ...)',
  })
  @ApiZodBody(PayOrderSchema)
  @ApiEnvelope(200, 'Order')
  async pay(
    @Shopper() shopper: ShopperContext,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Client() client: ClientMeta,
    @Body(zod(PayOrderSchema)) body: PayOrderBody,
  ): Promise<ApiResult<StorefrontOrder>> {
    const order = await this.shop.pay(shopper.phone, id, client, body.method);
    if (!order) throw notFound(ORDER_NOT_FOUND);
    return this.ok(order);
  }
}
