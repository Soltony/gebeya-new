import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiStandardErrors } from '#core/presentation/decorators/api-docs.decorators.js';
import { Public, RawResponse } from '#core/presentation/decorators/metadata.decorators.js';
import { runRawHandler } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { NIB_PUSH_HANDLERS, type NibPushHandlers } from '../application/nib-push.ports.js';

/**
 * Endpoints the bank calls (relayed by the BFF from /api/nib-push/*): basic
 * auth is checked inside the handlers, as before; answers are relayed unchanged.
 */
@ApiTags('NIB USSD push')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ path: 'nib-push', version: '1' })
export class NibPushController {
  constructor(@Inject(NIB_PUSH_HANDLERS) private readonly handlers: NibPushHandlers) {}

  @Post('callback')
  @ApiOperation({ summary: 'The bank reports the result of a USSD push payment' })
  callback(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    return runRawHandler(this.handlers.callback, req, res, {});
  }

  @Get('public-key')
  @ApiOperation({ summary: 'Our public key, for the bank to encrypt callbacks' })
  publicKey(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    return runRawHandler(this.handlers.publicKey, req, res, {});
  }
}
