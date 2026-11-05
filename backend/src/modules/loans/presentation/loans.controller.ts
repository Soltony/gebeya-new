import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { Public, RawResponse } from '#core/presentation/decorators/metadata.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import {
  BorrowerAccess,
  RequireAnyPermission,
} from '#modules/authorization/presentation/authorization.decorators.js';
import type { BorrowerContext } from '#modules/gebeya-core/application/borrower-context.js';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import { Borrower } from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  runHandler,
  runRawHandler,
  type FormUpload,
} from '#modules/gebeya-core/presentation/route-script.adapter.js';
import { BorrowerPortalUseCases } from '../application/borrower-portal.use-cases.js';
import {
  LOAN_HANDLERS,
  LOAN_JOBS,
  type LoanHandlers,
  type LoanJobs,
} from '../application/loan-handlers.port.js';

const LoanPageQuerySchema = z.object({
  view: z.string().max(40).optional(),
  itemId: z.string().max(64).optional(),
  step: z.string().max(40).optional(),
});

const ProviderQuerySchema = z.object({ providerId: z.string().min(1).max(64) });

const EligibilityCheckSchema = z.object({
  providerId: z.string().min(1).max(64),
  productId: z.string().min(1).max(64),
});

const UploadSchema = z.object({
  fields: z.record(z.string(), z.string()).optional(),
  files: z
    .array(
      z.object({
        field: z.string().max(64),
        fileName: z.string().max(260),
        mimeType: z.string().max(120),
        content: z.string(),
      }),
    )
    .max(5)
    .optional(),
});

/** The mini-app pages and loan actions of the signed-in borrower. */
@ApiTags('Borrower portal (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ version: '1' })
export class BorrowerLoansController extends BaseController {
  constructor(
    private readonly portal: BorrowerPortalUseCases,
    @Inject(LOAN_HANDLERS) private readonly handlers: LoanHandlers,
  ) {
    super();
  }

  @Get('borrower/dashboard')
  @ApiOperation({ summary: 'Dashboard: providers with active products, loan history, taxes' })
  @ApiEnvelope(200, '{ providers, loanHistory, taxConfigs, asOfDate }')
  async dashboard(@Borrower() borrower: BorrowerContext): Promise<ApiResult<unknown>> {
    return this.ok(await this.portal.dashboard(borrower.borrowerId));
  }

  @Get('borrower/loan-page')
  @ApiOperation({ summary: 'The /loan page: shop, item detail or the dashboard (with its data)' })
  @ApiEnvelope(200, '{ screen, hasActiveLoan, providers?, loanHistory?, taxConfigs?, asOfDate? }')
  async loanPage(
    @Borrower() borrower: BorrowerContext,
    @Query(zod(LoanPageQuerySchema)) query: z.infer<typeof LoanPageQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.portal.loanPage(borrower.borrowerId, query));
  }

  @Get('borrower/history')
  @ApiOperation({ summary: 'Loan history with repayable totals' })
  @ApiEnvelope(200, '{ loanHistory, providers, taxConfigs, asOfDate }')
  async history(@Borrower() borrower: BorrowerContext): Promise<ApiResult<unknown>> {
    return this.ok(await this.portal.history(borrower.borrowerId));
  }

  @Get('borrower/loans/:id')
  @ApiOperation({ summary: 'One of the borrower’s loans with its calculated repayment' })
  @ApiEnvelope(200, 'Loan details')
  async loanDetails(
    @Borrower() borrower: BorrowerContext,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.portal.loanDetails(borrower.borrowerId, id));
  }

  @Get('borrower/apply')
  @ApiOperation({ summary: 'The apply page: provider with active products and taxes' })
  @ApiEnvelope(200, '{ provider | null, taxConfigs }')
  async apply(
    @Query(zod(ProviderQuerySchema)) query: z.infer<typeof ProviderQuerySchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.portal.apply(query.providerId));
  }

  @Get('borrower/applications/:id')
  @ApiOperation({ summary: 'An application with its document checklist (document upload page)' })
  @ApiEnvelope(200, 'Application')
  async application(
    @Borrower() borrower: BorrowerContext,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return this.ok(await this.portal.uploadApplication(borrower, id));
  }

  @Post('borrower/eligibility/check')
  @HttpCode(200)
  @ApiOperation({ summary: 'Eligibility and limit for one product (the borrower of the session)' })
  @ApiZodBody(EligibilityCheckSchema)
  @ApiEnvelope(200, '{ isEligible, reason, score, maxLoanAmount }')
  async checkEligibility(
    @Borrower() borrower: BorrowerContext,
    @Body(zod(EligibilityCheckSchema)) body: z.infer<typeof EligibilityCheckSchema>,
  ): Promise<ApiResult<unknown>> {
    return this.ok(
      await this.portal.checkEligibility(borrower.borrowerId, body.providerId, body.productId),
    );
  }

  @Get('borrower/eligibility')
  @ApiOperation({
    summary: 'Score and per-product limits with a provider (fresh, for the apply step)',
  })
  @ApiEnvelope(200, '{ score, limits: [{ productId, productName, limit }] }')
  eligibility(
    @Req() req: Request,
    @Borrower() borrower: BorrowerContext,
  ): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.ussdEligibility, req, { id: borrower.borrowerId });
  }

  @Post('loans')
  @ApiOperation({
    summary: 'Take a loan (eligibility, ledger postings, schedule, disbursement request)',
  })
  @ApiEnvelope(201, 'The new loan with its disbursement transaction id')
  createLoan(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.createLoan, req, {});
  }

  @Post('external/disbursement')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Send the loan’s pending disbursement (account and amount as recorded) to the bank',
  })
  @ApiEnvelope(200, 'Upstream answer')
  externalDisbursement(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.externalDisbursement, req, {});
  }

  @Post('applications')
  @ApiOperation({ summary: 'Open a loan application' })
  @ApiEnvelope(201, 'The application')
  createApplication(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.createApplication, req, {});
  }

  @Post('applications/documents')
  @ApiOperation({ summary: 'Upload a required document (form fields + base64 file from the BFF)' })
  @ApiZodBody(UploadSchema)
  @ApiEnvelope(201, 'The uploaded document')
  uploadDocument(
    @Req() req: Request,
    @Body(zod(UploadSchema)) body: FormUpload,
  ): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.uploadApplicationDocument, req, {}, body);
  }

  @Post('applications/submit')
  @HttpCode(200)
  @ApiOperation({ summary: 'Submit an application for review' })
  @ApiEnvelope(200, 'The application')
  submitApplication(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.submitApplication, req, {});
  }
}

