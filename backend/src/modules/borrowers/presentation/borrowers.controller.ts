import { Controller, Get, HttpCode, Inject, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import {
  BorrowerAccess,
  RequireAnyPermission,
} from '#modules/authorization/presentation/authorization.decorators.js';
import { runHandler } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { BORROWER_HANDLERS, type BorrowerHandlers } from '../application/borrower-handlers.port.js';

/** The signed-in borrower's bank accounts and terms acceptance (mini app). */
@ApiTags('Borrower accounts (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ path: 'borrower', version: '1' })
export class BorrowerAccountsController extends BaseController {
  constructor(@Inject(BORROWER_HANDLERS) private readonly handlers: BorrowerHandlers) {
    super();
  }

  @Post('loan-accounts')
  @HttpCode(200)
  @ApiOperation({ summary: 'The borrower’s accounts at the bank (core banking lookup by phone)' })
  @ApiEnvelope(200, 'Upstream answer: { status, details: [...] }')
  loanAccounts(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.loanAccounts, req, {});
  }

  @Get('phone-accounts')
  @ApiOperation({ summary: 'Accounts linked to the borrower’s phone number' })
  @ApiEnvelope(200, 'Linked accounts')
  phoneAccounts(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.listPhoneAccounts, req, {});
  }

  @Post('phone-accounts')
  @HttpCode(200)
  @ApiOperation({ summary: 'Link an account (optionally making it the active one)' })
  @ApiEnvelope(200, 'The linked account')
  linkPhoneAccount(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.linkPhoneAccount, req, {});
  }

  @Patch('phone-accounts')
  @ApiOperation({ summary: 'Select the active account' })
  @ApiEnvelope(200, 'The active account')
  activatePhoneAccount(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.activatePhoneAccount, req, {});
  }

  @Post('phone-accounts/fetch-customer')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Fetch customer info, then the statement figures in the background (provisioned as ExternalCustomerInfo for scoring)',
  })
  @ApiEnvelope(
    200,
    '{ ok, saved | reused | stale, provisionedDataId, changed, pending, customerInfoFetchedAt, figuresComputedAt } (202 while the customer info is still being fetched)',
  )
  fetchCustomer(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.fetchCustomer, req, {});
  }

  @Post('phone-accounts/fetch-statement')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Refresh the account’s statement figures for scoring (waits for the statement)',
  })
  @ApiEnvelope(200, '{ ok, fresh | saved, figures }')
  fetchStatement(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.fetchStatement, req, {});
  }

  @Get('phone-accounts/data-status')
  @ApiOperation({
    summary: 'Whether customer data is still being fetched (waits up to 20 s for it to land)',
  })
  @ApiEnvelope(200, '{ busy, customerInfoFetchedAt, figuresComputedAt }')
  dataStatus(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.dataStatus, req, {});
  }

  @Get('agreements')
  @ApiOperation({ summary: 'Whether the borrower accepted the provider’s current terms' })
  @ApiEnvelope(200, '{ hasAgreed, terms }')
  agreementStatus(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.agreementStatus, req, {});
  }

  @Post('agreements')
  @ApiOperation({ summary: 'Record acceptance of the provider’s terms' })
  @ApiEnvelope(201, 'The agreement')
  acceptAgreement(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.acceptAgreement, req, {});
  }
}

/** Staff: borrowers flagged NPL and the sample borrower data workbook. */
@ApiTags('Borrowers (staff)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ version: '1' })
export class BorrowersAdminController extends BaseController {
  constructor(@Inject(BORROWER_HANDLERS) private readonly handlers: BorrowerHandlers) {
    super();
  }

  @Get('npl-borrowers')
  @RequireAnyPermission('npl:read')
  @ApiOperation({ summary: 'Borrowers flagged NPL with their unpaid loans' })
  @ApiEnvelope(200, 'NPL borrowers')
  nplBorrowers(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.nplBorrowers, req, {});
  }

  @Get('borrowers/export')
  @RequireAnyPermission('reports:read')
  @ApiOperation({ summary: 'Sample borrower data workbook (data export page)' })
  @ApiEnvelope(200, '{ filename, contentType, content (base64), size }')
  sampleExport(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.sampleExport, req, {});
  }
}

/** Staff (Scoring Engine): how customer data is fetched, statement parameters, saved figures. */
@ApiTags('Credit scoring & data provisioning')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'scoring', version: '1' })
export class CustomerDataAdminController extends BaseController {
  constructor(@Inject(BORROWER_HANDLERS) private readonly handlers: BorrowerHandlers) {
    super();
  }

  @Get('data-fetch-settings')
  @RequireAnyPermission('scoring-engine:read')
  @ApiOperation({ summary: 'How customer info and statements are fetched for scoring' })
  @ApiEnvelope(200, '{ settings, limits }')
  dataFetchSettings(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.dataFetchSettings, req, {});
  }

  @Put('data-fetch-settings')
  @RequireAnyPermission('scoring-engine:update')
  @ApiOperation({ summary: 'Change how customer data is fetched (saved directly, audit-logged)' })
  @ApiEnvelope(200, '{ settings }')
  saveDataFetchSettings(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.saveDataFetchSettings, req, {});
  }

  @Get('statement-figures')
  @RequireAnyPermission('scoring-engine:create', 'scoring-engine:update')
  @ApiOperation({
    summary: 'Saved statement figures of an account or a phone number (audit-logged)',
  })
  @ApiEnvelope(200, '{ query, results, withoutBalances }')
  statementFigures(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.statementFigures, req, {});
  }

  @Get('statement-parameters')
  @RequireAnyPermission('scoring-engine:read')
  @ApiOperation({ summary: 'Statement parameters, with the changes awaiting approval' })
  @ApiEnvelope(200, '{ parameters, pending }')
  statementParameters(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.statementParameters, req, {});
  }

  @Post('statement-parameters/preview')
  @HttpCode(200)
  @RequireAnyPermission('scoring-engine:create', 'scoring-engine:update')
  @ApiOperation({
    summary: 'Try a statement parameter on one account’s statement (audit-logged)',
  })
  @ApiEnvelope(200, '{ ok, field, value, months, matchedCount, sample }')
  previewStatementParameter(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.previewStatementParameter, req, {});
  }
}
