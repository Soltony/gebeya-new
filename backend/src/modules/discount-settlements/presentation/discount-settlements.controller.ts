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
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { Actor } from '#modules/gebeya-core/presentation/actor.decorator.js';
import type { WorkbookFile } from '../application/settlement.ports.js';
import { SettlementExports } from '../application/settlement-exports.service.js';
import { SettlementService, type SettlementDetail } from '../application/settlement.service.js';
import {
  ApproveSchema,
  DueQuerySchema,
  LinesQuerySchema,
  PaymentSchema,
  PeriodQuerySchema,
  PrepareSchema,
  SettlementListQuerySchema,
  VoidSchema,
  type ApproveBody,
  type DueQueryDto,
  type LinesQueryDto,
  type PaymentBody,
  type PeriodQueryDto,
  type PrepareBody,
  type SettlementListQueryDto,
  type VoidBody,
} from './settlement.schemas.js';

type R<T = unknown> = Promise<ApiResult<T>>;

/**
 * Bank discount settlements: what the bank owes merchants for the discounts it
 * funds, the settlements that pay it and the reports. Reading needs the
 * discount-settlements View flag (merchant users see their own merchant's);
 * Create prepares, Approve approves (never one's own), Update records the
 * transfer, Delete voids before payment.
 */
@ApiTags('Bank discount settlements')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'discount-settlements', version: '1' })
export class DiscountSettlementsController extends BaseController {
  constructor(
    private readonly settlements: SettlementService,
    private readonly exports: SettlementExports,
  ) {
    super();
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  @Get('overview')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({
    summary:
      'Bank discounts per state, per merchant and per discount for orders placed in the period (?from=&to=&merchantId=)',
  })
  @ApiEnvelope(200, '{ totals, merchants, discounts, settlements, access }')
  async overview(
    @Actor() actor: GebeyaActor,
    @Query(zod(PeriodQuerySchema)) query: PeriodQueryDto,
  ): R {
    return this.ok(await this.settlements.overview(actor, query));
  }

  @Get('overview/export')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({
    summary: 'The overview as an Excel workbook (summary, by merchant, by discount)',
  })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async exportOverview(
    @Actor() actor: GebeyaActor,
    @Query(zod(PeriodQuerySchema)) query: PeriodQueryDto,
  ): R<WorkbookFile> {
    return this.ok(await this.exports.overview(actor, query));
  }

  @Get('lines')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({
    summary: 'The bank discounts on order lines, newest order first, with their count and sum',
  })
  @ApiEnvelope(200, '{ items, total, amount, page, pageSize }')
  async lines(@Actor() actor: GebeyaActor, @Query(zod(LinesQuerySchema)) query: LinesQueryDto): R {
    return this.ok(await this.settlements.lines(actor, query));
  }

  @Get('lines/export')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({ summary: 'The bank discounts the filters cover, as an Excel workbook' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async exportLines(
    @Actor() actor: GebeyaActor,
    @Query(zod(LinesQuerySchema)) query: LinesQueryDto,
  ): R<WorkbookFile> {
    const { page: _page, pageSize: _pageSize, ...filters } = query;
    return this.ok(await this.exports.lines(actor, filters));
  }

  // ── Preparing ─────────────────────────────────────────────────────────────

  @Get('due')
  @RequirePermissions('discount-settlements:create')
  @ApiOperation({
    summary: 'What each merchant is due for orders placed up to the cut-off day (?cutoffDate=)',
  })
  @ApiEnvelope(200, '{ cutoffDate, today, merchants, total }')
  async due(@Actor() actor: GebeyaActor, @Query(zod(DueQuerySchema)) query: DueQueryDto): R {
    return this.ok(await this.settlements.due(actor, query.cutoffDate));
  }

  @Post()
  @RequirePermissions('discount-settlements:create')
  @ApiOperation({
    summary:
      'Prepare one settlement per merchant with everything due up to the cut-off day; each waits for approval',
  })
  @ApiZodBody(PrepareSchema)
  @ApiEnvelope(201, '{ created, skipped }')
  async prepare(@Actor() actor: GebeyaActor, @Body(zod(PrepareSchema)) body: PrepareBody): R {
    return this.ok(await this.settlements.prepare(actor, body));
  }

  // ── Settlements ───────────────────────────────────────────────────────────

  @Get()
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({ summary: 'Settlements, newest first, with counts and sums per status' })
  @ApiEnvelope(200, '{ items, total, amount, counts, page, pageSize, access }')
  async list(
    @Actor() actor: GebeyaActor,
    @Query(zod(SettlementListQuerySchema)) query: SettlementListQueryDto,
  ): R {
    return this.ok(await this.settlements.list(actor, query));
  }

  @Get('export')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({
    summary:
      'The settlements the filters cover as an Excel workbook (?status=APPROVED: the list to pay)',
  })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async exportList(
    @Actor() actor: GebeyaActor,
    @Query(zod(SettlementListQuerySchema)) query: SettlementListQueryDto,
  ): R<WorkbookFile> {
    const { page: _page, pageSize: _pageSize, ...filters } = query;
    return this.ok(await this.exports.settlementList(actor, filters));
  }

  @Post('approve')
  @HttpCode(200)
  @RequirePermissions('discount-settlements:approve')
  @ApiOperation({
    summary:
      'Approve settlements for payment (never one you prepared); each is approved or refused',
  })
  @ApiZodBody(ApproveSchema)
  @ApiEnvelope(200, '{ approved, refused }')
  async approve(@Actor() actor: GebeyaActor, @Body(zod(ApproveSchema)) body: ApproveBody): R {
    return this.ok(await this.settlements.approve(actor, body.ids));
  }

  @Get(':id')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({ summary: 'One settlement with its discounts and what can be done' })
  @ApiEnvelope(200, 'The settlement')
  async detail(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<SettlementDetail> {
    return this.ok(await this.settlements.detail(actor, id));
  }

  @Get(':id/statement')
  @RequirePermissions('discount-settlements:read')
  @ApiOperation({ summary: 'The settlement statement as an Excel workbook' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  async statement(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): R<WorkbookFile> {
    return this.ok(await this.exports.statement(actor, id));
  }

  @Post(':id/payment')
  @HttpCode(200)
  @RequirePermissions('discount-settlements:update')
  @ApiOperation({
    summary: 'Record the transfer the business team made (reference, value date, account): paid',
  })
  @ApiZodBody(PaymentSchema)
  @ApiEnvelope(200, 'The settlement')
  async recordPayment(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(PaymentSchema)) body: PaymentBody,
  ): R<SettlementDetail> {
    return this.ok(await this.settlements.recordPayment(actor, id, body), 'Payment recorded.');
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequireAnyPermission('discount-settlements:delete', 'discount-settlements:approve')
  @ApiOperation({
    summary: 'Void a settlement before it is paid: its discounts are due again',
  })
  @ApiZodBody(VoidSchema)
  @ApiEnvelope(200, 'The settlement')
  async void(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(VoidSchema)) body: VoidBody,
  ): R<SettlementDetail> {
    return this.ok(await this.settlements.void(actor, id, body), 'Settlement voided.');
  }
}
