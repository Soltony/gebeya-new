import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { decodeBase64 } from '#core/domain/uploads.js';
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
import { forbidden } from '#modules/gebeya-core/application/gebeya-error.js';
import { entityPermissionCodes } from '#modules/gebeya-core/domain/entity-permissions.js';
import { Actor } from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  BranchUseCases,
  DistrictUseCases,
  StockLocationUseCases,
} from '../application/organization.use-cases.js';

const DistrictSchema = z.object({ name: z.string().optional(), status: z.string().optional() });
const BranchSchema = z.object({
  name: z.string().optional(),
  districtId: z.string().optional(),
  status: z.string().optional(),
});
const BulkSchema = z.object({
  districtId: z.string().optional(),
  /** The uploaded .xlsx, base64 (the BFF reads the multipart upload). */
  fileBase64: z.string().optional(),
  fileName: z.string().optional(),
});
const LocationSchema = z.object({
  name: z.string().optional(),
  address: z.string().nullish(),
  contactInfo: z.string().nullish(),
  branchId: z.string().nullish(),
  status: z.string().optional(),
});

/** Branch-scoped users never manage districts or branches (original middleware rule). */
function assertNotBranchScoped(actor: GebeyaActor): void {
  if (actor.branchId) throw forbidden('Forbidden');
}

@ApiTags('Districts & branches')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'districts', version: '1' })
export class DistrictsController extends BaseController {
  constructor(
    private readonly districts: DistrictUseCases,
    private readonly branches: BranchUseCases,
  ) {
    super();
  }

  @Get()
  @RequirePermissions('branch:read')
  @ApiOperation({ summary: 'Districts with their branch counts' })
  @ApiEnvelope(200, 'Districts')
  async list(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.districts.list());
  }

  @Post()
  @RequirePermissions('branch:create')
  @ApiZodBody(DistrictSchema)
  @ApiEnvelope(201, 'Created district')
  async create(
    @Actor() actor: GebeyaActor,
    @Body(zod(DistrictSchema)) body: z.infer<typeof DistrictSchema>,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.districts.create(actor, body));
  }

  // Static "branches" routes are declared before ":id" so they are never taken for an id.

  @Get('branches')
  @RequirePermissions('branch:read')
  @ApiEnvelope(200, 'Branches (optionally of one district)')
  async listBranches(
    @Actor() actor: GebeyaActor,
    @Query('districtId') districtId?: string,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.branches.list(districtId || undefined));
  }

  @Post('branches')
  @RequirePermissions('branch:create')
  @ApiZodBody(BranchSchema)
  @ApiEnvelope(201, 'Created branch')
  async createBranch(
    @Actor() actor: GebeyaActor,
    @Body(zod(BranchSchema)) body: z.infer<typeof BranchSchema>,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.branches.create(actor, body));
  }

  @Post('branches/bulk')
  @RequirePermissions('branch:create')
  @ApiOperation({ summary: 'Create branches from an Excel sheet (name, status)' })
  @ApiZodBody(BulkSchema)
  @ApiEnvelope(201, '{ created, skipped, total }')
  async bulk(
    @Actor() actor: GebeyaActor,
    @Body(zod(BulkSchema)) body: z.infer<typeof BulkSchema>,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(
      await this.branches.bulkCreate(actor, {
        districtId: body.districtId,
        file: body.fileBase64 ? (decodeBase64(body.fileBase64) ?? Buffer.alloc(0)) : undefined,
        fileName: body.fileName,
      }),
    );
  }

  @Put('branches/:id')
  @RequirePermissions('branch:update')
  @ApiZodBody(BranchSchema)
  @ApiEnvelope(200, 'Updated branch')
  async updateBranch(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(BranchSchema)) body: z.infer<typeof BranchSchema>,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.branches.update(actor, id, body));
  }

  @Delete('branches/:id')
  @RequirePermissions('branch:delete')
  @ApiEnvelope(200, 'Deleted')
  async deleteBranch(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.branches.remove(actor, id));
  }

  @Put(':id')
  @RequirePermissions('branch:update')
  @ApiZodBody(DistrictSchema)
  @ApiEnvelope(200, 'Updated district')
  async update(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(DistrictSchema)) body: z.infer<typeof DistrictSchema>,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.districts.update(actor, id, body));
  }

  @Delete(':id')
  @RequirePermissions('branch:delete')
  @ApiEnvelope(200, 'Deleted')
  async remove(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    assertNotBranchScoped(actor);
    return this.ok(await this.districts.remove(actor, id));
  }
}

@ApiTags('Stock locations')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'stock-locations', version: '1' })
export class StockLocationsController extends BaseController {
  constructor(private readonly locations: StockLocationUseCases) {
    super();
  }

  @Get()
  @RequireAnyPermission(...entityPermissionCodes('StockLocation', 'read'))
  @ApiEnvelope(200, 'Stock locations (merchant users: their own)')
  async list(@Actor() actor: GebeyaActor): Promise<ApiResult<unknown>> {
    return this.ok(await this.locations.list(actor));
  }

  @Post()
  @RequireAnyPermission(...entityPermissionCodes('StockLocation', 'create'))
  @ApiOperation({ summary: 'Request a new location (maker–checker)' })
  @ApiZodBody(LocationSchema)
  @ApiEnvelope(201, 'The pending change')
  async create(
    @Actor() actor: GebeyaActor,
    @Body(zod(LocationSchema)) body: z.infer<typeof LocationSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.locations.requestCreate(actor, body));
  }

  @Put(':id')
  @RequireAnyPermission(...entityPermissionCodes('StockLocation', 'update'))
  @ApiZodBody(LocationSchema)
  @ApiEnvelope(200, 'The pending change')
  async update(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
    @Body(zod(LocationSchema)) body: z.infer<typeof LocationSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.locations.requestUpdate(actor, id, body));
  }

  @Delete(':id')
  @RequireAnyPermission(...entityPermissionCodes('StockLocation', 'delete'))
  @ApiEnvelope(200, 'The pending change')
  async remove(
    @Actor() actor: GebeyaActor,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.locations.requestDelete(actor, id));
  }
}
