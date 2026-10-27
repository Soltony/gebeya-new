import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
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
import {
  Actor,
  Client,
  type ClientMeta,
} from '#modules/gebeya-core/presentation/actor.decorator.js';
import { ScoringUseCases } from '../application/scoring.use-cases.js';

const ConfigSchema = z.object({
  providerId: z.string().min(1),
  name: z.string().min(1).max(200),
  columns: z.array(z.record(z.string(), z.unknown())),
});
const ConfigUpdateSchema = ConfigSchema.omit({ providerId: true });

const UploadSchema = z.object({
  configId: z.string().optional(),
  fileName: z.string().max(260).optional(),
  /** The browser-reported MIME type of the file (checked as before). */
  mimeType: z.string().optional(),
  /** The uploaded .xlsx, base64 (the BFF reads the multipart upload). */
  fileBase64: z.string().optional(),
  productFilter: z.boolean().optional(),
  productId: z.string().optional(),
});

const ViewQuerySchema = z.object({
  uploadId: z.string().min(1),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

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
  async customParameters(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.customParameters(id));
  }

  @Get('scoring/providers/:id/history')
  @RequireAnyPermission('scoring-engine:read', 'settings:read')
  @ApiEnvelope(200, 'Saved scoring configurations')
  async history(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.history(id));
  }

  @Delete('scoring/history/:id')
  @RequireAnyPermission('scoring-engine:update', 'scoring-engine:delete')
  @ApiEnvelope(200, '{ message }')
  async deleteHistory(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.deleteHistory(id));
  }

  @Get('data-provisioning/providers/:id/configs')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningConfig', 'read'))
  @ApiEnvelope(200, 'Data types with their uploads')
  async configs(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.configs(id));
  }

  @Post('data-provisioning/configs')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningConfig', 'create'))
  @ApiZodBody(ConfigSchema)
  @ApiEnvelope(201, 'Created data type')
  async createConfig(
    @Body(zod(ConfigSchema)) body: z.infer<typeof ConfigSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.createConfig(body));
  }

  @Put('data-provisioning/configs/:id')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningConfig', 'update'))
  @ApiZodBody(ConfigUpdateSchema)
  @ApiEnvelope(200, 'Updated data type')
  async updateConfig(
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(ConfigUpdateSchema)) body: z.infer<typeof ConfigUpdateSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.updateConfig(id, body));
  }

  @Delete('data-provisioning/configs/:id')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningConfig', 'delete'))
  @ApiEnvelope(200, '{ message }')
  async deleteConfig(@Param('id', zod(EntityIdSchema)) id: string): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.deleteConfig(id));
  }

  @Post('data-provisioning/uploads')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningUpload', 'create'))
  @ApiOperation({ summary: 'Upload provisioning data (optionally a product eligibility list)' })
  @ApiZodBody(UploadSchema)
  @ApiEnvelope(201, 'The upload record')
  async upload(
    @Actor() actor: GebeyaActor,
    @Client() client: ClientMeta,
    @Body(zod(UploadSchema)) body: z.infer<typeof UploadSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(
      await this.scoring.upload(
        actor,
        {
          configId: body.configId,
          fileName: body.fileName,
          mimeType: body.mimeType,
          content: body.fileBase64 ? Buffer.from(body.fileBase64, 'base64') : undefined,
          productFilter: body.productFilter,
          productId: body.productId,
        },
        client,
      ),
    );
  }

  @Delete('data-provisioning/uploads/:id')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningUpload', 'delete'))
  @ApiEnvelope(200, '{ message }')
  async deleteUpload(
    @Actor() actor: GebeyaActor,
    @Client() client: ClientMeta,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.deleteUpload(actor, id, client));
  }

  @Get('data-provisioning/uploads/view')
  @RequireAnyPermission(...entityPermissionCodes('DataProvisioningUpload', 'read'))
  @ApiEnvelope(200, '{ data, page, limit, totalRows, totalPages }')
  async view(
    @Query(zod(ViewQuerySchema)) query: z.infer<typeof ViewQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.scoring.viewUpload(query.uploadId, query.page, query.limit));
  }
}
