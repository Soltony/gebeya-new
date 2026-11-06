import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import {
  CHANGE_HANDLERS,
  type ChangeHandlerRegistry,
} from '#modules/change-requests/application/change-request.ports.js';
import { PointsModule } from '#modules/points/points.module.js';
import { ReferralsModule } from '#modules/referrals/referrals.module.js';
import { MARKETPLACE_HANDLERS } from './application/marketplace-handlers.port.js';
import { MerchantChangeHandler } from './infrastructure/merchant.change-handler.js';
import { ScriptMarketplaceHandlers } from './infrastructure/script-marketplace.handlers.js';
import {
  ItemImagesController,
  MarketplaceAdminController,
  ShopController,
} from './presentation/marketplace.controller.js';

/**
 * Marketplace: merchants, catalogue (items, variants, option groups, discount
 * rules, stock), orders (BNPL and direct) with delivery confirmation, the
 * merchant portal and dashboard. Catalogue changes are maker–checker.
 */
@Module({
  // Checkout attaches referral codes to orders (CHECKOUT_REFERRALS) and takes
  // loyalty points as the last discount (CHECKOUT_POINTS).
  imports: [ReferralsModule, PointsModule],
  controllers: [MarketplaceAdminController, ShopController, ItemImagesController],
  providers: [
    { provide: MARKETPLACE_HANDLERS, useClass: ScriptMarketplaceHandlers },
    MerchantChangeHandler,
  ],
})
export class MarketplaceModule implements OnModuleInit {
  constructor(
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly merchantChanges: MerchantChangeHandler,
  ) {}

  onModuleInit(): void {
    this.handlers.register(this.merchantChanges);
  }
}