/** Staff: application review (approve = disburse) and the NPL status job. */
@ApiTags('Loans (staff)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ version: '1' })
export class LoansAdminController extends BaseController {
  constructor(
    @Inject(LOAN_HANDLERS) private readonly handlers: LoanHandlers,
    @Inject(LOAN_JOBS) private readonly jobs: LoanJobs,
  ) {
    super();
  }

  @Get('admin/applications')
  @RequireAnyPermission('applications:read')
  @ApiOperation({ summary: 'Applications awaiting review' })
  @ApiEnvelope(200, 'Applications with borrower names')
  applications(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.listApplicationsForReview, req, {});
  }

  @Put('admin/applications')
  @RequireAnyPermission('applications:update')
  @ApiOperation({ summary: 'Approve (disburse) or reject an application' })
  @ApiEnvelope(200, 'The reviewed application')
  review(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.reviewApplication, req, {});
  }

  @Post('npl/status-update')
  @HttpCode(200)
  @RequireAnyPermission('npl:update')
  @ApiOperation({ summary: 'Flag borrowers past their provider’s NPL threshold now' })
  @ApiEnvelope(200, '{ success, message, updatedCount }')
  async nplStatusUpdate(): Promise<ApiResult<unknown>> {
    return this.ok(await this.jobs.nplStatus());
  }
}

/**
 * The USSD channel (server to server, relayed by the BFF). Answers keep the
 * original shapes (no envelope). With USSD_API_TOKEN set, the gateway must
 * send it as `x-ussd-token`.
 */
@ApiTags('USSD')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ path: 'ussd', version: '1' })
export class UssdController {
  constructor(
    @Inject(LOAN_HANDLERS) private readonly handlers: LoanHandlers,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('borrowers')
  @ApiOperation({ summary: 'Borrower data by phone number' })
  findBorrower(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    this.authorize(req);
    return runRawHandler(this.handlers.ussdFindBorrower, req, res, {});
  }

  @Get('borrowers/:id/eligibility')
  @ApiOperation({ summary: 'Score and per-product limits with a provider' })
  eligibility(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ): Promise<unknown> {
    this.authorize(req);
    return runRawHandler(this.handlers.ussdEligibility, req, res, { id });
  }

  @Get('borrowers/:id/loans')
  @ApiOperation({ summary: 'The borrower’s loans with repayable totals' })
  loans(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ): Promise<unknown> {
    this.authorize(req);
    return runRawHandler(this.handlers.ussdLoans, req, res, { id });
  }

  @Get('borrowers/:id/transactions')
  @ApiOperation({ summary: 'Disbursements and repayments of the borrower' })
  transactions(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ): Promise<unknown> {
    this.authorize(req);
    return runRawHandler(this.handlers.ussdTransactions, req, res, { id });
  }

  private authorize(req: Request): void {
    const expected = this.config.gebeya.ussdApiToken;
    if (!expected) {
      // Borrower data by phone number: never open to anyone in production.
      if (this.config.app.env === 'production') throw gebeyaError(401, 'Not authorized');
      return;
    }
    const header = req.headers['x-ussd-token'];
    const given = Buffer.from(typeof header === 'string' ? header : '');
    const wanted = Buffer.from(expected);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      throw gebeyaError(401, 'Not authorized');
    }
  }
}
