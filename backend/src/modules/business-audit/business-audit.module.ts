import { Controller, Get, Inject, Injectable, Module, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { AuthenticatedOnly } from '#modules/authorization/presentation/authorization.decorators.js';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { runHandler } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { auditLogsExportRoute } from './infrastructure/scripts/audit-logs-export.route.js';
import { auditLogsRoute } from './infrastructure/scripts/audit-logs.route.js';

const AUDIT_LOG_HANDLERS = Symbol('AuditLogHandlers');

@Injectable()
class ScriptAuditLogHandlers {
  readonly list: RouteHandler;
  readonly export: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('AuditLogs');
    this.list = auditLogsRoute(deps).GET;
    this.export = auditLogsExportRoute(deps).GET;
  }
}

/**
 * The Gebeya audit-log screen over both audit stores (the hash-chained trail
 * and the original AuditLog table). Access as before: the audit-logs read flag
 * or the Super Admin / Auditor role (checked in the handlers); only those two
 * roles see details, IP address and user agent. Served under `business-audit`
 * because AppCore's own audit API owns `/audit-logs`.
 */
@ApiTags('Audit logs')
@ApiAuth()
@ApiStandardErrors()
@AuthenticatedOnly()
@Controller({ path: 'business-audit/logs', version: '1' })
class AuditLogsController extends BaseController {
  constructor(@Inject(AUDIT_LOG_HANDLERS) private readonly h: ScriptAuditLogHandlers) {
    super();
  }

  @Get()
  @ApiOperation({
    summary: 'Audit events (?id= one event; ?meta=1 filter facets; filters, search, paging)',
  })
  @ApiEnvelope(200, '{ logs, totalPages, currentPage } | event | { actions, entities }')
  list(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.h.list, req, {});
  }

  @Get('export')
  @ApiOperation({ summary: 'The filtered audit events as a file' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  export(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.h.export, req, {});
  }
}

/** The audit-log screen of the original application. */
@Module({
  controllers: [AuditLogsController],
  providers: [{ provide: AUDIT_LOG_HANDLERS, useClass: ScriptAuditLogHandlers }],
})
export class BusinessAuditModule {}
