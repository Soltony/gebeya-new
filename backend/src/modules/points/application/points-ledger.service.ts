import { Inject, Injectable } from '@nestjs/common';
import {
  POINTS_STORE,
  type PointsLedger,
  type PointsStore,
  type PostEntry,
  type PostResult,
} from './points.ports.js';

/**
 * The wallet as other modules use it: every balance change is one ledger
 * entry, posted once per idempotency key. Earning modules (referrals) credit
 * pending points and release them; checkout reserves and redeems.
 */
@Injectable()
export class PointsLedgerService implements PointsLedger {
  constructor(@Inject(POINTS_STORE) private readonly store: PointsStore) {}

  async ensureWallet(customerId: string): Promise<void> {
    await this.store.ensureWallet(customerId);
  }

  post(entry: PostEntry): Promise<PostResult> {
    return this.store.post(entry);
  }
}
