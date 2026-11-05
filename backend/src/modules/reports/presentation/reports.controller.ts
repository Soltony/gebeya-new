import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Principal } from '#core/application/security/principal.js';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { CurrentPrincipal } from '#core/presentation/decorators/current-principal.decorator.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import {
  AuthenticatedOnly,
  RequireAnyPermission,
} from '#modules/authorization/presentation/authorization.decorators.js';
import { runHandler } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import {
  ADMIN_OVERVIEW,
  REPORT_HANDLERS,
  type AdminOverviewQueries,
  type ReportHandlers,
} from '../application/report-handlers.port.js';

type R = Promise<ApiResult<unknown>>;

/** Staff reports (filters, paging and exports as before). */
@ApiTags('Reports')
@ApiAuth()
@ApiStandardErrors()
@RequireAnyPermission('reports:read')
@Controller({ path: 'reports', version: '1' })
export class ReportsController extends BaseController {
  constructor(
    @Inject(REPORT_HANDLERS) private readonly h: ReportHandlers,
    @Inject(ADMIN_OVERVIEW) private readonly overview: AdminOverviewQueries,
  ) {
    super();
  }

  @Get('providers')
  @ApiOperation({ summary: 'Providers the user may report on' })
  @ApiEnvelope(200, 'Providers')
  async providers(@CurrentPrincipal() principal: Principal): R {
    return this.ok(await this.overview.reportProviders(principal.userId));
  }

  @Get('aging-borrowers')
  @ApiOperation({ summary: 'Overdue borrowers by aging class' })
  @ApiEnvelope(200, 'Report rows')
  agingBorrowers(@Req() req: Request): R {
    return runHandler(this.h.agingBorrowers, req, {});
  }

  @Get('collections')
  @ApiOperation({ summary: 'Collections by provider and period' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  collections(@Req() req: Request): R {
    return runHandler(this.h.collections, req, {});
  }

  @Get('direct-payments')
  @ApiOperation({ summary: 'Direct order payments' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  directPayments(@Req() req: Request): R {
    return runHandler(this.h.directPayments, req, {});
  }

  @Get('export')
  @ApiOperation({ summary: 'The reports, or one of them, as an Excel workbook' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  exportWorkbook(@Req() req: Request): R {
    return runHandler(this.h.exportWorkbook, req, {});
  }

  @Get('income')
  @ApiOperation({ summary: 'Income by component' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  income(@Req() req: Request): R {
    return runHandler(this.h.income, req, {});
  }

  @Get('loans')
  @ApiOperation({ summary: 'The loan book' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  loans(@Req() req: Request): R {
    return runHandler(this.h.loans, req, {});
  }

  @Get('national-bank')
  @ApiOperation({ summary: 'The National Bank return' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  nationalBank(@Req() req: Request): R {
    return runHandler(this.h.nationalBank, req, {});
  }

  @Get('provider-summary')
  @ApiOperation({ summary: 'Per-provider summary' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  providerSummary(@Req() req: Request): R {
    return runHandler(this.h.providerSummary, req, {});
  }

  @Get('subscriptions')
  @ApiOperation({ summary: 'Borrower subscriptions' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  subscriptions(@Req() req: Request): R {
    return runHandler(this.h.subscriptions, req, {});
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Ledger transactions' })
  @ApiEnvelope(200, 'Report rows (or an export file)')
  transactions(@Req() req: Request): R {
    return runHandler(this.h.transactions, req, {});
  }
}

/** The admin dashboard and the admin layout's provider list. */
@ApiTags('Admin dashboard')
@ApiAuth()
@ApiStandardErrors()
@AuthenticatedOnly()
@Controller({ path: 'admin', version: '1' })
export class AdminOverviewController extends BaseController {
  constructor(@Inject(ADMIN_OVERVIEW) private readonly overview: AdminOverviewQueries) {
    super();
  }

  @Get('dashboard')
  // The Dashboard module: without it a user not tied to a provider (a merchant's
  // staff, say) would see the whole portfolio's figures.
  @RequireAnyPermission('dashboard:read')
  @ApiOperation({
    summary: 'Dashboard figures: overall and per provider (admins), or the user’s provider',
  })
  @ApiEnvelope(200, '{ providers, overallData, providerSpecificData }')
  async dashboard(@CurrentPrincipal() principal: Principal): R {
    return this.ok(await this.overview.dashboard(principal.userId));
  }

  @Get('providers')
  @ApiOperation({ summary: 'All providers (admin layout)' })
  @ApiEnvelope(200, 'Providers')
  async providers(): R {
    return this.ok(await this.overview.allProviders());
  }
}
