import { Module } from '@nestjs/common';
import { PointsModule } from '#modules/points/points.module.js';
import { ReferralsModule } from '#modules/referrals/referrals.module.js';
import { TELEGRAM_HANDLERS } from './application/telegram.ports.js';
import { ScriptTelegramHandlers } from './infrastructure/script-telegram.handlers.js';
import { TelegramPollingService } from './infrastructure/telegram-polling.service.js';
import {
  TelegramMiniAppController,
  TelegramWebhookController,
} from './presentation/telegram.controller.js';

/** Telegram bot and Mini App: catalogue, orders, USSD push payments, notifications. */
@Module({
  // Loyalty points and referral codes at checkout, and the customer's Earn screen.
  imports: [PointsModule, ReferralsModule],
  controllers: [TelegramWebhookController, TelegramMiniAppController],
  providers: [
    { provide: TELEGRAM_HANDLERS, useClass: ScriptTelegramHandlers },
    TelegramPollingService,
  ],
})
export class TelegramModule {}
