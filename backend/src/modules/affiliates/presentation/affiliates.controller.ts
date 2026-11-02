import { Controller, Get, HttpCode, Inject, Post, Put, Req } from '@nestjs/common';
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
import { runMethod } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import {
  AFFILIATE_HANDLERS,
  type AffiliateHandlers,
} from '../application/affiliate-handlers.port.js';

type R = Promise<ApiResult<unknown>>;

const READ = 'affiliates:read';
const CREATE = 'affiliates:create';
const UPDATE = 'affiliates:update';

/**
 * Staff: Affiliates (programs, affiliates, referrals, commissions, payouts,
 * points, the Affiliate Program account, reports). Every program, affiliate,
 * payout and account change goes through approval; pausing, suspending,
 * rejecting a referral and freezing the account are immediate (they only
 * reduce spending). Reviewing a customer's withdrawal also needs
 * `approvals:update`, checked by the handlers.
 */
@ApiTags('Affiliates')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'affiliates', version: '1' })
export class AffiliatesController extends BaseController {
  constructor(@Inject(AFFILIATE_HANDLERS) private readonly h: AffiliateHandlers) {
    super();
  }

  @Get()
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'Affiliates (?search, programId, status) with referrals and money' })
  @ApiEnvelope(200, '{ affiliates, pendingCreates }')
  list(@Req() req: Request): R {
    return runMethod(this.h.affiliates, 'GET', req, {});
  }

  @Post()
  @RequireAnyPermission(CREATE)
  @ApiOperation({ summary: 'Request a new affiliate (applied once a checker approves)' })
  @ApiEnvelope(201, '{ changeId }')
  create(@Req() req: Request): R {
    return runMethod(this.h.affiliates, 'POST', req, {});
  }

  @Put()
  @RequireAnyPermission(UPDATE)
  @ApiOperation({ summary: 'Request a change to an affiliate (applied once a checker approves)' })
  @ApiEnvelope(201, '{ changeId }')
  update(@Req() req: Request): R {
    return runMethod(this.h.affiliates, 'PUT', req, {});
  }

  @Post('status')
  @HttpCode(200)
  @RequireAnyPermission(UPDATE)
  @ApiOperation({ summary: 'Suspend an affiliate (immediate) or request its reactivation' })
  @ApiEnvelope(200, '{ success } or { changeId }')
  status(@Req() req: Request): R {
    return runMethod(this.h.affiliateStatus, 'POST', req, {});
  }

  @Get('options')
  @RequireAnyPermission(READ)
  @ApiOperation({
    summary: 'Providers, products, merchants, categories and programs for the forms',
  })
  @ApiEnvelope(200, '{ providers, products, merchants, categories, programs, pointValue }')
  options(@Req() req: Request): R {
    return runMethod(this.h.options, 'GET', req, {});
  }

  @Get('programs')
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'Programs with their current settings and plain-language summary' })
  @ApiEnvelope(200, '{ programs, pendingCreates }')
  programs(@Req() req: Request): R {
    return runMethod(this.h.programs, 'GET', req, {});
  }

  @Post('programs')
  @RequireAnyPermission(CREATE)
  @ApiOperation({ summary: 'Request a new program (applied once a checker approves)' })
  @ApiEnvelope(201, '{ changeId }')
  createProgram(@Req() req: Request): R {
    return runMethod(this.h.programs, 'POST', req, {});
  }

  @Put('programs')
  @RequireAnyPermission(UPDATE)
  @ApiOperation({
    summary: 'Request a change to a program (a new version once a checker approves)',
  })
  @ApiEnvelope(201, '{ changeId }')
  updateProgram(@Req() req: Request): R {
    return runMethod(this.h.programs, 'PUT', req, {});
  }

  @Post('programs/status')
  @HttpCode(200)
  @RequireAnyPermission(UPDATE)
  @ApiOperation({ summary: 'Pause a program (immediate) or request it to resume' })
  @ApiEnvelope(200, '{ success } or { changeId }')
  programStatus(@Req() req: Request): R {
    return runMethod(this.h.programStatus, 'POST', req, {});
  }

  @Get('referrals')
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'Referred customers (?programId, affiliateId, status, search, page)' })
  @ApiEnvelope(200, '{ total, page, pageSize, referrals }')
  referrals(@Req() req: Request): R {
    return runMethod(this.h.referrals, 'GET', req, {});
  }

  @Post('referrals')
  @HttpCode(200)
  @RequireAnyPermission(UPDATE)
  @ApiOperation({ summary: 'Reject a referral: everything it earned is taken back' })
  @ApiEnvelope(200, '{ success, takenBack }')
  rejectReferral(@Req() req: Request): R {
    return runMethod(this.h.referrals, 'POST', req, {});
  }

  @Get('commissions')
  @RequireAnyPermission(READ)
  @ApiOperation({
    summary: 'Commissions with totals per status (?status, programId, affiliateId, from, to, page)',
  })
  @ApiEnvelope(200, '{ total, page, pageSize, totals, commissions }')
  commissions(@Req() req: Request): R {
    return runMethod(this.h.commissions, 'GET', req, {});
  }

  @Get('payouts')
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'Payout batches and withdrawals (?programId, status, kind)' })
  @ApiEnvelope(200, '{ batches, waitingForReview }')
  payouts(@Req() req: Request): R {
    return runMethod(this.h.payouts, 'GET', req, {});
  }

  @Post('payouts')
  @HttpCode(200)
  @RequireAnyPermission(READ)
  @ApiOperation({
    summary:
      'Prepare, submit or cancel a batch; retry, confirm or release a payout; review a withdrawal',
  })
  @ApiEnvelope(200, 'The action result')
  payoutAction(@Req() req: Request): R {
    return runMethod(this.h.payouts, 'POST', req, {});
  }

  @Get('points')
  @RequireAnyPermission(READ)
  @ApiOperation({
    summary: 'Points settings, totals, pending requests and history (?search, type)',
  })
  @ApiEnvelope(
    200,
    '{ settings, settingsPending, pendingAdjustments, summary, wallet, transactions }',
  )
  points(@Req() req: Request): R {
    return runMethod(this.h.points, 'GET', req, {});
  }

  @Post('points')
  @RequireAnyPermission(UPDATE)
  @ApiOperation({ summary: 'Request a points adjustment or a points settings change' })
  @ApiEnvelope(201, '{ changeId }')
  pointsAction(@Req() req: Request): R {
    return runMethod(this.h.points, 'POST', req, {});
  }

  @Get('account')
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'The Affiliate Program account: balance, ledger and points transfers' })
  @ApiEnvelope(200, '{ account, settingsPending, pendingMovements, attention, entries, transfers }')
  account(@Req() req: Request): R {
    return runMethod(this.h.account, 'GET', req, {});
  }

  @Post('account')
  @HttpCode(200)
  @RequireAnyPermission(READ)
  @ApiOperation({
    summary:
      'Account settings, freeze, funding; review, retry, confirm or release a points transfer',
  })
  @ApiEnvelope(200, 'The action result')
  accountAction(@Req() req: Request): R {
    return runMethod(this.h.account, 'POST', req, {});
  }

  @Get('reports')
  @RequireAnyPermission(READ)
  @ApiOperation({ summary: 'Performance per program and affiliate (?programId, from, to)' })
  @ApiEnvelope(200, '{ programs, affiliates }')
  reports(@Req() req: Request): R {
    return runMethod(this.h.reports, 'GET', req, {});
  }
}

