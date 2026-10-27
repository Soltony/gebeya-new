import { Controller, Inject, Injectable, Module, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiStandardErrors } from '#core/presentation/decorators/api-docs.decorators.js';
import { Public, RawResponse } from '#core/presentation/decorators/metadata.decorators.js';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { runRawHandler } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { dataFixRepaymentRoute } from './infrastructure/scripts/data-fix-repayment.route.js';

const DATA_FIX_HANDLER = Symbol('DataFixRepaymentHandler');

@Injectable()
class ScriptDataFixHandler {
  readonly repayment: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    this.repayment = dataFixRepaymentRoute(scripts.create('DataFix')).POST;
  }
}

/**
 * Operator data fix (curl/Postman, relayed by the BFF): authenticated by the
 * x-data-fix-token header against DATA_FIX_TOKEN inside the handler, and
 * answering 404 while DATA_FIX_TOKEN is unset — as before.
 */
@ApiTags('Operations')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ path: 'admin/data-fixes', version: '1' })
class DataFixesController {
  constructor(@Inject(DATA_FIX_HANDLER) private readonly handlers: ScriptDataFixHandler) {}

  @Post('repayment')
  @ApiOperation({ summary: 'The July 2026 repayment data fix (dry run unless apply=true)' })
  repayment(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    return runRawHandler(this.handlers.repayment, req, res, {});
  }
}

/** One-off operator data fixes. */
@Module({
  controllers: [DataFixesController],
  providers: [{ provide: DATA_FIX_HANDLER, useClass: ScriptDataFixHandler }],
})
export class DataFixesModule {}
