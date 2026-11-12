import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { Public, RawResponse } from '#core/presentation/decorators/metadata.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import {
  BorrowerAccess,
  RequireAnyPermission,
} from '#modules/authorization/presentation/authorization.decorators.js';
import {
  runHandler,
  runMethod,
  runRawHandler,
} from '#modules/gebeya-core/presentation/route-script.adapter.js';
import {
  MARKETPLACE_HANDLERS,
  type MarketplaceHandlers,
} from '../application/marketplace-handlers.port.js';

type R = Promise<ApiResult<unknown>>;

/**
 * Staff and merchant users: merchants, categories, catalogue, discounts,
 * stock, orders and the merchant dashboard. Every endpoint, reads included,
 * needs the module flag of the admin page that uses it (the page permissions
 * of the frontend navigation), so a signed-in user without that flag gets 403
 * here as well as in the UI. The handlers then scope merchant users to their
 * merchant and branch users to their branch.
 */
@ApiTags('Marketplace (staff)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ version: '1' })
export class MarketplaceAdminController extends BaseController {
  constructor(@Inject(MARKETPLACE_HANDLERS) private readonly h: MarketplaceHandlers) {
    super();
  }

  // ── merchants ──────────────────────────────────────────────────────────────
  @Get('merchants')
  @RequireAnyPermission('merchants:read', 'branch:read')
  @ApiOperation({
    summary: 'Merchant records, for bank staff (branch users: their branch; merchant users: 403)',
  })
  @ApiEnvelope(200, 'Merchants')
  listMerchants(@Req() req: Request): R {
    return runMethod(this.h.merchants, 'GET', req, {});
  }

  @Get('merchants/options')
  @RequireAnyPermission('merchants:read', 'branch:read')
  @ApiOperation({
    summary: 'Merchants a picker may offer: id, name, bnplEnabled (merchant users: their own)',
  })
  @ApiEnvelope(200, 'Merchant options')
  merchantOptions(@Req() req: Request): R {
    return runHandler(this.h.merchantOptions, req, {});
  }

  @Post('merchants')
  @RequireAnyPermission('merchants:create', 'branch:create')
  @ApiOperation({ summary: 'Create a merchant' })
  @ApiEnvelope(201, 'The merchant or the submitted change')
  createMerchant(@Req() req: Request): R {
    return runMethod(this.h.merchants, 'POST', req, {});
  }

  @Put('merchants')
  @RequireAnyPermission('merchants:update', 'branch:update')
  @ApiOperation({ summary: 'Update a merchant' })
  @ApiEnvelope(200, 'The merchant or the submitted change')
  updateMerchant(@Req() req: Request): R {
    return runMethod(this.h.merchants, 'PUT', req, {});
  }

  @Delete('merchants')
  @RequireAnyPermission('merchants:delete', 'branch:delete')
  @ApiOperation({ summary: 'Delete a merchant (?id=)' })
  @ApiEnvelope(200, 'Result')
  deleteMerchant(@Req() req: Request): R {
    return runMethod(this.h.merchants, 'DELETE', req, {});
  }

  // ── categories ─────────────────────────────────────────────────────────────
  @Get('merchants/categories')
  @RequireAnyPermission('merchants:read', 'branch:read')
  @ApiOperation({ summary: 'Product categories (Branch page, item forms)' })
  @ApiEnvelope(200, 'Categories')
  listCategories(@Req() req: Request): R {
    return runMethod(this.h.categories, 'GET', req, {});
  }

  @Post('merchants/categories')
  @RequireAnyPermission('branch:create')
  @ApiOperation({ summary: 'Create a category' })
  @ApiEnvelope(201, 'The category')
  createCategory(@Req() req: Request): R {
    return runMethod(this.h.categories, 'POST', req, {});
  }

  @Put('merchants/categories')
  @RequireAnyPermission('branch:update')
  @ApiOperation({ summary: 'Update a category' })
  @ApiEnvelope(200, 'The category')
  updateCategory(@Req() req: Request): R {
    return runMethod(this.h.categories, 'PUT', req, {});
  }

  @Delete('merchants/categories')
  @RequireAnyPermission('branch:delete')
  @ApiOperation({ summary: 'Delete a category (?id=)' })
  @ApiEnvelope(200, 'Result')
  deleteCategory(@Req() req: Request): R {
    return runMethod(this.h.categories, 'DELETE', req, {});
  }

  // ── items and variants ─────────────────────────────────────────────────────
  @Get('merchants/items')
  @RequireAnyPermission('merchants:read')
  @ApiOperation({ summary: 'Catalogue items (merchant users: their merchant)' })
  @ApiEnvelope(200, 'Items')
  listItems(@Req() req: Request): R {
    return runMethod(this.h.items, 'GET', req, {});
  }

  @Post('merchants/items')
  @RequireAnyPermission('merchants:create')
  @ApiOperation({ summary: 'Create an item (submitted for approval)' })
  @ApiEnvelope(201, 'The submitted change')
  createItem(@Req() req: Request): R {
    return runMethod(this.h.items, 'POST', req, {});
  }

  @Put('merchants/items')
  @RequireAnyPermission('merchants:update')
  @ApiOperation({ summary: 'Update an item (submitted for approval)' })
  @ApiEnvelope(200, 'The submitted change')
  updateItem(@Req() req: Request): R {
    return runMethod(this.h.items, 'PUT', req, {});
  }

  @Delete('merchants/items')
  @RequireAnyPermission('merchants:delete')
  @ApiOperation({ summary: 'Delete an item (?id=; submitted for approval)' })
  @ApiEnvelope(200, 'The submitted change')
  deleteItem(@Req() req: Request): R {
    return runMethod(this.h.items, 'DELETE', req, {});
  }

  @Get('merchants/items/:id/catalog')
  @RequireAnyPermission('merchants:read')
  @ApiOperation({ summary: 'An item as the shop shows it (admin item page)' })
  @ApiEnvelope(200, 'Catalogue item')
  catalogItem(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.shopItem, req, { id });
  }

  @Get('merchants/variants')
  @RequireAnyPermission('merchants:read')
  @ApiOperation({ summary: 'Variants of an item (?itemId=)' })
  @ApiEnvelope(200, 'Variants')
  listVariants(@Req() req: Request): R {
    return runMethod(this.h.variants, 'GET', req, {});
  }

  @Post('merchants/variants')
  @RequireAnyPermission('merchants:create')
  @ApiOperation({ summary: 'Create a variant' })
  @ApiEnvelope(201, 'The variant')
  createVariant(@Req() req: Request): R {
    return runMethod(this.h.variants, 'POST', req, {});
  }

  @Put('merchants/variants')
  @RequireAnyPermission('merchants:update')
  @ApiOperation({ summary: 'Update a variant' })
  @ApiEnvelope(200, 'The variant')
  updateVariant(@Req() req: Request): R {
    return runMethod(this.h.variants, 'PUT', req, {});
  }

  @Delete('merchants/variants')
  @RequireAnyPermission('merchants:delete')
  @ApiOperation({ summary: 'Delete a variant (?id=)' })
  @ApiEnvelope(200, 'Result')
  deleteVariant(@Req() req: Request): R {
    return runMethod(this.h.variants, 'DELETE', req, {});
  }

  // ── discounts ──────────────────────────────────────────────────────────────
  // Bank discounts need the Discounts flag (staff only); merchant discounts the
  // Merchants flag (merchant users: their own). The handler checks which applies.
  @Get('merchants/discount-rules')
  @RequireAnyPermission('merchants:read', 'discounts:read')
  @ApiOperation({
    summary:
      'Bank and merchant discounts with usage, and the options of the form (merchant users: theirs and the bank discounts reaching them)',
  })
  @ApiEnvelope(200, '{ rules, options, access }')
  listDiscountRules(@Req() req: Request): R {
    return runMethod(this.h.discountRules, 'GET', req, {});
  }

  @Post('merchants/discount-rules')
  @RequireAnyPermission('merchants:create', 'discounts:create')
  @ApiOperation({ summary: 'Create a bank or merchant discount (submitted for approval)' })
  @ApiEnvelope(201, 'The submitted change')
  createDiscountRule(@Req() req: Request): R {
    return runMethod(this.h.discountRules, 'POST', req, {});
  }

  @Put('merchants/discount-rules')
  @RequireAnyPermission('merchants:update', 'discounts:update')
  @ApiOperation({ summary: 'Update a discount (submitted for approval; the owner never changes)' })
  @ApiEnvelope(200, 'The submitted change')
  updateDiscountRule(@Req() req: Request): R {
    return runMethod(this.h.discountRules, 'PUT', req, {});
  }

  @Delete('merchants/discount-rules')
  @RequireAnyPermission('merchants:delete', 'discounts:delete')
  @ApiOperation({ summary: 'Delete a discount (?id=; submitted for approval)' })
  @ApiEnvelope(200, 'The submitted change')
  deleteDiscountRule(@Req() req: Request): R {
    return runMethod(this.h.discountRules, 'DELETE', req, {});
  }

  // ── orders, stock, dashboard ───────────────────────────────────────────────
  @Get('merchants/orders')
  @RequireAnyPermission('merchants:read', 'orders:read')
  @ApiOperation({ summary: 'Orders (merchant users: their merchant), filters and paging' })
  @ApiEnvelope(200, 'Orders with paging')
  listOrders(@Req() req: Request): R {
    return runMethod(this.h.orders, 'GET', req, {});
  }

  @Put('merchants/orders')
  @RequireAnyPermission('orders:update', 'merchants:update')
  @ApiOperation({ summary: 'Change an order’s status (confirm, ship, cancel)' })
  @ApiEnvelope(200, 'The order')
  updateOrder(@Req() req: Request): R {
    return runMethod(this.h.orders, 'PUT', req, {});
  }

  @Get('merchants/pending-changes')
  @RequireAnyPermission('merchants:read', 'discounts:read')
  @ApiOperation({
    summary: 'The caller’s own catalogue changes awaiting approval or rejected (merchant portal)',
  })
  @ApiEnvelope(200, 'Pending and rejected changes')
  pendingChanges(@Req() req: Request): R {
    return runMethod(this.h.pendingChanges, 'GET', req, {});
  }

  @Get('merchants/dashboard')
  @RequireAnyPermission('merchant-dashboard:read')
  @ApiOperation({ summary: 'The merchant user’s sales dashboard' })
  @ApiEnvelope(200, 'Dashboard figures')
  dashboard(@Req() req: Request): R {
    return runMethod(this.h.dashboard, 'GET', req, {});
  }

  @Get('inventory')
  @RequireAnyPermission('merchants:read', 'branch:read')
  @ApiOperation({
    summary: 'Stock per combination and location (?itemId=&merchantId=&locationId=&lowOnly=1)',
  })
  @ApiEnvelope(200, 'Stock levels')
  inventory(@Req() req: Request): R {
    return runMethod(this.h.inventory, 'GET', req, {});
  }

  @Post('inventory')
  @RequireAnyPermission('merchants:create', 'branch:create')
  @ApiOperation({ summary: 'Apply a stock count for one item (not part of the item approval)' })
  @ApiEnvelope(200, 'How many counts changed and rows were removed')
  setInventory(@Req() req: Request): R {
    return runMethod(this.h.inventory, 'POST', req, {});
  }

  @Get('inventory/movements')
  @RequireAnyPermission('merchants:read', 'branch:read')
  @ApiOperation({
    summary: 'Stock history, newest first (?itemId=&merchantId=&locationId=&orderId=&take=)',
  })
  @ApiEnvelope(200, 'Stock movements')
  inventoryMovements(@Req() req: Request): R {
    return runMethod(this.h.inventoryMovements, 'GET', req, {});
  }
}

