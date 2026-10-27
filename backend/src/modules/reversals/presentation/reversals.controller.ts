import { Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { RequireAnyPermission } from '#modules/authorization/presentation/authorization.decorators.js';
import { runHandler } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { REVERSAL_HANDLERS, type ReversalHandlers } from '../application/reversal-handlers.port.js';

/** Staff: the reversal screen and reversal / cancellation requests (maker). */
@ApiTags('Reversals')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'reversals', version: '1' })
export class ReversalsController extends BaseController {
  constructor(@Inject(REVERSAL_HANDLERS) private readonly handlers: ReversalHandlers) {
    super();
  }

  @Get()
  @RequireAnyPermission('reversals:read', 'approvals:read', 'reversal-approval:read')
  @ApiOperation({ summary: 'Failed disbursements and posted loans with their reversal state' })
  @ApiEnvelope(200, 'Reversal candidates with paging')
  list(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.list, req, {});
  }

  @Post('reverse')
  @HttpCode(200)
  @RequireAnyPermission('reversals:update', 'approvals:update', 'reversal-approval:update')
  @ApiOperation({ summary: 'Request the reversal of a loan (applied once a checker approves)' })
  @ApiEnvelope(200, 'The submitted change')
  reverse(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.requestReversal, req, {});
  }

  @Post('cancel')
  @HttpCode(200)
  @RequireAnyPermission('reversals:update', 'approvals:update', 'reversal-approval:update')
  @ApiOperation({ summary: 'Request the cancellation of a loan or failed disbursement' })
  @ApiEnvelope(200, 'The submitted change')
  cancel(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.requestCancellation, req, {});
  }
}
