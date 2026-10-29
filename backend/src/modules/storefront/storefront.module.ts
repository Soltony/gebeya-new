import { Module } from '@nestjs/common';
import { AuthModule } from '#modules/auth/auth.module.js';
import { ShopperSessionService } from './application/shopper-session.service.js';
import { SHOPPER_OTP_STORE, STOREFRONT } from './application/storefront.ports.js';
import { KvShopperOtpStore } from './infrastructure/kv-shopper-otp.store.js';
import { ScriptStorefront } from './infrastructure/script-storefront.js';
import { ShopperAuthController } from './presentation/shopper-auth.controller.js';
import { StorefrontController } from './presentation/storefront.controller.js';

/**
 * The web shop (/store): public catalogue, phone sign-in by one-time code at
 * checkout, and direct orders paid on delivery — the Telegram Mini App's rules
 * on the WEB channel.
 */
@Module({
  imports: [AuthModule],
  controllers: [ShopperAuthController, StorefrontController],
  providers: [
    ShopperSessionService,
    { provide: SHOPPER_OTP_STORE, useClass: KvShopperOtpStore },
    { provide: STOREFRONT, useClass: ScriptStorefront },
  ],
})
export class StorefrontModule {}
