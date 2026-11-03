import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { SMS_SENDER, type SmsSender } from '#core/application/ports/sms.port.js';
import type {
  ApplicantNotifier,
  ApplicationRecord,
  ProvisionResult,
} from '../application/onboarding.ports.js';

/** Messages a reviewer writes are cut to keep the SMS short. */
const MAX_MESSAGE = 300;

/**
 * SMS to applicants, at the phone they verified. Texts are in English, like
 * Gebeya's other SMS; the application page shows everything in the
 * applicant's language.
 */
@Injectable()
export class SmsApplicantNotifier implements ApplicantNotifier {
  private readonly logger = new Logger('MerchantApplications');

  constructor(
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get site(): string {
    return this.config.app.publicUrl.replace(/\/+$/, '');
  }

  private get page(): string {
    return `${this.site}/store/sell`;
  }

  received(application: ApplicationRecord): Promise<boolean> {
    return this.send(
      application,
      `Gebeya: we received your merchant application ${application.reference}. We will let you know by SMS. Follow it at ${this.page}`,
    );
  }

  infoRequested(application: ApplicationRecord, message: string): Promise<boolean> {
    const shown = message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message;
    return this.send(
      application,
      `Gebeya: your merchant application ${application.reference} needs more information: ${shown}\nUpdate it at ${this.page}`,
    );
  }

  approved(application: ApplicationRecord, result: ProvisionResult): Promise<boolean> {
    const user = result.user;
    return this.send(
      application,
      user
        ? `Gebeya: your merchant application ${application.reference} is approved. Sign in to the merchant portal at ${this.site}/login\nPhone: ${user.phoneNumber}\nPassword: ${user.password}\nYou will choose a new password at first sign-in.`
        : `Gebeya: your merchant application ${application.reference} is approved. We will contact you to set up your shop.`,
    );
  }

  declined(application: ApplicationRecord, reapplyFrom: string | null): Promise<boolean> {
    return this.send(
      application,
      `Gebeya: we could not approve your merchant application ${application.reference}. See why at ${this.page}` +
        (reapplyFrom ? `\nYou can apply again from ${reapplyFrom}.` : ''),
    );
  }

  private async send(application: ApplicationRecord, text: string): Promise<boolean> {
    const result = await this.sms.send(application.phone, text, {
      purpose: 'merchant-application',
      reference: application.reference,
    });
    if (!result.ok)
      this.logger.warn(
        { reference: application.reference, status: result.status, error: result.error },
        'Applicant SMS not sent',
      );
    return result.ok;
  }
}