/** The signed-in borrower: the Earn page and the referral code box of the mini app. */
@ApiTags('Earn (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ version: '1' })
export class EarnController extends BaseController {
  constructor(@Inject(AFFILIATE_HANDLERS) private readonly h: AffiliateHandlers) {
    super();
  }

  @Get('earn')
  @ApiOperation({ summary: 'The Earn page (?entry=1: only whether to show the Earn link)' })
  @ApiEnvelope(200, 'EarnOverview or EarnEntry')
  earn(@Req() req: Request): R {
    return runMethod(this.h.earn, 'GET', req, {});
  }

  @Post('earn')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Get or change one’s code, withdraw, use points (shop, loan, withdrawal), confirm a points delivery',
  })
  @ApiEnvelope(200, 'The action result')
  earnAction(@Req() req: Request): R {
    return runMethod(this.h.earn, 'POST', req, {});
  }

  @Get('referral-code')
  @ApiOperation({ summary: 'Whether the customer can still enter a referral code' })
  @ApiEnvelope(200, '{ referred, affiliateName, canEnterCode }')
  referralStatus(@Req() req: Request): R {
    return runMethod(this.h.referralCode, 'GET', req, {});
  }

  @Post('referral-code')
  @HttpCode(200)
  @ApiOperation({ summary: 'Enter a referral code (once)' })
  @ApiEnvelope(200, '{ success, affiliateName }')
  applyReferralCode(@Req() req: Request): R {
    return runMethod(this.h.referralCode, 'POST', req, {});
  }
}