/** The signed-in borrower: shop, BNPL / direct orders, delivery confirmation. */
@ApiTags('Shop (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ version: '1' })
export class ShopController extends BaseController {
  constructor(@Inject(MARKETPLACE_HANDLERS) private readonly h: MarketplaceHandlers) {
    super();
  }

  @Get('shop')
  @ApiOperation({ summary: 'Catalogue (search, category, merchant) with categories and merchants' })
  @ApiEnvelope(200, '{ items, categories, merchants }')
  shop(@Req() req: Request): R {
    return runMethod(this.h.shop, 'GET', req, {});
  }

  @Get('shop/:id')
  @ApiOperation({ summary: 'One catalogue item, with the discounts on offer for it' })
  @ApiEnvelope(200, 'Item')
  item(@Req() req: Request, @Param('id', zod(EntityIdSchema)) id: string): R {
    return runHandler(this.h.shopItem, req, { id });
  }

  @Post('bnpl/quote')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Price a basket as POST bnpl/orders will charge it (discounts included; optional paymentType, productId and redeemPoints take loyalty points off last)',
  })
  @ApiEnvelope(
    200,
    '{ lines, subtotal, discountAmount, totalBeforePoints, pointsDiscount, totalAmount, currency, points }',
  )
  quote(@Req() req: Request): R {
    return runMethod(this.h.orderQuote, 'POST', req, {});
  }

  @Get('bnpl/orders')
  @ApiOperation({ summary: 'The borrower’s orders (?borrowerId= of the session)' })
  @ApiEnvelope(200, 'Orders')
  orders(@Req() req: Request): R {
    return runMethod(this.h.bnplOrders, 'GET', req, {});
  }

  @Post('bnpl/orders')
  @ApiOperation({
    summary:
      'Place a BNPL or direct order (optional referralCode; optional redeemPoints with a requestId)',
  })
  @ApiEnvelope(201, 'The order')
  placeOrder(@Req() req: Request): R {
    return runMethod(this.h.bnplOrders, 'POST', req, {});
  }

  @Put('bnpl/orders')
  @ApiOperation({
    summary:
      'Confirm delivery or cancel an order (an order paid entirely with points needs deliveryCode)',
  })
  @ApiEnvelope(200, 'The order')
  updateOrder(@Req() req: Request): R {
    return runMethod(this.h.bnplOrders, 'PUT', req, {});
  }

  @Get('bnpl/delivery-agreement')
  @ApiOperation({ summary: 'The provider’s active delivery agreement (?providerId=)' })
  @ApiEnvelope(200, '{ content, version }')
  deliveryAgreement(@Req() req: Request): R {
    return runMethod(this.h.deliveryAgreement, 'GET', req, {});
  }

  @Post('delivery-otp')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send the delivery confirmation code by SMS' })
  @ApiEnvelope(200, '{ success, message }')
  sendDeliveryOtp(@Req() req: Request): R {
    return runMethod(this.h.deliveryOtp, 'POST', req, {});
  }

  @Put('delivery-otp')
  @ApiOperation({ summary: 'Verify the delivery confirmation code' })
  @ApiEnvelope(200, '{ success, verified }')
  verifyDeliveryOtp(@Req() req: Request): R {
    return runMethod(this.h.deliveryOtp, 'PUT', req, {});
  }
}

/**
 * Item photos and merchant logos, public as before (shop pages and the Telegram
 * Mini App load them as images); the bytes and cache headers are answered unwrapped.
 */
@ApiTags('Shop (mini app)')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ version: '1' })
export class ItemImagesController {
  constructor(@Inject(MARKETPLACE_HANDLERS) private readonly h: MarketplaceHandlers) {}

  @Get('marketplace/items/:id/images/:index')
  @ApiOperation({ summary: 'An item photo (?w=200|400|960, cacheable)' })
  image(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Param('index') index: string,
  ): Promise<unknown> {
    return runRawHandler(this.h.itemImage, req, res, { id, index });
  }

  @Get('marketplace/merchants/:id/logo')
  @ApiOperation({ summary: 'A merchant logo (cacheable)' })
  merchantLogo(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ): Promise<unknown> {
    return runRawHandler(this.h.merchantLogo, req, res, { id });
  }
}
