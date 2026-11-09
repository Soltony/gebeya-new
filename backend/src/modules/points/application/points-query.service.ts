import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { describePointsConfig } from '../domain/points-config.js';
import { describeRate, pointsValueCents } from '../domain/rate.js';
import { PointsConfigService } from './points-config.service.js';
import {
  POINTS_STORE,
  type PointsStore,
  type RedemptionMismatch,
  type ReservedMismatch,
  type TransactionListFilter,
  type WalletListFilter,
  type WalletMismatch,
} from './points.ports.js';

export interface ReconciliationReport {
  ranAt: Date;
  wallets: WalletMismatch[];
  redemptions: RedemptionMismatch[];
  reserved: ReservedMismatch[];
  ok: boolean;
}

/** What staff and customers read: balances, the ledger, liability and reconciliation. */
@Injectable()
export class PointsQueryService {
  constructor(
    @Inject(POINTS_STORE) private readonly store: PointsStore,
    private readonly config: PointsConfigService,
    private readonly audit: BusinessAudit,
  ) {}

  /** Totals across all wallets, valued at today's rate (the liability). */
  async overview() {
    const [totals, current, pendingChange] = await Promise.all([
      this.store.totals(),
      this.config.current(),
      this.config.hasPendingChange(),
    ]);
    const value = (points: number) => pointsValueCents(Math.max(0, points), current.config);
    return {
      totals,
      liability: {
        availableCents: value(totals.availablePoints),
        pendingCents: value(totals.pendingPoints),
        reservedCents: value(totals.reservedPoints),
      },
      config: {
        version: current.version,
        settings: current.config,
        description: describePointsConfig(current.config),
        approvedAt: current.createdAt,
        pendingChange,
      },
    };
  }

  wallets(filter: WalletListFilter) {
    return this.store.listWallets(filter);
  }

  transactions(filter: TransactionListFilter) {
    return this.store.listTransactions(filter);
  }

  configHistory() {
    return this.config.history();
  }

  /** The customer's own wallet and history (mini app). */
  async forCustomer(customerId: string, page = 1, pageSize = 30) {
    const [wallet, current, history] = await Promise.all([
      this.store.findWallet(customerId),
      this.config.current(),
      this.store.listTransactions({ customerId, page, pageSize }),
    ]);
    const balances = {
      pendingPoints: wallet?.pendingPoints ?? 0,
      availablePoints: wallet?.availablePoints ?? 0,
      reservedPoints: wallet?.reservedPoints ?? 0,
      totalEarned: wallet?.totalEarned ?? 0,
      totalRedeemed: wallet?.totalRedeemed ?? 0,
      totalReversed: wallet?.totalReversed ?? 0,
    };
    return {
      ...balances,
      availableValueCents: pointsValueCents(Math.max(0, balances.availablePoints), current.config),
      pendingValueCents: pointsValueCents(balances.pendingPoints, current.config),
      rateText: describeRate(current.config),
      redemptionEnabled: current.config.redemptionEnabled,
      minRedemptionPoints: current.config.minRedemptionPoints,
      history: {
        total: history.total,
        rows: history.rows.map((row) => ({
          reference: row.reference,
          type: row.type,
          points: row.points,
          sourceType: row.sourceType,
          sourceId: row.sourceType === 'ADJUSTMENT' ? null : row.sourceId,
          birrCents: row.birrCents,
          note: row.sourceType === 'ADJUSTMENT' ? null : row.note,
          createdAt: row.createdAt,
        })),
      },
    };
  }

  /**
   * Checks every wallet against its ledger, every redemption against the
   * points discounts on its order, and reserved points against open
   * redemptions. Every run is written to the audit trail.
   */
  async reconcile(actorId = 'system'): Promise<ReconciliationReport> {
    const [wallets, redemptions, reserved] = await Promise.all([
      this.store.walletMismatches(),
      this.store.redemptionMismatches(),
      this.store.reservedMismatches(),
    ]);
    const report: ReconciliationReport = {
      ranAt: new Date(),
      wallets,
      redemptions,
      reserved,
      ok: !wallets.length && !redemptions.length && !reserved.length,
    };
    await this.audit.log({
      actorId,
      action: report.ok ? 'POINTS_RECONCILIATION_OK' : 'POINTS_RECONCILIATION_MISMATCH',
      entity: 'PointsWallet',
      details: {
        wallets: wallets.length,
        redemptions: redemptions.length,
        reserved: reserved.length,
        sample: [...wallets.slice(0, 5), ...redemptions.slice(0, 5), ...reserved.slice(0, 5)],
      },
    });
    return report;
  }
}
