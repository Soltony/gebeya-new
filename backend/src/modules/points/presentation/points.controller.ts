import { Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import {
  BorrowerAccess,
  RequirePermissions,
} from '#modules/authorization/presentation/authorization.decorators.js';
import type { BorrowerContext } from '#modules/gebeya-core/application/borrower-context.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { Actor, Borrower } from '#modules/gebeya-core/presentation/actor.decorator.js';
import { AdjustmentService } from '../application/adjustment.service.js';
import { PointsConfigService } from '../application/points-config.service.js';
import { PointsQueryService } from '../application/points-query.service.js';
import {
  AdjustmentSchema,
  ConfigChangeSchema,
  HistoryQuery,
  TransactionListQuery,
  WalletListQuery,
  type AdjustmentBody,
  type ConfigChangeBody,
  type HistoryQueryDto,
  type TransactionListQueryDto,
  type WalletListQueryDto,
} from './points.schemas.js';

type R<T = unknown> = Promise<ApiResult<T>>;

/**
 * Staff side of Points & Rewards: the liability, wallets, the ledger, the
 * exchange rate and redemption policy, and manual adjustments (both changed
 * through Approvals). Needs the `points` permission flags.
 */
@ApiTags('Points & Rewards (staff)')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'points', version: '1' })
export class PointsAdminController extends BaseController {
  constructor(
    private readonly query: PointsQueryService,
    private readonly config: PointsConfigService,
    private readonly adjustments: AdjustmentService,
  ) {
    super();
  }

  @Get('overview')
  @RequirePermissions('points:read')
  @ApiOperation({
    summary: 'Points outstanding and their value (the liability), and the settings in force',
  })
  @ApiEnvelope(200, '{ totals, liability, config }')
  async overview(): R {
    return this.ok(await this.query.overview());
  }

  @Get('config/history')
  @RequirePermissions('points:read')
  @ApiOperation({ summary: 'Every approved version of the exchange rate and redemption policy' })
  @ApiEnvelope(200, 'ConfigVersionRecord[]')
  async configHistory(): R {
    return this.ok(await this.query.configHistory());
  }

  @Put('config')
  @RequirePermissions('points:update')
  @ApiOperation({ summary: 'Submit a new exchange rate and redemption policy for approval' })
  @ApiZodBody(ConfigChangeSchema)
  @ApiEnvelope(200, '{ id, summary }')
  async submitConfig(
    @Actor() actor: GebeyaActor,
    @Body(zod(ConfigChangeSchema)) body: ConfigChangeBody,
  ): R {
    return this.ok(await this.config.submitChange(actor, body), 'Sent for approval');
  }

  @Get('wallets')
  @RequirePermissions('points:read')
  @ApiOperation({ summary: 'Wallets (?search=phone&page=&pageSize=)' })
  @ApiEnvelope(200, '{ rows, total }')
  async wallets(@Query(zod(WalletListQuery)) query: WalletListQueryDto): R {
    return this.ok(await this.query.wallets(query));
  }

  @Get('transactions')
  @RequirePermissions('points:read')
  @ApiOperation({ summary: 'The ledger (?customerId=&type=&search=&page=&pageSize=)' })
  @ApiEnvelope(200, '{ rows, total }')
  async transactions(@Query(zod(TransactionListQuery)) query: TransactionListQueryDto): R {
    return this.ok(await this.query.transactions(query));
  }

  @Post('adjustments')
  @RequirePermissions('points:update')
  @ApiOperation({ summary: 'Submit a manual adjustment for approval' })
  @ApiZodBody(AdjustmentSchema)
  @ApiEnvelope(201, '{ id }')
  async submitAdjustment(
    @Actor() actor: GebeyaActor,
    @Body(zod(AdjustmentSchema)) body: AdjustmentBody,
  ): R {
    return this.ok(await this.adjustments.submit(actor, body), 'Sent for approval');
  }

  @Post('reconciliation')
  @HttpCode(200)
  @RequirePermissions('points:read')
  @ApiOperation({
    summary: 'Check every wallet against its ledger and every redemption against its order',
  })
  @ApiEnvelope(200, 'ReconciliationReport')
  async reconcile(@Actor() actor: GebeyaActor): R {
    return this.ok(await this.query.reconcile(actor.id));
  }
}

/** The signed-in customer's own points wallet (mini app). */
@ApiTags('Points & Rewards (mini app)')
@ApiAuth()
@ApiStandardErrors()
@BorrowerAccess()
@Controller({ path: 'points', version: '1' })
export class PointsCustomerController extends BaseController {
  constructor(private readonly query: PointsQueryService) {
    super();
  }

  @Get('me')
  @ApiOperation({
    summary: 'My points: available, pending, reserved, their Birr value and my history',
  })
  @ApiEnvelope(200, 'Wallet summary with history')
  async me(
    @Borrower() borrower: BorrowerContext,
    @Query(zod(HistoryQuery)) query: HistoryQueryDto,
  ): R {
    return this.ok(await this.query.forCustomer(borrower.borrowerId, query.page, query.pageSize));
  }
}
