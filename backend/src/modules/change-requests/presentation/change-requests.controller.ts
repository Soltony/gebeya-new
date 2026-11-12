import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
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
  AuthenticatedOnly,
  RequireAnyPermission,
  RequirePermissions,
} from '#modules/authorization/presentation/authorization.decorators.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { forbidden } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  Actor,
  Client,
  type ClientMeta,
} from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  ChangeRequestQueries,
  DecideChangeRequestUseCase,
  SubmitChangeRequestUseCase,
} from '../application/change-request.use-cases.js';

const SubmitSchema = z.object({
  entityType: z.string().min(1).max(100),
  entityId: z.string().optional(),
  changeType: z.enum(['CREATE', 'UPDATE', 'DELETE']),
  /** JSON string (created / original / updated). */
  payload: z.string(),
});

const DecisionSchema = z.object({
  approved: z.boolean(),
  rejectionReason: z.string().optional(),
});

/**
 * Gebeya maker–checker: the four approval inboxes, change details, generic
 * submission and the decision. Checkers holding `update` on ANY approval module
 * may decide (as in the original application).
 */
@ApiTags('Change requests (maker–checker)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'change-requests', version: '1' })
export class ChangeRequestsController extends BaseController {
  constructor(
    private readonly queries: ChangeRequestQueries,
    private readonly submitChange: SubmitChangeRequestUseCase,
    private readonly decide: DecideChangeRequestUseCase,
  ) {
    super();
  }

  @Get('general')
  @RequirePermissions('approvals:read')
  @ApiOperation({ summary: 'Pending provider, product, tax, scoring and settings changes' })
  @ApiEnvelope(200, 'Pending changes with entity and provider names')
  async general(): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.general());
  }

  @Get('general/:id')
  @RequirePermissions('approvals:read')
  @ApiEnvelope(200, 'Change detail (provider ids replaced by names)')
  async generalDetail(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.generalDetail(id));
  }

  @Get('reversals')
  @RequirePermissions('reversal-approval:read')
  @ApiEnvelope(200, 'Pending reversal and cancellation requests')
  async reversals(): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.reversals());
  }

  @Get('reversals/:id')
  @RequirePermissions('reversal-approval:read')
  @ApiEnvelope(200, 'Reversal request detail')
  async reversalDetail(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.reversalDetail(id));
  }

  @Get('payments')
  @RequirePermissions('payment-approvals:read')
  @ApiEnvelope(200, '{ data, total, page, pageSize, totalPages }')
  async payments(@Query('page') page?: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.payments(Math.max(1, Number.parseInt(page || '1', 10) || 1)));
  }

  @Get('merchants')
  @RequirePermissions('merchants-approvals:read')
  @ApiEnvelope(200, 'Pending merchant, item, discount and location changes')
  async merchants(): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.merchants());
  }

  @Get('merchants/:id')
  @RequirePermissions('merchants-approvals:read')
  @ApiEnvelope(200, 'Merchant change detail')
  async merchantDetail(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.merchantDetail(id));
  }

  @Get('mine/merchant-portal')
  @AuthenticatedOnly()
  @ApiOperation({ summary: "The caller's own item, discount and location changes (pending or rejected)" })
  @ApiEnvelope(200, 'Changes')
  async mine(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    return this.ok(await this.queries.mineForMerchantPortal(actor.id));
  }

  @Post()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Submit a change for approval (entity permission checked)' })
  @ApiZodBody(SubmitSchema)
  @ApiEnvelope(201, 'The pending change')
  async submit(
    @Actor() actor: GebeyaActor,
    @Body(zod(SubmitSchema)) body: z.infer<typeof SubmitSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.submitChange.execute(actor, body));
  }

  @Get(':id')
  @AuthenticatedOnly()
  @ApiEnvelope(200, 'The change with its maker and checker')
  async raw(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    const mayRead = (module: string) =>
      actor.can(module, 'read') ||
      actor.can(module, 'update') ||
      actor.isSuperAdmin ||
      actor.hasRole('Auditor');
    if (!mayRead('approvals')) throw forbidden('Forbidden');
    return this.ok(await this.queries.raw(id, mayRead));
  }

  @Post(':id/decision')
  @HttpCode(200)
  @RequireAnyPermission(
    'approvals:update',
    'reversal-approval:update',
    'merchants-approvals:update',
    'payment-approvals:update',
  )
  @ApiOperation({ summary: 'Approve (apply) or reject a pending change' })
  @ApiZodBody(DecisionSchema)
  @ApiEnvelope(200, '{ success: true }')
  async decision(
    @Actor() actor: GebeyaActor,
    @Client() client: ClientMeta,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(DecisionSchema)) body: z.infer<typeof DecisionSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.decide.execute(actor, { changeId: id, ...body }, client));
  }
}
