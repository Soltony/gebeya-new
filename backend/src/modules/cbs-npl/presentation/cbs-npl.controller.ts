import { Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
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
import { RequireAnyPermission } from '#modules/authorization/presentation/authorization.decorators.js';
import {
  runHandler,
  runRawHandler,
} from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { CBS_NPL_HANDLERS, type CbsNplHandlers } from '../application/cbs-npl.ports.js';

const READ = ['npl-collection:read', 'npl:read'];
const WRITE = ['npl-collection:create', 'npl-collection:update', 'npl:create', 'npl:update'];

/** Staff: the NPL collection screen (uploads, deletions, stale accounts, notifications). */
@ApiTags('NPL collection (CBS)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'cbs', version: '1' })
export class CbsNplController extends BaseController {
  constructor(@Inject(CBS_NPL_HANDLERS) private readonly handlers: CbsNplHandlers) {
    super();
  }

  @Get('npl/upload')
  @RequireAnyPermission(...READ)
  @ApiOperation({ summary: 'NPL list upload batches' })
  @ApiEnvelope(200, 'Upload batches with paging')
  uploads(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.uploads, req, {});
  }

  @Post('npl/upload')
  @HttpCode(200)
  @RequireAnyPermission(...WRITE)
  @ApiOperation({ summary: 'Push the NPL list to the CBS now' })
  @ApiEnvelope(200, 'Upload result')
  uploadNow(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.uploadNow, req, {});
  }

  @Get('npl/delete')
  @RequireAnyPermission(...READ)
  @ApiOperation({ summary: 'Deletions from the CBS NPL list' })
  @ApiEnvelope(200, 'Deletions with paging')
  deletions(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.deletions, req, {});
  }

  @Post('npl/delete')
  @HttpCode(200)
  @RequireAnyPermission(...WRITE, 'npl-collection:delete', 'npl:delete')
  @ApiOperation({ summary: 'Remove accounts from the CBS NPL list' })
  @ApiEnvelope(200, 'Deletion results')
  deleteAccounts(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.deleteAccounts, req, {});
  }

  @Get('npl/stale')
  @RequireAnyPermission(...READ)
  @ApiOperation({ summary: 'Accounts on the CBS list that are no longer NPL here' })
  @ApiEnvelope(200, 'Stale accounts')
  staleAccounts(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.staleAccounts, req, {});
  }

  @Get('notifications')
  @RequireAnyPermission(...READ)
  @ApiOperation({ summary: 'Credit notifications received from the CBS' })
  @ApiEnvelope(200, 'Notifications with paging')
  notifications(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.notifications, req, {});
  }

  @Post('notifications/:id/retry')
  @HttpCode(200)
  @RequireAnyPermission('npl-collection:update', 'npl:update')
  @ApiOperation({ summary: 'Retry collecting a credit notification' })
  @ApiEnvelope(200, 'Retry result')
  retryNotification(
    @Req() req: Request,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.retryNotification, req, { id });
  }
}

/**
 * The CBS's credit notification webhook (relayed by the BFF from
 * /api/cbs/notifications/credit). Authenticated by CBS_NPL_INBOUND_TOKEN inside
 * the handler, as before; the answer is relayed unchanged.
 */
@ApiTags('NPL collection (CBS)')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ path: 'cbs', version: '1' })
export class CbsWebhookController {
  constructor(@Inject(CBS_NPL_HANDLERS) private readonly handlers: CbsNplHandlers) {}

  @Post('notifications/credit')
  @ApiOperation({ summary: 'CBS credit notification for an NPL account' })
  credit(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    return runRawHandler(this.handlers.creditNotification, req, res, {});
  }
}
