import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import {
  SESSION_TERMINATOR,
  type SessionTerminator,
} from '#core/application/ports/session-terminator.port.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { notFound, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  MERCHANT_PROVISIONER,
  type ApplicationRecord,
  type MerchantProvisioner,
  type SignInDetails,
} from './onboarding.ports.js';

/**
 * DEV ONLY (ALLOW_SMS_BYPASS, refused in production): no SMS goes out, so
 * the sign-in details an approval sends the applicant are shown on screen
 * instead, to the applicant and to staff. The password the approval made is
 * not kept anywhere, so each request sets a new temporary one; the merchant
 * user still chooses their own at first sign-in.
 */
@Injectable()
export class TestSignIn {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MERCHANT_PROVISIONER) private readonly provisioner: MerchantProvisioner,
    @Inject(SESSION_TERMINATOR) private readonly sessions: SessionTerminator,
    private readonly audit: BusinessAudit,
  ) {}

  /** The details can be shown: SMS bypass on, application approved with a merchant user. */
  availableFor(application: ApplicationRecord): boolean {
    return (
      this.config.gebeya.smsBypass &&
      application.status === 'APPROVED' &&
      !!application.merchantId &&
      !!application.userId
    );
  }

  async issue(application: ApplicationRecord, actorId: string): Promise<SignInDetails> {
    if (!this.config.gebeya.smsBypass) throw notFound('Not found.');
    const { merchantId, userId } = application;
    if (application.status !== 'APPROVED' || !merchantId || !userId)
      throw refused('Only an approved application with a merchant user has sign-in details.');
    const details = await this.provisioner.newPassword(userId, merchantId, actorId);
    if (!details) throw refused('The merchant user of this application no longer exists.');
    await this.sessions.terminateAllForUser(userId, 'password_reset');
    await this.audit.log({
      actorId,
      action: 'MERCHANT_APPLICATION_TEST_SIGN_IN',
      entity: 'MerchantApplication',
      entityId: application.id,
      details: { reference: application.reference, userId, smsBypass: true },
    });
    return details;
  }
}
