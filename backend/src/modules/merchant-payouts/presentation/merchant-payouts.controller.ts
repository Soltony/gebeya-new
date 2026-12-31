import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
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
  RequireAnyPermission,
  RequirePermissions,
} from '#modules/authorization/presentation/authorization.decorators.js';
import type { WorkbookFile } from '#modules/discount-settlements/application/settlement.ports.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { Actor } from '#modules/gebeya-core/presentation/actor.decorator.js';
import { PayoutExports } from '../application/payout-exports.service.js';
import { PayoutService, type PayoutDetail } from '../application/payout.service.js';
import {
  ApproveSchema,
  DueQuerySchema,
  PaymentsQuerySchema,
  PayoutListQuerySchema,
  PeriodQuerySchema,
  PrepareSchema,
  TransferSchema,
  VoidSchema,
  type ApproveBody,
  type DueQueryDto,
  type PaymentsQueryDto,
  type PayoutListQueryDto,
  type PeriodQueryDto,
  type PrepareBody,
  type TransferBody,
  type VoidBody,
} from './payout.schemas.js';

type R<T = unknown> = Promise<ApiResult<T>>;

/**
 * Merchant payouts: what NIB owes merchants for the orders customers paid on
 * YagoutPay, the payouts that pay it and the reports. Reading needs the
 * merchant-payouts View flag (merchant users see their own merchant's); Create
 * prepares, Approve approves (never one's own), Update records the transfer,
 * Delete voids before that.
 */
@ApiTags('Merchant payouts')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'merchant-payouts', version: '1' })
export class MerchantPayoutsController extends BaseController {
  constructor(
    private readonly payouts: PayoutService,
    private readonly exports: PayoutExports,
  ) {
    super();
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  @Get('overview')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({
    summary:
      'What customers paid on YagoutPay in the period, per state and per merchant (?from=&to=&merchantId=)',
  })
  @ApiEnvelope(200, '{ sandbox, totals, merchants, payouts, access }')
  async overview(
    @Actor() actor: GebeyaActor,
    @Query(zod(PeriodQuerySchema)) query: PeriodQueryDto,
  ): R {
    return this.ok(await this.payouts.overview(actor, query));
  }

  @Get('overview/export')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({ summary: 'The overview as an Excel workbook (summary, by merchant)' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async exportOverview(
    @Actor() actor: GebeyaActor,
    @Query(zod(PeriodQuerySchema)) query: PeriodQueryDto,
  ): R<WorkbookFile> {
    return this.ok(await this.exports.overview(actor, query));
  }

  @Get('payments')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({
    summary: 'The payments customers made on YagoutPay, newest first, with their count and sum',
  })
  @ApiEnvelope(200, '{ items, total, amount, page, pageSize }')
  async payments(
    @Actor() actor: GebeyaActor,
    @Query(zod(PaymentsQuerySchema)) query: PaymentsQueryDto,
  ): R {
    return this.ok(await this.payouts.payments(actor, query));
  }

  @Get('payments/export')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({ summary: 'The payments the filters cover, as an Excel workbook' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async exportPayments(
    @Actor() actor: GebeyaActor,
    @Query(zod(PaymentsQuerySchema)) query: PaymentsQueryDto,
  ): R<WorkbookFile> {
    const { page: _page, pageSize: _pageSize, ...filters } = query;
    return this.ok(await this.exports.payments(actor, filters));
  }

  // ── Preparing ─────────────────────────────────────────────────────────────

  @Get('due')
  @RequirePermissions('merchant-payouts:create')
  @ApiOperation({
    summary: 'What each merchant is due for payments made up to the cut-off day (?cutoffDate=)',
  })
  @ApiEnvelope(200, '{ cutoffDate, today, merchants, total }')
  async due(@Actor() actor: GebeyaActor, @Query(zod(DueQuerySchema)) query: DueQueryDto): R {
    return this.ok(await this.payouts.due(actor, query.cutoffDate));
  }

  @Post()
  @RequirePermissions('merchant-payouts:create')
  @ApiOperation({
    summary:
      'Prepare one payout per merchant with everything due up to the cut-off day; each waits for approval',
  })
  @ApiZodBody(PrepareSchema)
  @ApiEnvelope(201, '{ created, skipped }')
  async prepare(@Actor() actor: GebeyaActor, @Body(zod(PrepareSchema)) body: PrepareBody): R {
    return this.ok(await this.payouts.prepare(actor, body));
  }

  // ── Payouts ───────────────────────────────────────────────────────────────

  @Get()
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({ summary: 'Payouts, newest first, with counts and sums per status' })
  @ApiEnvelope(200, '{ items, total, amount, counts, page, pageSize, access }')
  async list(
    @Actor() actor: GebeyaActor,
    @Query(zod(PayoutListQuerySchema)) query: PayoutListQueryDto,
  ): R {
    return this.ok(await this.payouts.list(actor, query));
  }

  @Get('export')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({
    summary:
      'The payouts the filters cover as an Excel workbook (?status=APPROVED: the list to pay)',
  })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async exportList(
    @Actor() actor: GebeyaActor,
    @Query(zod(PayoutListQuerySchema)) query: PayoutListQueryDto,
  ): R<WorkbookFile> {
    const { page: _page, pageSize: _pageSize, ...filters } = query;
    return this.ok(await this.exports.payoutList(actor, filters));
  }

  @Post('approve')
  @HttpCode(200)
  @RequirePermissions('merchant-payouts:approve')
  @ApiOperation({
    summary: 'Approve payouts for transfer (never one you prepared); each is approved or refused',
  })
  @ApiZodBody(ApproveSchema)
  @ApiEnvelope(200, '{ approved, refused }')
  async approve(@Actor() actor: GebeyaActor, @Body(zod(ApproveSchema)) body: ApproveBody): R {
    return this.ok(await this.payouts.approve(actor, body.ids));
  }

  @Get(':id')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({ summary: 'One payout with its payments and what can be done' })
  @ApiEnvelope(200, 'The payout')
  async detail(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<PayoutDetail> {
    return this.ok(await this.payouts.detail(actor, id));
  }

  @Get(':id/statement')
  @RequirePermissions('merchant-payouts:read')
  @ApiOperation({ summary: 'The payout statement as an Excel workbook' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async statement(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<WorkbookFile> {
    return this.ok(await this.exports.statement(actor, id));
  }

  @Post(':id/transfer')
  @HttpCode(200)
  @RequirePermissions('merchant-payouts:update')
  @ApiOperation({
    summary: 'Record the transfer the business team made (reference, value date, account): paid',
  })
  @ApiZodBody(TransferSchema)
  @ApiEnvelope(200, 'The payout')
  async recordTransfer(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(TransferSchema)) body: TransferBody,
  ): R<PayoutDetail> {
    return this.ok(await this.payouts.recordTransfer(actor, id, body), 'Transfer recorded.');
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequireAnyPermission('merchant-payouts:delete', 'merchant-payouts:approve')
  @ApiOperation({
    summary: 'Void a payout before the money is transferred: its payments are due again',
  })
  @ApiZodBody(VoidSchema)
  @ApiEnvelope(200, 'The payout')
  async void(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(VoidSchema)) body: VoidBody,
  ): R<PayoutDetail> {
    return this.ok(await this.payouts.void(actor, id, body), 'Payout voided.');
  }
}
