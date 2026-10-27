import { Controller, Get, HttpCode, Inject, Param, Post, Put, Req, Res } from '@nestjs/common';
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
import {
  BorrowerAccess,
  RequireAnyPermission,
} from '#modules/authorization/presentation/authorization.decorators.js';
import {
  runHandler,
  runRawHandler,
} from '#modules/gebeya-core/presentation/route-script.adapter.js';
import {
  REPAYMENT_HANDLERS,
  type RepaymentHandlers,
} from '../application/repayment-handlers.port.js';

const PENDING_READ = ['pending-payments:read', 'approvals:read', 'reversals:read'];
const PENDING_UPDATE = ['pending-payments:update', 'approvals:update', 'reversals:update'];
const REPAYMENTS_VIEW = ['manual-repayment:read', 'repayment-approvals:read'];

/** Borrower (mini app) payments through the NIB payment gateway. */
@ApiTags('Payments (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ path: 'payments', version: '1' })
export class BorrowerPaymentsController extends BaseController {
  constructor(@Inject(REPAYMENT_HANDLERS) private readonly handlers: RepaymentHandlers) {
    super();
  }

  @Post('initiate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Gateway payment intent for a loan repayment → { paymentToken, transactionId }' })
  @ApiEnvelope(200, '{ paymentToken, transactionId }')
  initiate(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.initiatePayment, req, {});
  }

  @Post('direct/initiate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Gateway payment intent paying a direct (non-BNPL) order in full' })
  @ApiEnvelope(200, '{ paymentToken, transactionId }')
  initiateDirect(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.directPaymentInitiate, req, {});
  }
}

/**
 * The payment gateway's callback (relayed by the BFF from /api/payment-callback
 * and the deprecated /api/direct-payment/callback). The answer is the
 * gateway-facing status and body, unwrapped.
 */
@ApiTags('Payments (gateway callback)')
@ApiStandardErrors()
@Public()
@RawResponse()
@Controller({ path: 'payments', version: '1' })
export class PaymentCallbackController {
  constructor(@Inject(REPAYMENT_HANDLERS) private readonly handlers: RepaymentHandlers) {}

  @Post('callback')
  @ApiOperation({ summary: 'Gateway confirmation of a BNPL repayment or direct order payment' })
  callback(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<unknown> {
    return runRawHandler(this.handlers.paymentCallback, req, res, {});
  }
}

/** Staff: pending gateway payments and the manual repayment (maker–checker) module. */
@ApiTags('Repayments')
@ApiAuth()
@ApiStandardErrors()
@Controller({ version: '1' })
export class RepaymentsController extends BaseController {
  constructor(@Inject(REPAYMENT_HANDLERS) private readonly handlers: RepaymentHandlers) {
    super();
  }

  @Get('pending-payments')
  @RequireAnyPermission(...PENDING_READ)
  @ApiOperation({ summary: 'Gateway payment intents awaiting confirmation (filters as before)' })
  @ApiEnvelope(200, 'Pending payments with paging')
  pendingPayments(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.pendingPayments, req, {});
  }

  @Post('pending-payments/resolve')
  @HttpCode(200)
  @RequireAnyPermission(...PENDING_UPDATE)
  @ApiOperation({ summary: 'Submit a pending payment for resolution with its FT reference (maker)' })
  @ApiEnvelope(200, 'The submitted change')
  resolvePendingPayment(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.resolvePendingPayment, req, {});
  }

  @Get('pending-payments/direct')
  @RequireAnyPermission(...PENDING_READ)
  @ApiOperation({ summary: 'Direct order payments awaiting confirmation' })
  @ApiEnvelope(200, 'Direct pending payments with paging')
  directPendingPayments(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.directPendingPayments, req, {});
  }

  @Post('pending-payments/direct/resolve')
  @HttpCode(200)
  @RequireAnyPermission(...PENDING_UPDATE)
  @ApiOperation({ summary: 'Submit a direct payment for resolution with its FT reference (maker)' })
  @ApiEnvelope(200, 'The submitted change')
  resolveDirectPendingPayment(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.resolveDirectPendingPayment, req, {});
  }

  @Get('manual-repayments')
  @RequireAnyPermission(...REPAYMENTS_VIEW)
  @ApiOperation({ summary: 'Manual repayments (filters, paging and status summary as before)' })
  @ApiEnvelope(200, '{ items, total, page, pageSize, summary }')
  listManualRepayments(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.listManualRepayments, req, {});
  }

  @Post('manual-repayments')
  @RequireAnyPermission('manual-repayment:create')
  @ApiOperation({ summary: 'Key in an off-channel repayment (maker); posts only on approval' })
  @ApiEnvelope(201, 'The recorded repayment')
  createManualRepayment(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.createManualRepayment, req, {});
  }

  @Get('manual-repayments/search')
  @RequireAnyPermission('manual-repayment:create', ...REPAYMENTS_VIEW)
  @ApiOperation({ summary: 'Find a borrower loan and its payable balance' })
  @ApiEnvelope(200, 'Matching loans with balances')
  searchManualRepaymentLoans(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.searchManualRepaymentLoans, req, {});
  }

  @Get('manual-repayments/config')
  @RequireAnyPermission('manual-repayment:create', ...REPAYMENTS_VIEW)
  @ApiOperation({ summary: 'Module policy (maker limit, receipts, notifications)' })
  @ApiEnvelope(200, '{ policy, canEdit }')
  manualRepaymentConfig(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.manualRepaymentConfig, req, {});
  }

  @Put('manual-repayments/config')
  @RequireAnyPermission('access-control:update')
  @ApiOperation({ summary: 'Change the module policy (System Admin)' })
  @ApiEnvelope(200, '{ policy }')
  updateManualRepaymentConfig(@Req() req: Request): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.updateManualRepaymentConfig, req, {});
  }

  @Get('manual-repayments/:id')
  @RequireAnyPermission(...REPAYMENTS_VIEW)
  @ApiOperation({ summary: 'A manual repayment with its audit trail' })
  @ApiEnvelope(200, 'Repayment detail')
  manualRepayment(
    @Req() req: Request,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.manualRepayment, req, { id });
  }

  @Post('manual-repayments/:id/decision')
  @HttpCode(200)
  @RequireAnyPermission('repayment-approvals:update', 'repayment-approvals:approve')
  @ApiOperation({ summary: 'Approve (post) or reject a manual repayment (checker)' })
  @ApiEnvelope(200, 'The decided repayment')
  decideManualRepayment(
    @Req() req: Request,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.decideManualRepayment, req, { id });
  }

  @Post('manual-repayments/:id/reversal')
  @HttpCode(200)
  @RequireAnyPermission(
    'manual-repayment:update',
    'manual-repayment:delete',
    'repayment-approvals:update',
    'repayment-approvals:approve',
  )
  @ApiOperation({ summary: 'Request (maker) or decide (checker) the reversal of a posted repayment' })
  @ApiEnvelope(200, 'The repayment after the reversal step')
  manualRepaymentReversal(
    @Req() req: Request,
    @Param('id', zod(EntityIdSchema)) id: string,
  ): Promise<ApiResult<unknown>> {
    return runHandler(this.handlers.manualRepaymentReversal, req, { id });
  }
}
