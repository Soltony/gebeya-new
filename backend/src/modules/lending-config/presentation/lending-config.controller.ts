import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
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
import { entityPermissionCodes } from '#modules/gebeya-core/domain/entity-permissions.js';
import {
  Actor,
  Client,
  type ClientMeta,
} from '#modules/gebeya-core/presentation/actor.decorator.js';
import { LendingConfigUseCases } from '../application/lending-config.use-cases.js';

/** Product fields the settings screen may change directly (status toggles and the like). */
/** The status toggle is the only direct product write (the rest goes through approval). */
const ProductUpdateSchema = z.object({ status: z.enum(['Active', 'Disabled']) });
const AgreementSchema = z.object({ content: z.string().optional() });
const DisbursementControlSchema = z.object({ enabled: z.boolean() });

@ApiTags('Lending configuration')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'lending', version: '1' })
export class LendingConfigController extends BaseController {
  constructor(private readonly lending: LendingConfigUseCases) {
    super();
  }

  @Get('providers')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Loan providers with their products (scoped to the caller)' })
  @ApiEnvelope(200, 'Providers')
  async providers(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.providers(actor));
  }

  @Get('settings')
  @RequirePermissions('settings:read')
  @ApiOperation({ summary: 'Settings screen data: providers, products, uploads, terms, tax' })
  @ApiEnvelope(200, '{ providers, taxConfig }')
  async settings(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.settings(actor));
  }

  @Get('taxes')
  @RequirePermissions('tax:read')
  @ApiEnvelope(200, 'Tax configurations')
  async taxes(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.taxes(actor));
  }

  @Put('products/:id')
  @RequireAnyPermission(...entityPermissionCodes('LoanProduct', 'update'))
  @ApiOperation({ summary: 'Direct product update (status toggle from the settings screen)' })
  @ApiZodBody(ProductUpdateSchema)
  @ApiEnvelope(200, 'Updated product')
  async updateProduct(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(ProductUpdateSchema)) body: z.infer<typeof ProductUpdateSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.updateProduct(actor, id, body.status));
  }

  @Delete('products/:id/eligibility-filter')
  @RequireAnyPermission('settings:update', 'settings:delete')
  @ApiEnvelope(200, '{ message }')
  async deleteEligibilityFilter(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.deleteEligibilityFilter(actor, id));
  }

  @Get('products/:id/loan-cycle')
  @RequirePermissions('settings:read')
  @ApiEnvelope(200, 'Loan cycle configuration (or null)')
  async loanCycle(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.loanCycle(actor, id));
  }

  @Get('providers/:id/terms')
  @RequirePermissions('settings:read')
  @ApiEnvelope(200, 'Active terms and conditions (or null)')
  async terms(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.activeTerms(actor, id));
  }

  @Get('providers/:id/delivery-agreement')
  @RequirePermissions('settings:read')
  @ApiEnvelope(200, '{ template, content, pending }')
  async deliveryAgreement(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.deliveryAgreement(actor, id));
  }

  @Post('providers/:id/delivery-agreement')
  @RequireAnyPermission('settings:create', 'settings:update')
  @ApiOperation({ summary: 'Submit a new delivery agreement version for approval' })
  @ApiZodBody(AgreementSchema)
  @ApiEnvelope(201, '{ message, version, changeId }')
  async submitDeliveryAgreement(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(AgreementSchema)) body: z.infer<typeof AgreementSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(
      await this.lending.submitDeliveryAgreement(actor, { providerId: id, content: body.content }),
    );
  }

  @Get('disbursement-control')
  @RequirePermissions('settings:read')
  @ApiEnvelope(200, '{ enabled, updatedAt }')
  async disbursementControl(): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.disbursementControl());
  }

  @Put('disbursement-control')
  @RequirePermissions('settings:update')
  @ApiOperation({ summary: 'Switch all disbursements on or off (Super Admin)' })
  @ApiZodBody(DisbursementControlSchema)
  @ApiEnvelope(200, '{ enabled, updatedAt }')
  async setDisbursementControl(
    @Actor() actor: GebeyaActor,
    @Client() client: ClientMeta,
    @Body(zod(DisbursementControlSchema)) body: z.infer<typeof DisbursementControlSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.lending.setDisbursementControl(actor, body.enabled, client));
  }
}
