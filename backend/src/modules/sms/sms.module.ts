import { Global, Module } from '@nestjs/common';
import { SMS_SENDER } from '#core/application/ports/sms.port.js';
import { SMS_STORE } from './application/sms.ports.js';
import {
  SendSmsUseCases,
  SmsCampaignProcessor,
  SmsCampaignUseCases,
  SmsDispatcher,
  SmsQueryUseCases,
  SmsTemplateUseCases,
} from './application/sms.use-cases.js';
import { HttpSmsGateway } from './infrastructure/http-sms.gateway.js';
import { PrismaSmsStore } from './infrastructure/prisma-sms.store.js';
import { SmsController } from './presentation/sms.controller.js';

/**
 * SMS: the bank's SMS gateway (SMS_SENDER, available to every module) and SMS
 * management — templates, messages with delivery status, campaigns.
 */
@Global()
@Module({
  controllers: [SmsController],
  providers: [
    { provide: SMS_SENDER, useClass: HttpSmsGateway },
    { provide: SMS_STORE, useClass: PrismaSmsStore },
    SmsDispatcher,
    SmsTemplateUseCases,
    SendSmsUseCases,
    SmsCampaignProcessor,
    SmsCampaignUseCases,
    SmsQueryUseCases,
  ],
  exports: [SMS_SENDER, SmsDispatcher],
})
export class SmsModule {}
