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
  RequireAnyPermission,
  RequirePermissions,
} from '#modules/authorization/presentation/authorization.decorators.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { entityPermissionCodes } from '#modules/gebeya-core/domain/entity-permissions.js';
import { Actor } from '#modules/gebeya-core/presentation/actor.decorator.js';
import { ScoringUseCases } from '../application/scoring.use-cases.js';

const ViewQuerySchema = z.object({
  uploadId: z.string().min(1),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

const DecisionQuerySchema = z.object({
  /** Phone number (2519… or 09…) or account number of the borrower. */
  borrower: z.string().trim().max(30).optional(),
  productId: z.string().trim().max(100).optional(),
  outcome: z.enum(['approved', 'declined']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const SimulateSchema = z.object({
  /** The draft parameters (name, weight, rules) as the editor holds them. */
  parameters: z.array(z.record(z.string(), z.unknown())).max(100),
  /** Sample values, by parameter name. */
  values: z.record(z.string(), z.unknown()),
});

/**
 * Credit score engine screen. Data types, uploads and scoring rules change
 * only through the change requests (maker–checker), and configuration history
 * is never deleted: a configuration can be in effect for products.
 */
@ApiTags('Credit scoring & data provisioning')
@ApiAuth()
@ApiStandardErrors()
@Controller({ version: '1' })
export class ScoringController extends BaseController {
  constructor(private readonly scoring: ScoringUseCases) {
    super();
  }

  @Get('scoring/engine')
  @RequirePermissions('scoring-engine:read')
  @ApiOperation({ summary: 'Credit score engine screen: providers, data types, parameters' })
  @ApiEnvelope(200, '{ providers, scoringParameters }')
  async engine(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.engine(actor));
  }

  @Get('scoring/providers/:id/custom-parameters')
  @RequireAnyPermission('scoring-engine:read', 'settings:read')
  @ApiEnvelope(200, 'Parameters the scoring rules can use')
  async customParameters(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.customParameters(actor, id));
  }

  @Get('scoring/providers/:id/history')
  @RequireAnyPermission('scoring-engine:read', 'settings:read')
  @ApiEnvelope(200, 'Saved scoring configurations (version, maker, checker, products in effect)')
  async history(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.history(actor, id));
  }

  @Get('scoring/providers/:id/status')
  @RequireAnyPermission('scoring-engine:read', 'settings:read')
  @ApiOperation({ summary: 'The current rules and the scoring change awaiting approval' })
  @ApiEnvelope(200, '{ parameters, pending }')
  async status(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.status(actor, id));
  }

  @Post('scoring/providers/:id/simulate')
  @HttpCode(200)
  @RequirePermissions('scoring-engine:read')
  @ApiOperation({ summary: 'Score sample values with draft rules (the evaluator eligibility uses)' })
  @ApiZodBody(SimulateSchema)
  @ApiEnvelope(200, '{ score, maxScore, breakdown }')
  simulate(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(SimulateSchema)) body: z.infer<typeof SimulateSchema>,
  ): ApiResult<unknown> {
    return this.ok(this.scoring.simulate(actor, id, body));
  }

  @Get('scoring/providers/:id/decisions')
  @RequirePermissions('scoring-engine:read')
  @ApiOperation({
    summary: 'Credit decisions of loan requests: score, breakdown, limit (audit-logged)',
  })
  @ApiEnvelope(200, '{ items, total, page, totalPages }')
  async decisions(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Query(zod(DecisionQuerySchema)) query: z.infer<typeof DecisionQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.decisions(actor, id, query));
  }

  @Get('data-provisioning/providers/:id/configs')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningConfig', 'read'))
  @ApiEnvelope(200, 'Data types with their uploads')
  async configs(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.configs(actor, id));
  }

  @Get('data-provisioning/uploads/view')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningUpload', 'read'))
  @ApiEnvelope(200, '{ data, page, limit, totalRows, totalPages }')
  async view(
    @Actor() actor: GebeyaActor,
    @Query(zod(ViewQuerySchema)) query: z.infer<typeof ViewQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.viewUpload(actor, query.uploadId, query.page, query.limit));
  }
}
