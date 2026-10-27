import { Module } from '@nestjs/common';
import { TELEGRAM_HANDLERS } from './application/telegram.ports.js';
import { ScriptTelegramHandlers } from './infrastructure/script-telegram.handlers.js';
import { TelegramPollingService } from './infrastructure/telegram-polling.service.js';
import {
  TelegramMiniAppController,
  TelegramWebhookController,
} from './presentation/telegram.controller.js';

/** Telegram bot and Mini App: catalogue, orders, USSD push payments, notifications. */
@Module({
  controllers: [TelegramWebhookController, TelegramMiniAppController],
  providers: [
    { provide: TELEGRAM_HANDLERS, useClass: ScriptTelegramHandlers },
    TelegramPollingService,
  ],
})
export class TelegramModule {}
